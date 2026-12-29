// dropFile Host (Android) — shared helpers (port of src/util.js and iOS Core/Util.swift).
// This package is plain Kotlin/JVM so it can be unit-tested without Android.

package app.dropfile.host.core

import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.Locale

object DropFileUtil {
    const val ROOM_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    const val ROOM_CODE_LENGTH = 8
    const val MAX_TEXT_PREVIEW_BYTES = 512L * 1024L

    private val secureRandom = SecureRandom()

    fun randomBytes(count: Int): ByteArray {
        val bytes = ByteArray(count)
        secureRandom.nextBytes(bytes)
        return bytes
    }

    fun sha256(data: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(data)

    fun sha1(data: ByteArray): ByteArray = MessageDigest.getInstance("SHA-1").digest(data)

    fun base64Url(data: ByteArray): String =
        Base64.getUrlEncoder().withoutPadding().encodeToString(data)

    fun randomToken(bytes: Int = 24): String = base64Url(randomBytes(bytes))

    fun randomRoomCode(): String {
        val out = StringBuilder(ROOM_CODE_LENGTH)
        repeat(ROOM_CODE_LENGTH) {
            out.append(ROOM_ALPHABET[secureRandom.nextInt(ROOM_ALPHABET.length)])
        }
        return out.toString()
    }

    fun formatRoomCode(code: String?): String {
        val value = (code ?: "").uppercase(Locale.ROOT)
        if (value.length != ROOM_CODE_LENGTH) return value
        return value.substring(0, 4) + "-" + value.substring(4)
    }

    fun toLatinDigits(value: String?): String {
        val raw = value ?: return ""
        val out = StringBuilder(raw.length)
        for (ch in raw) {
            when (ch.code) {
                in 0x06F0..0x06F9 -> out.append(('0'.code + (ch.code - 0x06F0)).toChar())
                in 0x0660..0x0669 -> out.append(('0'.code + (ch.code - 0x0660)).toChar())
                else -> out.append(ch)
            }
        }
        return out.toString()
    }

    fun normalizeRoomCode(value: String?): String {
        val latin = toLatinDigits(value).uppercase(Locale.ROOT)
        val out = StringBuilder(latin.length)
        for (ch in latin) {
            if ((ch in 'A'..'Z') || (ch in '0'..'9')) out.append(ch)
        }
        return out.toString()
    }

    fun isValidRoomCode(code: String?): Boolean {
        val value = code ?: return false
        if (value.length != ROOM_CODE_LENGTH) return false
        return value.all { ROOM_ALPHABET.indexOf(it) >= 0 }
    }

    fun normalizePairingCode(value: String?): String {
        val latin = toLatinDigits(value)
        val out = StringBuilder()
        for (ch in latin) {
            if (ch in '0'..'9') {
                out.append(ch)
                if (out.length == 6) break
            }
        }
        return out.toString()
    }

    fun randomPairingCode(): String =
        String.format(Locale.US, "%06d", secureRandom.nextInt(1_000_000))

    fun constantTimeEquals(a: ByteArray, b: ByteArray): Boolean {
        if (a.size != b.size) return false
        var diff = 0
        for (i in a.indices) diff = diff or (a[i].toInt() xor b[i].toInt())
        return diff == 0
    }

    fun tokenMatches(token: String?, expectedHash: ByteArray): Boolean {
        if (token.isNullOrEmpty()) return false
        val actual = sha256(token.toByteArray(StandardCharsets.UTF_8))
        return constantTimeEquals(actual, expectedHash)
    }

    fun codeEquals(a: String?, b: String?): Boolean = constantTimeEquals(
        (a ?: "").toByteArray(StandardCharsets.UTF_8),
        (b ?: "").toByteArray(StandardCharsets.UTF_8)
    )

    fun stripControlChars(value: String?): String {
        val raw = value ?: return ""
        val out = StringBuilder(raw.length)
        for (ch in raw) {
            val code = ch.code
            if (code <= 0x08 || code == 0x0B || code == 0x0C || (code in 0x0E..0x1F) || code == 0x7F) continue
            out.append(ch)
        }
        return out.toString()
    }

    fun sanitizeName(value: String?, fallback: String, maxLength: Int = 40): String {
        val stripped = stripControlChars(value)
        val collapsed = stripped.trim().split(Regex("[ \\t\\n\\r]+")).filter { it.isNotEmpty() }.joinToString(" ")
        val clean = collapsed.take(maxLength)
        return if (clean.isEmpty()) fallback else clean
    }

    fun fileExtension(name: String?): String {
        val value = name ?: return ""
        val dot = value.lastIndexOf('.')
        if (dot < 0) return ""
        val ext = value.substring(dot + 1).lowercase(Locale.ROOT)
        if (ext.isEmpty() || ext.length > 12 || ext.contains('/')) return ""
        return ext
    }

    fun sanitizeFileName(value: String?): String {
        var name = stripControlChars(value).replace('\\', '/')
        val slash = name.lastIndexOf('/')
        if (slash >= 0) name = name.substring(slash + 1)
        name = name.replace('\r', ' ').replace('\n', ' ').replace('\t', ' ')
        name = name.trim()
        while (name.endsWith(".") || name.endsWith(" ")) {
            name = name.dropLast(1)
        }
        if (name.isEmpty() || name == "." || name == "..") name = "file"
        if (name.length > 180) {
            val ext = fileExtension(name)
            val extPart = if (ext.isEmpty()) "" else (".$ext").take(24)
            val keep = maxOf(0, 180 - extPart.length)
            name = name.take(keep) + extPart
        }
        return name
    }

    class FileInspection(
        val ext: String,
        val mime: String,
        val category: String,
        val previewKind: String?
    )

    private class FileType(val mime: String, val category: String, val previewKind: String?)

    private val fileTypes: Map<String, FileType> = mapOf(
        "jpg" to FileType("image/jpeg", "image", "image"),
        "jpeg" to FileType("image/jpeg", "image", "image"),
        "png" to FileType("image/png", "image", "image"),
        "gif" to FileType("image/gif", "image", "image"),
        "webp" to FileType("image/webp", "image", "image"),
        "avif" to FileType("image/avif", "image", "image"),
        "bmp" to FileType("image/bmp", "image", "image"),
        "svg" to FileType("image/svg+xml", "image", null),
        "heic" to FileType("image/heic", "image", null),
        "heif" to FileType("image/heif", "image", null),
        "mp4" to FileType("video/mp4", "video", "video"),
        "m4v" to FileType("video/mp4", "video", "video"),
        "webm" to FileType("video/webm", "video", "video"),
        "ogv" to FileType("video/ogg", "video", "video"),
        "mov" to FileType("video/quicktime", "video", "video"),
        "mkv" to FileType("video/x-matroska", "video", null),
        "avi" to FileType("video/x-msvideo", "video", null),
        "mp3" to FileType("audio/mpeg", "audio", "audio"),
        "wav" to FileType("audio/wav", "audio", "audio"),
        "ogg" to FileType("audio/ogg", "audio", "audio"),
        "oga" to FileType("audio/ogg", "audio", "audio"),
        "m4a" to FileType("audio/mp4", "audio", "audio"),
        "aac" to FileType("audio/aac", "audio", "audio"),
        "flac" to FileType("audio/flac", "audio", "audio"),
        "opus" to FileType("audio/ogg", "audio", "audio"),
        "pdf" to FileType("application/pdf", "pdf", "pdf"),
        "txt" to FileType("text/plain; charset=utf-8", "text", "text"),
        "md" to FileType("text/plain; charset=utf-8", "text", "text"),
        "log" to FileType("text/plain; charset=utf-8", "text", "text"),
        "csv" to FileType("text/plain; charset=utf-8", "text", "text"),
        "json" to FileType("text/plain; charset=utf-8", "text", "text"),
        "zip" to FileType("application/zip", "archive", null),
        "rar" to FileType("application/vnd.rar", "archive", null),
        "7z" to FileType("application/x-7z-compressed", "archive", null),
        "tar" to FileType("application/x-tar", "archive", null),
        "gz" to FileType("application/gzip", "archive", null),
        "bz2" to FileType("application/x-bzip2", "archive", null),
        "xz" to FileType("application/x-xz", "archive", null),
        "iso" to FileType("application/x-iso9660-image", "archive", null),
        "doc" to FileType("application/msword", "office", null),
        "docx" to FileType("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "office", null),
        "xls" to FileType("application/vnd.ms-excel", "office", null),
        "xlsx" to FileType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "office", null),
        "ppt" to FileType("application/vnd.ms-powerpoint", "office", null),
        "pptx" to FileType("application/vnd.openxmlformats-officedocument.presentationml.presentation", "office", null),
        "apk" to FileType("application/vnd.android.package-archive", "app", null),
        "apks" to FileType("application/octet-stream", "app", null),
        "exe" to FileType("application/vnd.microsoft.portable-executable", "app", null),
        "msi" to FileType("application/x-msi", "app", null),
        "dmg" to FileType("application/x-apple-diskimage", "app", null),
        "ipa" to FileType("application/octet-stream", "app", null),
        "deb" to FileType("application/vnd.debian.binary-package", "app", null),
        "appimage" to FileType("application/octet-stream", "app", null),
        "html" to FileType("text/html; charset=utf-8", "other", null),
        "htm" to FileType("text/html; charset=utf-8", "other", null),
        "css" to FileType("text/plain; charset=utf-8", "text", "text"),
        "js" to FileType("text/plain; charset=utf-8", "text", "text"),
        "xml" to FileType("text/plain; charset=utf-8", "text", "text"),
        "yml" to FileType("text/plain; charset=utf-8", "text", "text"),
        "yaml" to FileType("text/plain; charset=utf-8", "text", "text")
    )

    fun inspectFile(name: String?, size: Long): FileInspection {
        val ext = fileExtension(name)
        val known = fileTypes[ext] ?: FileType("application/octet-stream", "other", null)
        var previewKind = known.previewKind
        if (previewKind == "text" && size > MAX_TEXT_PREVIEW_BYTES) previewKind = null
        return FileInspection(ext, known.mime, known.category, previewKind)
    }

    private const val PERCENT_KEEP =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()"

    /** Percent-encodes a file name for `Content-Disposition: ... filename*=UTF-8''…`. */
    fun percentEncodeFileName(name: String): String {
        val out = StringBuilder()
        for (byte in name.toByteArray(StandardCharsets.UTF_8)) {
            val value = byte.toInt() and 0xFF
            if (value < 0x80) {
                val ch = value.toChar()
                if (PERCENT_KEEP.indexOf(ch) >= 0) {
                    out.append(ch)
                    continue
                }
            }
            out.append(String.format(Locale.US, "%%%02X", value))
        }
        return out.toString()
    }

    /** RFC 6266 `Content-Disposition: attachment` header with UTF-8 file name. */
    fun contentDispositionAttachment(name: String): String {
        val encoded = percentEncodeFileName(name)
        val fallback = StringBuilder()
        for (ch in name) {
            val code = ch.code
            if (code in 0x20..0x7E && ch != '"' && ch != '\\') fallback.append(ch) else fallback.append('_')
        }
        val safeFallback = if (fallback.isEmpty()) "file" else fallback.toString()
        return "attachment; filename=\"$safeFallback\"; filename*=UTF-8''$encoded"
    }

    fun mimeTypeForWebAsset(path: String): String = when (fileExtension(path)) {
        "html", "htm" -> "text/html; charset=utf-8"
        "css" -> "text/css; charset=utf-8"
        "js", "mjs" -> "text/javascript; charset=utf-8"
        "json", "webmanifest" -> "application/manifest+json; charset=utf-8"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "ico" -> "image/x-icon"
        "woff2" -> "font/woff2"
        "woff" -> "font/woff"
        "ttf" -> "font/ttf"
        "txt" -> "text/plain; charset=utf-8"
        else -> "application/octet-stream"
    }

    /** Decodes a URL path or query component. `+` becomes a space only in queries. */
    fun percentDecode(value: String, plusAsSpace: Boolean): String {
        val out = ByteArrayOutputStream(value.length)
        var i = 0
        while (i < value.length) {
            val ch = value[i]
            if (ch == '+' && plusAsSpace) {
                out.write(' '.code)
                i++
                continue
            }
            if (ch == '%' && i + 2 < value.length) {
                val hi = hexValue(value[i + 1])
                val lo = hexValue(value[i + 2])
                if (hi >= 0 && lo >= 0) {
                    out.write((hi shl 4) or lo)
                    i += 3
                    continue
                }
            }
            val end = i + 1
            out.write(value.substring(i, end).toByteArray(StandardCharsets.UTF_8))
            i = end
        }
        return String(out.toByteArray(), StandardCharsets.UTF_8)
    }

    private fun hexValue(ch: Char): Int = when (ch) {
        in '0'..'9' -> ch - '0'
        in 'a'..'f' -> ch - 'a' + 10
        in 'A'..'F' -> ch - 'A' + 10
        else -> -1
    }
}
