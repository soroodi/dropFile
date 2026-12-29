// dropFile Host (Android) — HTTP/1.1 + WebSocket server built on blocking
// java.net sockets (one thread per connection). Serves the embedded dropFile
// web app, its REST API and the Socket.IO (websocket-only) realtime channel to
// browsers on the local network. Plain Kotlin/JVM so it can be unit tested.

package app.dropfile.host.server

import app.dropfile.host.core.DropFileHttp
import app.dropfile.host.core.DropFileHttpRequest
import app.dropfile.host.core.DropFileHttpResponse
import app.dropfile.host.core.DropFileMessages
import app.dropfile.host.core.Engine
import app.dropfile.host.core.SocketSession
import app.dropfile.host.core.Ws
import app.dropfile.host.core.WsFrame
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class HttpServer(
    private val engine: Engine,
    private val tempDir: File,
    private val preferredPort: Int = 3000
) {
    @Volatile
    var port: Int = 0
        private set

    @Volatile
    private var stopped = false
    private var serverSocket: ServerSocket? = null
    private val connections: MutableSet<Connection> = Collections.newSetFromMap(ConcurrentHashMap())
    private var scheduler: ScheduledExecutorService? = null
    private var acceptThread: Thread? = null
    private val stateLock = Any()

    var onReady: ((Int) -> Unit)? = null
    var onError: ((String) -> Unit)? = null

    fun start() {
        synchronized(stateLock) {
            if (acceptThread != null) return
            stopped = false
            val thread = Thread({
                try {
                    runServer()
                } catch (t: Throwable) {
                    try {
                        onError?.invoke(t.message ?: "Server error")
                    } catch (_: Throwable) {
                    }
                }
            }, "dropfile-server")
            thread.isDaemon = true
            acceptThread = thread
            thread.start()
        }
    }

    private fun runServer() {
        try {
            if (!tempDir.exists()) tempDir.mkdirs()
        } catch (_: Exception) {
        }
        val candidates = ArrayList<Int>()
        for (offset in 0 until 12) {
            val value = preferredPort + offset
            if (value > 0 && value < 65535) candidates.add(value)
        }
        candidates.add(0) // ephemeral fallback

        var bound: ServerSocket? = null
        for (candidate in candidates) {
            val socket = ServerSocket()
            try {
                socket.reuseAddress = true
                socket.bind(InetSocketAddress(candidate), 128)
                bound = socket
                break
            } catch (e: Exception) {
                try {
                    socket.close()
                } catch (_: Exception) {
                }
            }
        }
        val listener = bound
        if (listener == null) {
            onError?.invoke("No free port available.")
            return
        }
        if (stopped) {
            try {
                listener.close()
            } catch (_: Exception) {
            }
            return
        }
        serverSocket = listener
        val actualPort = listener.localPort
        port = actualPort

        val exec = Executors.newSingleThreadScheduledExecutor { runnable ->
            Thread(runnable, "dropfile-timers").apply { isDaemon = true }
        }
        scheduler = exec
        exec.scheduleAtFixedRate({
            try {
                engine.runJanitor()
            } catch (_: Throwable) {
            }
        }, 5, 5, TimeUnit.SECONDS)
        exec.scheduleAtFixedRate({
            try {
                engine.tickSockets()
            } catch (_: Throwable) {
            }
        }, 5, 5, TimeUnit.SECONDS)

        onReady?.invoke(actualPort)

        while (!stopped) {
            val client: Socket = try {
                listener.accept()
            } catch (e: Exception) {
                if (stopped) break else continue
            }
            try {
                client.tcpNoDelay = true
            } catch (_: Exception) {
            }
            val connection = Connection(engine, client, tempDir) { closedConnection ->
                connections.remove(closedConnection)
            }
            connections.add(connection)
            if (stopped) {
                connections.remove(connection)
                connection.closeSocket()
                continue
            }
            connection.start()
        }
    }

    fun stop() {
        synchronized(stateLock) {
            if (stopped) return
            stopped = true
            try {
                serverSocket?.close()
            } catch (_: Exception) {
            }
            serverSocket = null
            scheduler?.shutdownNow()
            scheduler = null
            for (connection in connections.toList()) {
                connection.closeSocket()
            }
            acceptThread?.interrupt()
            acceptThread = null
        }
        engine.shutdown()
    }
}

