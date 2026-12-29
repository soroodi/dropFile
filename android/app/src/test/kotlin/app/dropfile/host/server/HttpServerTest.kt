// dropFile Host (Android) — end-to-end tests for the socket server: HTTP API,
// keep-alive, multipart upload (fixed-length and chunked), download, body
// limits and the Socket.IO-over-WebSocket handshake.

package app.dropfile.host.server

import app.dropfile.host.core.Json
import app.dropfile.host.core.asBool
import app.dropfile.host.core.asInt
import app.dropfile.host.core.asList
import app.dropfile.host.core.asMap
import app.dropfile.host.core.asString
import app.dropfile.host.core.check
import app.dropfile.host.core.makeEngine
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.Socket
import java.net.URI
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Test

@Suppress("UNCHECKED_CAST")
class HttpServerTest {
    @Test
    fun httpApiStaticAndLimits() {
        val test = makeEngine()
        val server = HttpServer(test.engine, File(test.root, "tmp"), preferredPort = 0)
        val ready = CountDownLatch(1)
        server.onReady = { ready.countDown() }
        server.start()
        try {
            check(ready.await(5, TimeUnit.SECONDS), "server becomes ready")
            val port = server.port
            check(port > 0, "server bound to a port")
            val base = "http://127.0.0.1:$port"

            // Static web app from the FileWebRoot.
            val home = http("GET", "$base/")
            check(home.first == 200, "GET / is 200")
            check(String(home.third, Charsets.UTF_8).contains("DropFile"), "GET / serves index.html")
            check(home.second["content-type"]?.startsWith("text/html") == true, "index content type")
            check(home.second["cache-control"] == "no-cache", "index no-cache")
            check(home.second["content-security-policy"] != null, "security headers on static responses")
            val js = http("GET", "$base/js/room.js")
            check(js.first == 200 && js.second["content-type"]?.startsWith("text/javascript") == true, "js asset served")
            val head = http("HEAD", "$base/js/room.js")
            check(head.first == 200 && head.third.isEmpty(), "HEAD has empty body")
            check(head.second["content-type"]?.startsWith("text/javascript") == true, "HEAD keeps content-type")

            // Health + room creation over real HTTP.
            val health = http("GET", "$base/api/health")
            check(health.first == 200 && jsonObject(health.third)["ok"].asBool() == true, "health over HTTP")
            val created = jsonObject(
                http(
                    "POST", "$base/api/rooms",
                    body = Json.encode(mapOf("name" to "Android Host")).toByteArray(Charsets.UTF_8),
                    headers = mapOf("Content-Type" to "application/json")
                ).third
            )
            val code = created["room"].asMap()["code"].asString() ?: ""
            val hostToken = created["hostToken"].asString() ?: ""
            val pairingCode = created["pairingCode"].asString() ?: ""
            check(code.isNotEmpty() && hostToken.isNotEmpty(), "room created over HTTP")
            val paired = jsonObject(
                http(
                    "POST", "$base/api/rooms/$code/pair",
                    body = Json.encode(mapOf("code" to pairingCode, "name" to "Laptop")).toByteArray(Charsets.UTF_8),
                    headers = mapOf("Content-Type" to "application/json")
                ).third
            )
            val guestToken = paired["guestToken"].asString() ?: ""
            check(guestToken.isNotEmpty(), "guest paired over HTTP")

            // Text message with bearer auth.
            val textRes = http(
                "POST", "$base/api/rooms/$code/text",
                body = Json.encode(mapOf("text" to "سلام از اندروید")).toByteArray(Charsets.UTF_8),
                headers = mapOf("Content-Type" to "application/json", "Authorization" to "Bearer $hostToken")
            )
            check(textRes.first == 201, "text over HTTP 201")

            // Multipart upload using chunked transfer encoding.
            val fileContent = "محتوای فایل آزمایشی\nline 2".toByteArray(Charsets.UTF_8)
            val uploaded = jsonObject(
                http(
                    "POST", "$base/api/rooms/$code/files",
                    body = multipartBody("----HttpServerTestBoundary", "سلام-تست.txt", fileContent),
                    headers = mapOf(
                        "Content-Type" to "multipart/form-data; boundary=----HttpServerTestBoundary",
                        "Authorization" to "Bearer $guestToken"
                    ),
                    chunked = true
                ).third
            )
            val item = uploaded["items"].asList().firstOrNull().asMap()
            check(item["name"].asString() == "سلام-تست.txt", "chunked multipart upload keeps UTF-8 filename")
            check(item["size"].asInt() == fileContent.size, "uploaded size reported")

            // Download the uploaded file through its URL.
            val downloadUrl = item["downloadUrl"].asString() ?: ""
            check(downloadUrl.contains("token=$guestToken"), "downloadUrl carries token")
            val download = http("GET", "$base$downloadUrl")
            check(download.first == 200 && download.third.contentEquals(fileContent), "downloaded bytes match upload")
            check(download.second["content-disposition"]?.contains("filename*=UTF-8''") == true, "attachment disposition")
            val preview = http("GET", "$base/api/rooms/$code/files/${item["id"].asString()}/preview?token=$guestToken")
            check(preview.first == 200 && preview.third.contentEquals(fileContent), "preview inline")
            check(preview.second["content-disposition"] == null, "preview has no attachment header")

            // Keep-alive: two requests over the same raw connection.
            Socket("127.0.0.1", port).use { socket ->
                socket.soTimeout = 5000
                val out = socket.getOutputStream()
                val input = BufferedInputStream(socket.getInputStream())
                for (i in 0 until 2) {
                    out.write("GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:$port\r\nConnection: keep-alive\r\n\r\n".toByteArray(Charsets.US_ASCII))
                    out.flush()
                    val first = readRawResponse(input)
                    check(first.first == 200 && first.second.contains("\"ok\":true"), "keep-alive request ${i + 1}")
                }
            }

            // Oversized non-multipart body is rejected before reading (413 BODY_TOO_LARGE).
            Socket("127.0.0.1", port).use { socket ->
                socket.soTimeout = 5000
                val out = socket.getOutputStream()
                out.write(
                    ("POST /api/rooms HTTP/1.1\r\nHost: 127.0.0.1:$port\r\nContent-Type: application/json\r\n" +
                        "Content-Length: 999999\r\nConnection: close\r\n\r\n{}").toByteArray(Charsets.US_ASCII)
                )
                out.flush()
                val raw = socket.getInputStream().readBytes().toString(Charsets.UTF_8)
                check(raw.startsWith("HTTP/1.1 413"), "oversized body rejected with 413")
                check(raw.contains("BODY_TOO_LARGE"), "oversized body code")
            }

            // A file bigger than maxFileSize is rejected by the multipart parser (413 FILE_TOO_LARGE).
            test.engine.store.config.maxFileSize = 8
            val tooBig = http(
                "POST", "$base/api/rooms/$code/files",
                body = multipartBody("----SmallLimit", "big.bin", ByteArray(64) { 7 }),
                headers = mapOf(
                    "Content-Type" to "multipart/form-data; boundary=----SmallLimit",
                    "Authorization" to "Bearer $guestToken"
                )
            )
            check(tooBig.first == 413 && jsonObject(tooBig.third)["code"].asString() == "FILE_TOO_LARGE", "oversized file part rejected")
        } finally {
            server.stop()
            test.close()
        }
    }

