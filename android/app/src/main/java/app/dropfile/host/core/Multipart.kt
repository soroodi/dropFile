// dropFile Host (Android) — streaming multipart/form-data parser.
// Upload bodies are kept on disk and parsed in chunks so large files never
// have to fit in memory.

package app.dropfile.host.core

import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.util.Locale
import java.util.UUID

class MultipartFile(
    val fieldName: String,
    val originalName: String,
    val tempFile: File,
    val size: Long
)

object MultipartParser {
    private const val CHUNK_SIZE = 256 * 1024

    private fun uploadError(): DropFileException =
        DropFileException(status = 400, code = "UPLOAD_ERROR", key = "uploadError")

    private fun tooManyFilesError(): DropFileException =
        DropFileException(status = 400, code = "TOO_MANY_FILES", key = "tooManyFiles")

    // --- KMP pattern search -------------------------------------------------

    private fun buildLps(pattern: ByteArray): IntArray {
        val lps = IntArray(pattern.size)
        var len = 0
        var i = 1
        while (i < pattern.size) {
            if (pattern[i] == pattern[len]) {
                len++
                lps[i] = len
                i++
            } else if (len > 0) {
                len = lps[len - 1]
            } else {
                lps[i] = 0
                i++
            }
        }
        return lps
    }

    private fun indexOf(data: ByteArray, pattern: ByteArray, lps: IntArray): Int {
        var i = 0
        var j = 0
        while (i < data.size) {
            if (data[i] == pattern[j]) {
                i++
                j++
                if (j == pattern.size) return i - j
            } else if (j > 0) {
                j = lps[j - 1]
            } else {
                i++
            }
        }
        return -1
    }

    private fun startsWith(data: ByteArray, prefix: ByteArray): Boolean {
        if (data.size < prefix.size) return false
        for (i in prefix.indices) if (data[i] != prefix[i]) return false
        return true
    }

    // --- Header helpers -----------------------------------------------------

    /** Splits `value` on `;` while respecting double quotes. */
    private fun splitParams(value: String): List<String> {
        val parts = ArrayList<String>()
        val current = StringBuilder()
        var inQuotes = false
        var escaped = false
        for (ch in value) {
            if (escaped) {
                current.append(ch)
                escaped = false
                continue
            }
            if (ch == '\\' && inQuotes) {
                escaped = true
                continue
            }
            if (ch == '"') {
                inQuotes = !inQuotes
                current.append(ch)
                continue
            }
            if (ch == ';' && !inQuotes) {
                parts.add(current.toString())
                current.setLength(0)
                continue
            }
            current.append(ch)
        }
        parts.add(current.toString())
        return parts
    }

    private fun unquote(raw: String): String {
        var value = raw.trim()
        if (value.length >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
            value = value.substring(1, value.length - 1)
        }
        return value
    }

    private fun decodeExtendedValue(raw: String): String? {
        // e.g. UTF-8''%D8%AA%D8%B5%D9%88%DB%8C%D8%B1.png
        val firstQuote = raw.indexOf('\'')
        if (firstQuote < 0) return null
        val secondQuote = raw.indexOf('\'', firstQuote + 1)
        if (secondQuote < 0) return null
        val encoded = raw.substring(secondQuote + 1)
        return DropFileUtil.percentDecode(encoded, plusAsSpace = false)
    }

    private class Disposition {
        var name: String? = null
        var filename: String? = null
    }

    private fun parseDisposition(headerValue: String): Disposition {
        val result = Disposition()
        val params = splitParams(headerValue)
        var extendedFilename: String? = null
        for (index in 1 until params.size) {
            val trimmed = params[index].trim()
            val eq = trimmed.indexOf('=')
            if (eq < 0) continue
            val key = trimmed.substring(0, eq).trim().lowercase(Locale.ROOT)
            val rawValue = trimmed.substring(eq + 1)
            when (key) {
                "name" -> result.name = unquote(rawValue)
                "filename" -> result.filename = unquote(rawValue)
                "filename*" -> extendedFilename = decodeExtendedValue(unquote(rawValue))
            }
        }
        if (!extendedFilename.isNullOrEmpty()) result.filename = extendedFilename
        return result
    }