private class RequestHead(
    val method: String,
    val target: String,
    val version: String,
    val headers: Map<String, String>,
    val keepAlive: Boolean,
    val contentLength: Long,
    val chunked: Boolean,
    val isMultipart: Boolean,
    val isWebSocket: Boolean
)

private class Connection(
    private val engine: Engine,
    private val socket: Socket,
    private val tempDir: File,
    private val onClosed: (Connection) -> Unit
) {
    private val input: InputStream = BufferedInputStream(socket.getInputStream(), 64 * 1024)
    private val output: OutputStream = BufferedOutputStream(socket.getOutputStream(), 64 * 1024)
    private val writeLock = Any()
    private var buffer = ByteArray(0)

    @Volatile
    private var closed = false

    private var wsSession: SocketSession? = null
    private var wsQueue: LinkedBlockingQueue<WsOut>? = null
    private var writerThread: Thread? = null
    private var fragmentOpcode = -1
    private var fragmentBuffer: ByteArrayOutputStream? = null
    private val remoteIp: String = normalizeIp(socket.inetAddress?.hostAddress)

    private sealed class WsOut {
        class Text(val text: String) : WsOut()
        class Frame(val opcode: Int, val payload: ByteArray) : WsOut()
        object Close : WsOut()
    }

    fun start() {
        val thread = Thread({ run() }, "dropfile-conn")
        thread.isDaemon = true
        thread.start()
    }

    fun closeSocket() {
        try {
            socket.close()
        } catch (_: Exception) {
        }
    }

    private fun run() {
        try {
            while (!closed) {
                val headBytes = readHead() ?: break
                val head = parseHead(headBytes)
                if (head == null) {
                    respondBadRequest()
                    break
                }
                if ((head.headers["expect"] ?: "").lowercase().contains("100-continue")) {
                    rawWriteFlush("HTTP/1.1 100 Continue\r\n\r\n".toByteArray(Charsets.US_ASCII))
                }
                val path = DropFileHttp.parseTarget(head.target).first
                if (head.isWebSocket && path == "/socket.io") {
                    startWebSocket(head)
                    return
                }
                if (!handleHttpRequest(head)) break
            }
        } catch (_: Throwable) {
            // Never let a connection thread die with an uncaught error: on Android
            // that takes the whole app process down.
        } finally {
            cleanup()
        }
    }

    // --- Buffered input helpers ---------------------------------------------

    private fun fillMore(): Boolean {
        if (closed) return false
        val chunk = ByteArray(64 * 1024)
        val read = try {
            input.read(chunk)
        } catch (e: Exception) {
            -1
        }
        if (read <= 0) return false
        if (buffer.isEmpty()) {
            buffer = if (read == chunk.size) chunk else chunk.copyOf(read)
        } else {
            buffer += chunk.copyOf(read)
        }
        return true
    }

    private fun dropBuffer(count: Int) {
        if (count <= 0) return
        buffer = if (count >= buffer.size) ByteArray(0) else buffer.copyOfRange(count, buffer.size)
    }

    private fun ensureBuffered(count: Int): Boolean {
        while (buffer.size < count) {
            if (!fillMore()) return false
        }
        return true
    }

    private fun readExact(count: Int): ByteArray? {
        if (count < 0) return null
        val out = ByteArray(count)
        var offset = 0
        while (offset < count) {
            if (buffer.isNotEmpty()) {
                val take = minOf(count - offset, buffer.size)
                System.arraycopy(buffer, 0, out, offset, take)
                dropBuffer(take)
                offset += take
            } else {
                val read = try {
                    input.read(out, offset, count - offset)
                } catch (e: Exception) {
                    -1
                }
                if (read <= 0) return null
                offset += read
            }
        }
        return out
    }

    /** Reads a CRLF-terminated line, or null on EOF/overflow. */
    private fun readLine(maxLength: Int): String? {
        val crlf = byteArrayOf('\r'.code.toByte(), '\n'.code.toByte())
        while (true) {
            val index = indexOfBytes(buffer, crlf)
            if (index >= 0) {
                val line = String(buffer, 0, index, Charsets.UTF_8)
                dropBuffer(index + 2)
                return line
            }
            if (buffer.size > maxLength) return null
            if (!fillMore()) return null
        }
    }

    private fun readHead(): ByteArray? {
        val separator = "\r\n\r\n".toByteArray(Charsets.ISO_8859_1)
        while (true) {
            val index = indexOfBytes(buffer, separator)
            if (index >= 0) {
                val head = buffer.copyOfRange(0, index)
                dropBuffer(index + separator.size)
                return head
            }
            if (buffer.size > 64 * 1024) return null
            if (!fillMore()) return null
        }
    }

    // --- HTTP request handling ----------------------------------------------

    private fun parseHead(data: ByteArray): RequestHead? {
        val text = String(data, Charsets.UTF_8)
        val lines = text.split("\r\n")
        val requestLine = lines.firstOrNull() ?: return null
        val parts = requestLine.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (parts.size < 3) return null
        val method = parts[0].uppercase()
        val target = parts[1]
        val version = parts[2]
        val headers = LinkedHashMap<String, String>()
        for (line in lines.drop(1)) {
            val colon = line.indexOf(':')
            if (colon < 0) continue
            val name = line.substring(0, colon).trim().lowercase()
            val value = line.substring(colon + 1).trim()
            if (name.isEmpty()) continue
            val existing = headers[name]
            if (existing != null) headers[name] = "$existing, $value" else headers[name] = value
        }
        val connectionHeader = (headers["connection"] ?: "").lowercase()
        var keepAlive = version == "HTTP/1.1"
        if (connectionHeader.contains("close")) keepAlive = false
        if (connectionHeader.contains("keep-alive")) keepAlive = true
        val isWebSocket = (headers["upgrade"] ?: "").lowercase() == "websocket"
        val contentType = (headers["content-type"] ?: "").lowercase()
        val isMultipart = contentType.startsWith("multipart/form-data")
        val chunked = (headers["transfer-encoding"] ?: "").lowercase().contains("chunked")
        val contentLength = maxOf(0L, headers["content-length"]?.trim()?.toLongOrNull() ?: 0L)
        return RequestHead(method, target, version, headers, keepAlive, contentLength, chunked, isMultipart, isWebSocket)
    }

    private fun bodyLimit(head: RequestHead): Long {
        if (head.isMultipart) {
            val config = engine.store.config
            val total = config.maxFileSize * maxOf(1, config.maxFilesPerSend).toLong() + 16L * 1024 * 1024
            return if (total < 0) Long.MAX_VALUE else total
        }
        // JSON API bodies are small; Socket.IO polling is not used.
        return 512L * 1024
    }

    /** Handles one HTTP request; returns true when the connection should stay alive. */
    private fun handleHttpRequest(head: RequestHead): Boolean {
        val limit = bodyLimit(head)
        if (!head.chunked && head.contentLength > limit) {
            respondTooLarge(head)
            return false
        }
        var bodyFile: File? = null
        var fileOut: FileOutputStream? = null
        try {
            if (head.isMultipart) {
                try {
                    if (!tempDir.exists()) tempDir.mkdirs()
                } catch (_: Exception) {
                }
                val file = File.createTempFile("body-", ".tmp", tempDir)
                bodyFile = file
                fileOut = FileOutputStream(file)
            }
            val memory = ByteArrayOutputStream()
            val total = readBody(head, limit, memory, fileOut)
            if (total < 0) return false
            try {
                fileOut?.close()
            } catch (_: Exception) {
            }
            fileOut = null
            val request = DropFileHttpRequest(
                method = head.method,
                target = head.target,
                headers = head.headers,
                body = if (head.isMultipart) ByteArray(0) else memory.toByteArray(),
                bodyFile = if (head.isMultipart) bodyFile else null,
                remoteIp = remoteIp
            )
            val response = engine.handle(request)
            return sendResponse(response, keepAlive = head.keepAlive)
        } catch (e: Throwable) {
            try {
                respondInternalError()
            } catch (_: Throwable) {
            }
            return false
        } finally {
            try {
                fileOut?.close()
            } catch (_: Exception) {
            }
            try {
                bodyFile?.delete()
            } catch (_: Exception) {
            }
        }
    }

    /** Streams the request body into memory or a temp file. Returns -1 when an error response was sent. */
    private fun readBody(head: RequestHead, limit: Long, memory: ByteArrayOutputStream, fileOut: FileOutputStream?): Long {
        var total = 0L

        fun sink(bytes: ByteArray, offset: Int, length: Int): Boolean {
            if (length <= 0) return true
            total += length
            if (total > limit) return false
            if (fileOut != null) fileOut.write(bytes, offset, length) else memory.write(bytes, offset, length)
            return true
        }

        if (head.chunked) {
            while (true) {
                val line = readLine(4096) ?: return -1
                val sizePart = line.substringBefore(';').trim()
                val chunkSize = sizePart.toLongOrNull(16) ?: return -1
                if (chunkSize < 0) return -1
                if (chunkSize == 0L) {
                    // Consume optional trailer lines up to the terminating empty line.
                    while (true) {
                        val trailer = readLine(4096) ?: return -1
                        if (trailer.isEmpty()) break
                    }
                    return total
                }
                if (chunkSize > limit - total) {
                    respondTooLarge(head)
                    return -1
                }
                var remaining = chunkSize
                while (remaining > 0) {
                    if (buffer.isEmpty() && !fillMore()) return -1
                    val take = minOf(remaining, buffer.size.toLong()).toInt()
                    if (!sink(buffer, 0, take)) {
                        respondTooLarge(head)
                        return -1
                    }
                    dropBuffer(take)
                    remaining -= take
                }
                if (!ensureBuffered(2)) return -1
                if (buffer[0] != '\r'.code.toByte() || buffer[1] != '\n'.code.toByte()) return -1
                dropBuffer(2)
            }
        } else {
            var remaining = head.contentLength
            while (remaining > 0) {
                if (buffer.isEmpty() && !fillMore()) return -1
                val take = minOf(remaining, buffer.size.toLong()).toInt()
                if (!sink(buffer, 0, take)) {
                    respondTooLarge(head)
                    return -1
                }
                dropBuffer(take)
                remaining -= take
            }
            return total
        }
    }

    private fun respondTooLarge(head: RequestHead) {
        val lang = DropFileMessages.resolveLang(DropFileHttp.parseTarget(head.target).second, head.headers)
        val isMultipart = head.isMultipart
        val code = if (isMultipart) "FILE_TOO_LARGE" else "BODY_TOO_LARGE"
        val key = if (isMultipart) "fileTooLarge" else "bodyTooLarge"
        val params: Map<String, Any?> =
            if (isMultipart) mapOf("limit" to DropFileMessages.formatLimit(engine.store.config.maxFileSize, lang)) else emptyMap()
        val response = DropFileHttp.error(413, code, DropFileMessages.t(lang, key, params))
        DropFileHttp.applySecurityHeaders(response)
        try {
            sendResponse(response, keepAlive = false)
        } catch (_: Exception) {
        }
    }

    private fun respondBadRequest() {
        val response = DropFileHttp.text(400, "Bad Request")
        DropFileHttp.applySecurityHeaders(response)
        try {
            sendResponse(response, keepAlive = false)
        } catch (_: Exception) {
        }
    }

    private fun respondInternalError() {
        val response = DropFileHttp.text(500, "Internal Server Error")
        DropFileHttp.applySecurityHeaders(response)
        sendResponse(response, keepAlive = false)
    }

    // --- HTTP responses ------------------------------------------------------

    private fun rawWriteFlush(data: ByteArray) {
        synchronized(writeLock) {
            output.write(data)
            output.flush()
        }
    }

    private fun sendResponse(response: DropFileHttpResponse, keepAlive: Boolean): Boolean {
        val headers = LinkedHashMap(response.headers)
        val length = response.contentLength
        headers["Content-Length"] = length.toString()
        val shouldKeepAlive = keepAlive && !response.closeConnection
        headers["Connection"] = if (shouldKeepAlive) "keep-alive" else "close"
        if (headers["Cache-Control"] == null && response.file == null) {
            headers["Cache-Control"] = "no-store"
        }
        val sb = StringBuilder()
        sb.append("HTTP/1.1 ").append(response.status).append(' ').append(DropFileHttp.statusText(response.status)).append("\r\n")
        for ((key, value) in headers) {
            sb.append(key).append(": ").append(value).append("\r\n")
        }
        sb.append("\r\n")
        val headerBytes = sb.toString().toByteArray(Charsets.UTF_8)
        val file = response.file
        if (file != null) {
            rawWriteFlush(headerBytes)
            try {
                FileInputStream(file).use { stream ->
                    if (response.fileOffset > 0) {
                        var skipped = 0L
                        while (skipped < response.fileOffset) {
                            val step = stream.skip(response.fileOffset - skipped)
                            if (step <= 0) break
                            skipped += step
                        }
                    }
                    var remaining = length
                    val chunk = ByteArray(64 * 1024)
                    while (remaining > 0) {
                        val toRead = minOf(remaining, chunk.size.toLong()).toInt()
                        val read = stream.read(chunk, 0, toRead)
                        if (read <= 0) break
                        synchronized(writeLock) { output.write(chunk, 0, read) }
                        remaining -= read
                    }
                    synchronized(writeLock) { output.flush() }
                }
            } catch (_: Exception) {
                return false
            }
        } else {
            synchronized(writeLock) {
                output.write(headerBytes)
                val body = response.body
                if (body != null && body.isNotEmpty()) output.write(body)
                output.flush()
            }
        }
        return shouldKeepAlive
    }

    // --- WebSocket -----------------------------------------------------------

    private fun startWebSocket(head: RequestHead) {
        val key = head.headers["sec-websocket-key"]
        if (key.isNullOrEmpty()) {
            val response = DropFileHttp.text(400, "Bad Request")
            DropFileHttp.applySecurityHeaders(response)
            try {
                sendResponse(response, keepAlive = false)
            } catch (_: Exception) {
            }
            return
        }
        val accept = Ws.acceptKey(key)
        val handshake = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: $accept\r\n\r\n"
        rawWriteFlush(handshake.toByteArray(Charsets.US_ASCII))

        val queue = LinkedBlockingQueue<WsOut>()
        wsQueue = queue
        val writer = Thread({ wsWriterLoop(queue) }, "dropfile-ws-writer")
        writer.isDaemon = true
        writerThread = writer
        writer.start()

        val session = engine.webSocketConnected(
            send = { text -> if (!closed) queue.offer(WsOut.Text(text)) },
            close = { queue.offer(WsOut.Close) }
        )
        wsSession = session
        runWebSocketLoop(session, queue)
    }

    private fun wsWriterLoop(queue: LinkedBlockingQueue<WsOut>) {
        try {
            while (true) {
                when (val item = queue.take()) {
                    is WsOut.Text -> {
                        synchronized(writeLock) {
                            output.write(Ws.textFrame(item.text))
                            output.flush()
                        }
                    }
                    is WsOut.Frame -> {
                        synchronized(writeLock) {
                            output.write(Ws.encodeFrame(item.opcode, item.payload))
                            output.flush()
                        }
                    }
                    WsOut.Close -> {
                        try {
                            synchronized(writeLock) {
                                output.write(Ws.closeFrame())
                                output.flush()
                            }
                        } catch (_: Exception) {
                        }
                        closeSocket()
                        return
                    }
                }
            }
        } catch (_: InterruptedException) {
            // Connection closed.
        } catch (_: Throwable) {
            closeSocket()
        }
    }

    private fun runWebSocketLoop(session: SocketSession, queue: LinkedBlockingQueue<WsOut>) {
        while (!closed) {
            val frame: WsFrame = readWsFrame() ?: break
            when (frame.opcode) {
                Ws.OPCODE_TEXT, Ws.OPCODE_BINARY -> {
                    if (frame.fin) {
                        handleWsMessage(frame.opcode, frame.payload)
                    } else {
                        fragmentOpcode = frame.opcode
                        fragmentBuffer = ByteArrayOutputStream().apply { write(frame.payload) }
                    }
                }
                Ws.OPCODE_CONTINUATION -> {
                    if (fragmentOpcode < 0) continue
                    val fragment = fragmentBuffer ?: continue
                    if (fragment.size() + frame.payload.size > MAX_FRAGMENT_SIZE) break
                    fragment.write(frame.payload)
                    if (frame.fin) {
                        val opcode = fragmentOpcode
                        val payload = fragment.toByteArray()
                        fragmentOpcode = -1
                        fragmentBuffer = null
                        handleWsMessage(opcode, payload)
                    }
                }
                Ws.OPCODE_PING -> queue.offer(WsOut.Frame(Ws.OPCODE_PONG, frame.payload))
                Ws.OPCODE_PONG -> {}
                Ws.OPCODE_CLOSE -> {
                    val active = wsSession
                    wsSession = null
                    try {
                        rawWriteFlush(Ws.closeFrame())
                    } catch (_: Exception) {
                    }
                    if (active != null) engine.socketClosed(active.sid)
                    return
                }
                else -> {}
            }
        }
    }

    private fun handleWsMessage(opcode: Int, payload: ByteArray) {
        if (opcode != Ws.OPCODE_TEXT) return
        val session = wsSession ?: return
        if (closed) return
        val text = String(payload, Charsets.UTF_8)
        engine.socketReceived(session.sid, text)
    }

    private fun readWsFrame(): WsFrame? {
        val header = readExact(2) ?: return null
        val b0 = header[0].toInt() and 0xFF
        val b1 = header[1].toInt() and 0xFF
        val fin = (b0 and 0x80) != 0
        val opcode = b0 and 0x0F
        val masked = (b1 and 0x80) != 0
        var length = (b1 and 0x7F).toLong()
        if (length == 126L) {
            val ext = readExact(2) ?: return null
            length = ((ext[0].toLong() and 0xFF) shl 8) or (ext[1].toLong() and 0xFF)
        } else if (length == 127L) {
            val ext = readExact(8) ?: return null
            var value = 0L
            for (byte in ext) value = (value shl 8) or (byte.toLong() and 0xFF)
            if (value < 0) return null
            length = value
        }
        if (length < 0 || length > MAX_WS_FRAME_SIZE) return null
        val maskKey = if (masked) (readExact(4) ?: return null) else null
        val payload = readExact(length.toInt()) ?: return null
        if (maskKey != null) {
            for (i in payload.indices) {
                payload[i] = (payload[i].toInt() xor maskKey[i % 4].toInt()).toByte()
            }
        }
        return WsFrame(fin, opcode, payload)
    }

    // --- Cleanup -------------------------------------------------------------

    private fun cleanup() {
        if (closed) return
        closed = true
        closeSocket()
        try {
            writerThread?.interrupt()
        } catch (_: Exception) {
        }
        val session = wsSession
        wsSession = null
        if (session != null) engine.socketClosed(session.sid)
        onClosed(this)
    }

    companion object {
        private const val MAX_WS_FRAME_SIZE = 8L * 1024 * 1024
        private const val MAX_FRAGMENT_SIZE = 8 * 1024 * 1024

        private fun normalizeIp(raw: String?): String {
            var ip = raw ?: return "unknown"
            val percent = ip.indexOf('%')
            if (percent >= 0) ip = ip.substring(0, percent)
            if (ip.startsWith("::ffff:")) ip = ip.substring(7)
            return if (ip.isEmpty()) "unknown" else ip
        }

        private fun indexOfBytes(data: ByteArray, pattern: ByteArray): Int {
            if (pattern.isEmpty()) return 0
            if (data.size < pattern.size) return -1
            val first = pattern[0]
            val last = data.size - pattern.size
            var i = 0
            while (i <= last) {
                if (data[i] == first) {
                    var j = 1
                    while (j < pattern.size && data[i + j] == pattern[j]) j++
                    if (j == pattern.size) return i
                }
                i++
            }
            return -1
        }
    }
}