    @Test
    fun webSocketSocketIOFlow() {
        val test = makeEngine()
        val server = HttpServer(test.engine, File(test.root, "tmp"), preferredPort = 0)
        val ready = CountDownLatch(1)
        server.onReady = { ready.countDown() }
        server.start()
        try {
            check(ready.await(5, TimeUnit.SECONDS), "server becomes ready")
            val port = server.port
            val base = "http://127.0.0.1:$port"

            // Create and pair a room over HTTP first.
            val created = jsonObject(
                http(
                    "POST", "$base/api/rooms",
                    body = Json.encode(mapOf("name" to "Host")).toByteArray(Charsets.UTF_8),
                    headers = mapOf("Content-Type" to "application/json")
                ).third
            )
            val code = created["room"].asMap()["code"].asString() ?: ""
            val pairingCode = created["pairingCode"].asString() ?: ""
            val paired = jsonObject(
                http(
                    "POST", "$base/api/rooms/$code/pair",
                    body = Json.encode(mapOf("code" to pairingCode, "name" to "Guest")).toByteArray(Charsets.UTF_8),
                    headers = mapOf("Content-Type" to "application/json")
                ).third
            )
            val guestToken = paired["guestToken"].asString() ?: ""

            Socket("127.0.0.1", port).use { socket ->
                socket.soTimeout = 8000
                val out = socket.getOutputStream()
                val input = BufferedInputStream(socket.getInputStream())
                out.write(
                    ("GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\n" +
                        "Host: 127.0.0.1:$port\r\n" +
                        "Upgrade: websocket\r\n" +
                        "Connection: Upgrade\r\n" +
                        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" +
                        "Sec-WebSocket-Version: 13\r\n\r\n").toByteArray(Charsets.US_ASCII)
                )
                out.flush()
                val head = readHead(input)
                check(head.first.contains("101"), "websocket handshake accepted")
                check(head.second["sec-websocket-accept"] == "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", "websocket accept header")

                val open = readWsFrame(input)
                check(open != null && open.first == 0x1, "engine.io open frame is text")
                val openText = String(open!!.second, Charsets.UTF_8)
                check(openText.startsWith("0{"), "engine.io open packet")
                val handshake = Json.parse(openText.substring(1)).asMap()
                check(handshake["sid"].asString()?.isNotEmpty() == true, "engine.io sid present")
                check(handshake["pingInterval"].asInt() == 25000 && handshake["pingTimeout"].asInt() == 20000, "engine.io ping settings")

                sendWsText(out, "40{\"roomCode\":\"$code\",\"token\":\"$guestToken\"}")
                var ack: String? = null
                var snapshot: Map<String, Any?>? = null
                var guard = 0
                while ((ack == null || snapshot == null) && guard < 10) {
                    guard++
                    val frame = readWsFrame(input) ?: break
                    if (frame.first != 0x1) continue
                    val text = String(frame.second, Charsets.UTF_8)
                    if (text.startsWith("40{")) ack = text
                    if (text.startsWith("42")) {
                        val array = Json.parse(text.substring(2)).asList()
                        if (array.firstOrNull() == "room:snapshot") snapshot = array.getOrNull(1).asMap()
                    }
                }
                check(ack != null, "socket.io connect ack received")
                check(snapshot != null, "room:snapshot received")
                check(snapshot!!["role"].asString() == "guest", "snapshot role is guest")
                check(snapshot!!["room"].asMap()["code"].asString() == code, "snapshot has room")
                check(snapshot!!["limits"].asMap()["maxFilesPerSend"].asInt() == 10, "snapshot has limits")

                // Server answers an Engine.IO ping ("2") with a pong ("3").
                sendWsText(out, "2")
                var pong: String? = null
                guard = 0
                while (pong == null && guard < 5) {
                    guard++
                    val frame = readWsFrame(input) ?: break
                    if (frame.first == 0x1) pong = String(frame.second, Charsets.UTF_8)
                }
                check(pong == "3", "engine.io pong received")

                // Browser-initiated close is answered with a close frame.
                sendWsControl(out, 0x8, byteArrayOf(0x03, 0xE8.toByte()))
                val close = readWsFrame(input)
                check(close == null || close.first == 0x8, "close frame echoed or connection closed")
            }
        } finally {
            server.stop()
            test.close()
        }
    }