    private fun decodeUtf8Strict(data: ByteArray): String? {
        return try {
            val decoder = Charsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
            decoder.decode(ByteBuffer.wrap(data)).toString()
        } catch (e: CharacterCodingException) {
            null
        }
    }

    private fun decodeHeaderText(data: ByteArray): String {
        decodeUtf8Strict(data)?.let { return it }
        val latin = String(data, Charsets.ISO_8859_1)
        // Browsers send UTF-8 bytes; recover them if a client used latin1 escaping.
        val recovered = ByteArray(latin.length) { i -> (latin[i].code and 0xFF).toByte() }
        decodeUtf8Strict(recovered)?.let { return it }
        return latin
    }

    // --- Parser -------------------------------------------------------------

    fun parse(
        file: File,
        boundary: String,
        maxFileSize: Long,
        maxFiles: Int,
        tempDir: File,
        limitText: String = ""
    ): List<MultipartFile> {
        if (boundary.isEmpty()) throw uploadError()
        val boundaryMarker = "--$boundary".toByteArray(Charsets.UTF_8)
        val nextBoundary = "\r\n--$boundary".toByteArray(Charsets.UTF_8)
        val headerSeparator = "\r\n\r\n".toByteArray(Charsets.UTF_8)
        if (boundaryMarker.size < 3) throw uploadError()

        tempDir.mkdirs()
        val tableBoundary = buildLps(boundaryMarker)
        val tableNext = buildLps(nextBoundary)
        val tableHeader = buildLps(headerSeparator)

        val input: FileInputStream = try {
            FileInputStream(file)
        } catch (e: Exception) {
            throw uploadError()
        }

        try {
            var buffer = ByteArray(0)
            var eof = false

            fun fill() {
                if (eof) return
                val chunk = ByteArray(CHUNK_SIZE)
                val read = try {
                    input.read(chunk)
                } catch (e: Exception) {
                    -1
                }
                if (read <= 0) {
                    eof = true
                } else {
                    buffer += chunk.copyOf(read)
                }
            }

            fun drop(count: Int) {
                if (count <= 0) return
                buffer = if (count >= buffer.size) ByteArray(0) else buffer.copyOfRange(count, buffer.size)
            }

            val files = ArrayList<MultipartFile>()
            var currentOut: FileOutputStream? = null
            var currentFile: File? = null
            var currentSize = 0L
            var currentName = ""
            var currentField = ""
            var partCount = 0

            fun closeCurrent(deleteFile: Boolean = false) {
                try {
                    currentOut?.close()
                } catch (_: Exception) {
                }
                if (deleteFile) {
                    try {
                        currentFile?.delete()
                    } catch (_: Exception) {
                    }
                }
                currentOut = null
                currentFile = null
                currentSize = 0
                currentName = ""
                currentField = ""
            }

            fun cleanup() {
                closeCurrent(deleteFile = true)
                for (f in files) {
                    try {
                        f.tempFile.delete()
                    } catch (_: Exception) {
                    }
                }
                files.clear()
            }

            fun writeCurrent(data: ByteArray, offset: Int, length: Int) {
                if (length <= 0) return
                val out = currentOut ?: return
                currentSize += length
                if (currentSize > maxFileSize) {
                    throw DropFileException(
                        status = 413,
                        code = "FILE_TOO_LARGE",
                        key = "fileTooLarge",
                        params = mapOf("limit" to limitText)
                    )
                }
                out.write(data, offset, length)
            }

            try {
                fill()

                // 1. Find the opening boundary (skipping any preamble).
                while (true) {
                    val idx = indexOf(buffer, boundaryMarker, tableBoundary)
                    if (idx >= 0) {
                        drop(idx)
                        break
                    }
                    if (eof) throw uploadError()
                    if (buffer.size > boundaryMarker.size - 1) {
                        val keep = boundaryMarker.size - 1
                        buffer = buffer.copyOfRange(buffer.size - keep, buffer.size)
                    }
                    fill()
                }

                partsLoop@ while (true) {
                    while (buffer.size < boundaryMarker.size + 2 && !eof) fill()
                    if (buffer.size < boundaryMarker.size + 2 || !startsWith(buffer, boundaryMarker)) {
                        throw uploadError()
                    }
                    val b0 = buffer[boundaryMarker.size].toInt() and 0xFF
                    val b1 = buffer[boundaryMarker.size + 1].toInt() and 0xFF
                    if (b0 == 0x2D && b1 == 0x2D) { // "--" closing boundary
                        drop(boundaryMarker.size + 2)
                        break@partsLoop
                    }
                    if (!(b0 == 0x0D && b1 == 0x0A)) throw uploadError()
                    drop(boundaryMarker.size + 2)

                    // 2. Headers of this part.
                    var headersData: ByteArray? = null
                    while (true) {
                        val idx = indexOf(buffer, headerSeparator, tableHeader)
                        if (idx >= 0) {
                            headersData = buffer.copyOfRange(0, idx)
                            drop(idx + headerSeparator.size)
                            break
                        }
                        if (eof) throw uploadError()
                        if (buffer.size > 64 * 1024) throw uploadError()
                        fill()
                    }
                    val headerText = decodeHeaderText(headersData ?: throw uploadError())
                    var disposition: Disposition? = null
                    for (line in headerText.split("\r\n")) {
                        if (line.isEmpty()) continue
                        if (line.lowercase(Locale.ROOT).startsWith("content-disposition:")) {
                            disposition = parseDisposition(line.substring("content-disposition:".length))
                        }
                    }
                    val disp = disposition ?: throw uploadError()
                    val fieldName = disp.name ?: throw uploadError()
                    partCount++
                    if (partCount > maxFiles + 4) throw tooManyFilesError()

                    val filename = disp.filename
                    if (fieldName == "files" && filename != null) {
                        if (files.size >= maxFiles) throw tooManyFilesError()
                        val tempFile = File(tempDir, UUID.randomUUID().toString())
                        val out = try {
                            FileOutputStream(tempFile)
                        } catch (e: Exception) {
                            tempFile.delete()
                            throw uploadError()
                        }
                        currentFile = tempFile
                        currentOut = out
                        currentSize = 0
                        currentName = filename
                        currentField = fieldName

                        // 3. Stream this part's content until the next boundary.
                        while (true) {
                            val idx = indexOf(buffer, nextBoundary, tableNext)
                            if (idx >= 0) {
                                writeCurrent(buffer, 0, idx)
                                // Keep the boundary marker ("--boundary") at the start.
                                drop(idx + 2)
                                val finishedName = currentName
                                val finishedField = currentField
                                val finishedSize = currentSize
                                val finishedFile = currentFile
                                closeCurrent()
                                if (finishedFile != null) {
                                    files.add(MultipartFile(finishedField, finishedName, finishedFile, finishedSize))
                                }
                                continue@partsLoop
                            }
                            val keep = nextBoundary.size - 1
                            if (buffer.size > keep) {
                                val writeCount = buffer.size - keep
                                writeCurrent(buffer, 0, writeCount)
                                drop(writeCount)
                            }
                            if (eof) throw uploadError()
                            fill()
                        }
                    } else {
                        // Non-file field: skip its content.
                        while (true) {
                            val idx = indexOf(buffer, nextBoundary, tableNext)
                            if (idx >= 0) {
                                drop(idx + 2)
                                continue@partsLoop
                            }
                            val keep = nextBoundary.size - 1
                            if (buffer.size > keep) {
                                drop(buffer.size - keep)
                            }
                            if (eof) throw uploadError()
                            fill()
                        }
                    }
                }

                return files
            } catch (e: Exception) {
                cleanup()
                throw e
            }
        } finally {
            try {
                input.close()
            } catch (_: Exception) {
            }
        }
    }
}