    // --- HTTP helpers --------------------------------------------------------

    private fun http(
        method: String,
        url: String,
        body: ByteArray? = null,
        headers: Map<String, String> = emptyMap(),
        chunked: Boolean = false
    ): Triple<Int, Map<String, String>, ByteArray> {
        val conn = URI(url).toURL().openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 5000
            conn.readTimeout = 10000
            conn.instanceFollowRedirects = false
            for ((key, value) in headers) conn.setRequestProperty(key, value)
            if (body != null) {
                conn.doOutput = true
                if (chunked) conn.setChunkedStreamingMode(128) else conn.setFixedLengthStreamingMode(body.size)
                conn.outputStream.use { it.write(body) }
            }
            val status = conn.responseCode
            val stream: InputStream? = if (status >= 400) conn.errorStream else conn.inputStream
            val bytes = stream?.use { it.readBytes() } ?: ByteArray(0)
            val responseHeaders = LinkedHashMap<String, String>()
            for ((key, values) in conn.headerFields) {
                if (key == null) continue
                responseHeaders[key.lowercase()] = values.joinToString(", ")
            }
            return Triple(status, responseHeaders, bytes)
        } finally {
            conn.disconnect()
        }
    }

    private fun jsonObject(bytes: ByteArray): Map<String, Any?> {
        return (Json.parse(String(bytes, Charsets.UTF_8)) as? Map<String, Any?>) ?: emptyMap()
    }

    private fun multipartBody(boundary: String, filename: String, content: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        out.write("--$boundary\r\n".toByteArray(Charsets.UTF_8))
        out.write(
            "Content-Disposition: form-data; name=\"files\"; filename=\"$filename\"\r\nContent-Type: application/octet-stream\r\n\r\n"
                .toByteArray(Charsets.UTF_8)
        )
        out.write(content)
        out.write("\r\n--$boundary--\r\n".toByteArray(Charsets.UTF_8))
        return out.toByteArray()
    }

    private fun readLine(input: InputStream): String {
        val out = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b < 0) throw EOFException("connection closed")
            if (b == '\n'.code) break
            if (b != '\r'.code) out.write(b)
        }
        return String(out.toByteArray(), Charsets.ISO_8859_1)
    }

    private fun readHead(input: InputStream): Pair<String, Map<String, String>> {
        val statusLine = readLine(input)
        val headers = LinkedHashMap<String, String>()
        while (true) {
            val line = readLine(input)
            if (line.isEmpty()) break
            val colon = line.indexOf(':')
            if (colon > 0) headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
        }
        return Pair(statusLine, headers)
    }

    /** Reads one HTTP/1.1 response (status line + headers + content-length body) from a raw socket. */
    private fun readRawResponse(input: InputStream): Pair<Int, String> {
        val head = readHead(input)
        val status = head.first.split(' ').getOrNull(1)?.toIntOrNull() ?: 0
        val length = head.second["content-length"]?.toIntOrNull() ?: 0
        val body = ByteArray(length)
        var offset = 0
        while (offset < length) {
            val read = input.read(body, offset, length - offset)
            if (read < 0) throw EOFException("truncated body")
            offset += read
        }
        return Pair(status, String(body, Charsets.UTF_8))
    }

    // --- WebSocket helpers ---------------------------------------------------

    private fun readWsFrame(input: InputStream): Pair<Int, ByteArray>? {
        val first = input.read()
        if (first < 0) return null
        val second = input.read()
        if (second < 0) return null
        val opcode = first and 0x0F
        val masked = (second and 0x80) != 0
        var length = (second and 0x7F).toLong()
        if (length == 126L) {
            val hi = input.read()
            val lo = input.read()
            if (hi < 0 || lo < 0) return null
            length = ((hi shl 8) or lo).toLong()
        } else if (length == 127L) {
            var value = 0L
            for (i in 0 until 8) {
                val b = input.read()
                if (b < 0) return null
                value = (value shl 8) or b.toLong()
            }
            length = value
        }
        val mask = if (masked) {
            ByteArray(4) { val b = input.read(); if (b < 0) throw EOFException("truncated mask"); b.toByte() }
        } else {
            null
        }
        val payload = ByteArray(length.toInt())
        var offset = 0
        while (offset < payload.size) {
            val read = input.read(payload, offset, payload.size - offset)
            if (read < 0) throw EOFException("truncated frame")
            offset += read
        }
        if (mask != null) {
            for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
        }
        return Pair(opcode, payload)
    }

    private fun sendWsFrame(out: OutputStream, opcode: Int, payload: ByteArray) {
        val mask = byteArrayOf(0x12, 0x34, 0x56, 0x78)
        val header = ByteArrayOutputStream()
        header.write(0x80 or opcode)
        when {
            payload.size < 126 -> header.write(0x80 or payload.size)
            payload.size <= 0xFFFF -> {
                header.write(0x80 or 126)
                header.write((payload.size shr 8) and 0xFF)
                header.write(payload.size and 0xFF)
            }
            else -> {
                header.write(0x80 or 127)
                val length = payload.size.toLong()
                for (i in 0 until 8) header.write(((length ushr (56 - 8 * i)) and 0xFF).toInt())
            }
        }
        header.write(mask)
        val masked = ByteArray(payload.size) { i -> (payload[i].toInt() xor mask[i % 4].toInt()).toByte() }
        header.write(masked)
        out.write(header.toByteArray())
        out.flush()
    }

    private fun sendWsText(out: OutputStream, text: String) = sendWsFrame(out, 0x1, text.toByteArray(Charsets.UTF_8))

    private fun sendWsControl(out: OutputStream, opcode: Int, payload: ByteArray) = sendWsFrame(out, opcode, payload)
}
