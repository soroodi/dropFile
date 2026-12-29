// dropFile Host (Android) — request engine: implements the dropFile HTTP API,
// static web app serving, and the Socket.IO (websocket-only) realtime layer on
// top of the in-memory room store. Plain Kotlin/JVM (no Android dependencies).

package app.dropfile.host.core

import java.io.File
import java.net.URI
import java.util.Locale
import java.util.UUID

/** Source of the bundled web app files (`public/`). */
interface WebRoot {
    /** Returns the bytes of a normalized relative path (no leading slash), or null if absent. */
    fun read(relativePath: String): ByteArray?
}

/** Serves the web app from a directory on disk (used by unit tests and desktop tooling). */
class FileWebRoot(rootDir: File) : WebRoot {
    private val root: File = rootDir.canonicalFile

    override fun read(relativePath: String): ByteArray? {
        if (relativePath.isEmpty()) return null
        return try {
            val candidate = File(root, relativePath).canonicalFile
            val rootPrefix = root.path + File.separator
            if (!candidate.path.startsWith(rootPrefix) || !candidate.isFile) return null
            candidate.readBytes()
        } catch (e: Exception) {
            null
        }
    }
}

class DropFileAddress(
    val name: String,
    val address: String,
    val url: String,
    val recommended: Boolean,
    val virtual: Boolean
) {
    fun toJson(): Map<String, Any?> = Json.obj(
        "name" to name,
        "address" to address,
        "url" to url,
        "recommended" to recommended,
        "virtual" to virtual
    )
}

class EngineConfig(
    var webRoot: WebRoot,
    var port: Int,
    var addresses: List<DropFileAddress>,
    var store: StoreConfig,
    var version: String = "2.0.0"
)

class SocketSession(
    val sid: String,
    val engineSid: String,
    now: Double,
    val send: (String) -> Unit,
    val close: () -> Unit
) {
    var roomCode: String? = null
    var role: Role? = null
    var token: String? = null
    var lastPongAt: Double = now
    var lastPingAt: Double = now
    @Volatile
    var closed: Boolean = false

    val authenticated: Boolean
        get() = role != null && roomCode != null && token != null

    fun emit(event: String, args: List<Any?> = emptyList()) {
        if (closed) return
        send(SocketIO.eventPacket(event, args))
    }
}

class Engine(val config: EngineConfig, private val qrGenerator: (String) -> String) {
    val store: RoomStore = RoomStore(config.store)
    private val lock = Any()
    private val sessions: LinkedHashMap<String, SocketSession> = LinkedHashMap()
    private var sessionCounter = 0

    /** Updates the listening port and LAN addresses once the server is bound. */
    fun updateNetwork(port: Int, addresses: List<DropFileAddress>) {
        synchronized(lock) {
            config.port = port
            config.addresses = addresses
        }
    }

    // --- Request handling ---------------------------------------------------

    fun handle(request: DropFileHttpRequest): DropFileHttpResponse {
        val lang = DropFileMessages.resolveLang(request.query, request.headers)
        var response: DropFileHttpResponse
        try {
            response = if (request.path == "/api" || request.path.startsWith("/api/")) {
                routeAPI(request, lang)
            } else {
                serveStatic(request, lang)
            }
        } catch (e: DropFileException) {
            var resolved = e
            if (e.code == "FILE_TOO_LARGE") {
                val current = e.params["limit"] as? String ?: ""
                if (current.isEmpty()) {
                    resolved = DropFileException(
                        status = e.status,
                        code = e.code,
                        key = "fileTooLarge",
                        params = mapOf("limit" to DropFileMessages.formatLimit(store.config.maxFileSize, lang)),
                        extra = e.extra
                    )
                }
            }
            response = DropFileHttp.error(resolved.status, resolved.code, resolved.messageFor(lang), resolved.extra)
        } catch (e: Exception) {
            response = DropFileHttp.error(500, "INTERNAL_ERROR", DropFileMessages.t(lang, "internalError"))
        }
        DropFileHttp.applySecurityHeaders(response)
        return response
    }

    private fun routeAPI(request: DropFileHttpRequest, lang: String): DropFileHttpResponse {
        val parts = request.path.split('/').filter { it.isNotEmpty() }
        val method = request.method

        if (parts.size == 2 && parts[0] == "api" && parts[1] == "health" && method == "GET") {
            return DropFileHttp.json(200, Json.obj("ok" to true, "name" to "dropFile", "version" to config.version))
        }
        if (parts.size == 2 && parts[0] == "api" && parts[1] == "info" && method == "GET") {
            return DropFileHttp.json(200, infoPayload())
        }
        if (parts.size == 2 && parts[0] == "api" && parts[1] == "rooms" && method == "POST") {
            return createRoom(request, lang)
        }
        if (parts.size < 3 || parts[0] != "api" || parts[1] != "rooms") {
            return DropFileHttp.error(404, "NOT_FOUND", DropFileMessages.t(lang, "apiNotFound"))
        }
        val code = DropFileUtil.normalizeRoomCode(parts[2])

        // /api/rooms/:code/public
        if (parts.size == 4 && parts[3] == "public" && method == "GET") {
            val room = findRoomOr404(code)
            return synchronized(lock) { DropFileHttp.json(200, store.joinInfo(room)) }
        }
        // /api/rooms/:code/pair
        if (parts.size == 4 && parts[3] == "pair" && method == "POST") {
            return pairGuest(request, code, lang)
        }
        // /api/rooms/:code/regenerate-code
        if (parts.size == 4 && parts[3] == "regenerate-code" && method == "POST") {
            val auth = participantAuth(request, code)
            if (auth.role != Role.HOST) {
                return DropFileHttp.error(403, "FORBIDDEN", DropFileMessages.t(lang, "forbiddenHostOnly"))
            }
            return synchronized(lock) {
                val pairingCode = store.regeneratePairingCode(auth.room)
                DropFileHttp.json(200, Json.obj("pairingCode" to pairingCode))
            }
        }
        // /api/rooms/:code/text
        if (parts.size == 4 && parts[3] == "text" && method == "POST") {
            val auth = participantAuth(request, code)
            requirePaired(auth.room)
            val body = DropFileHttp.jsonBody(request)
            val raw = body["text"] as? String
                ?: throw DropFileException(status = 400, code = "EMPTY_TEXT", key = "emptyText")
            val text = raw.replace("\r\n", "\n").trim()
            if (text.isEmpty()) {
                throw DropFileException(status = 400, code = "EMPTY_TEXT", key = "emptyText")
            }
            if (text.length > store.config.maxTextLength) {
                throw DropFileException(
                    status = 413,
                    code = "TEXT_TOO_LONG",
                    key = "textTooLong",
                    params = mapOf("max" to store.config.maxTextLength)
                )
            }
            return synchronized(lock) {
                if (store.getRoom(code) !== auth.room || auth.room.guest == null) {
                    throw DropFileException(status = 404, code = "ROOM_NOT_FOUND", key = "roomNotFound")
                }
                val actor = actorOf(auth.room, auth.role)
                val item = store.addText(auth.room, text, auth.role, actor)
                emitItem(auth.room, item)
                DropFileHttp.json(201, Json.obj("item" to store.itemFor(item, auth.room.code, auth.token)))
            }
        }
        // /api/rooms/:code/files
        if (parts.size == 4 && parts[3] == "files" && method == "POST") {
            return uploadFiles(request, code, lang)
        }
        // /api/rooms/:code/files/:itemId/(download|preview)
        if (parts.size == 6 && parts[3] == "files" && (parts[5] == "download" || parts[5] == "preview") && method == "GET") {
            return fileRoute(request, code, parts[4], parts[5] == "preview")
        }
        // /api/rooms/:code  (GET state, DELETE room)
        if (parts.size == 3) {
            if (method == "GET") {
                val auth = participantAuth(request, code)
                return synchronized(lock) {
                    DropFileHttp.json(200, store.buildState(auth.room, auth.role, auth.token))
                }
            }
            if (method == "DELETE") {
                val auth = participantAuth(request, code)
                return synchronized(lock) {
                    closeRoomLocked(auth.room, reason = "closed")
                    DropFileHttp.json(200, Json.obj("ok" to true))
                }
            }
        }
        return DropFileHttp.error(404, "NOT_FOUND", DropFileMessages.t(lang, "apiNotFound"))
    }

    // --- API helpers --------------------------------------------------------

    private class ParticipantAuth(val room: Room, val role: Role, val token: String)

    private fun findRoomOr404(code: String): Room {
        if (!DropFileUtil.isValidRoomCode(code)) {
            throw DropFileException(status = 404, code = "ROOM_NOT_FOUND", key = "roomNotFound")
        }
        return synchronized(lock) {
            store.getRoom(code)
                ?: throw DropFileException(status = 404, code = "ROOM_NOT_FOUND", key = "roomNotFound")
        }
    }

    private fun participantToken(request: DropFileHttpRequest): String? {
        val header = request.header("authorization")
        if (header != null) {
            val trimmed = header.trim()
            if (trimmed.lowercase(Locale.ROOT).startsWith("bearer ")) {
                val token = trimmed.substring(7).trim()
                if (token.isNotEmpty()) return token
            }
        }
        val fromQuery = request.query["token"]
        if (!fromQuery.isNullOrEmpty()) return fromQuery
        return null
    }

    private fun participantAuth(request: DropFileHttpRequest, code: String): ParticipantAuth {
        val room = findRoomOr404(code)
        val token = participantToken(request) ?: ""
        return synchronized(lock) {
            val role = store.resolveRole(room, token)
                ?: throw DropFileException(status = 401, code = "UNAUTHORIZED", key = "unauthorized")
            ParticipantAuth(room, role, token)
        }
    }

    private fun requirePaired(room: Room) {
        synchronized(lock) {
            if (room.guest == null) {
                throw DropFileException(status = 409, code = "NOT_PAIRED", key = "notPaired")
            }
        }
    }

    private fun actorOf(room: Room, role: Role): String {
        return synchronized(lock) { room.participant(role)?.name ?: "" }
    }

    private fun infoPayload(): Map<String, Any?> {
        return synchronized(lock) {
            val addresses = config.addresses.map { it.toJson() }
            val recommended = config.addresses.firstOrNull()?.url ?: "http://localhost:${config.port}"
            val storeConfig = store.config
            Json.obj(
                "name" to "dropFile",
                "version" to config.version,
                "port" to config.port,
                "addresses" to addresses,
                "recommendedBaseUrl" to recommended,
                "publicUrlConfigured" to false,
                "limits" to Json.obj(
                    "maxFileSize" to storeConfig.maxFileSize,
                    "maxFilesPerSend" to storeConfig.maxFilesPerSend,
                    "maxRoomBytes" to storeConfig.maxRoomBytes,
                    "maxTextLength" to storeConfig.maxTextLength
                ),
                "roomTtlMinutes" to (storeConfig.roomTtlMs / 60_000.0).toInt()
            )
        }
    }

    private fun hostnameFromHostHeader(hostHeader: String): String {
        val raw = hostHeader.trim()
        if (raw.isEmpty()) return ""
        if (raw.startsWith("[")) {
            val close = raw.indexOf(']')
            return if (close >= 0) raw.substring(1, close) else raw
        }
        val colon = raw.indexOf(':')
        return if (colon >= 0) raw.substring(0, colon) else raw
    }

    private fun isLoopbackHost(hostname: String): Boolean {
        val host = hostname.lowercase(Locale.ROOT).trim('[', ']')
        return host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "0.0.0.0" || host.endsWith(".localhost")
    }

    private fun isLocalOnlyUrl(value: String): Boolean {
        val host = try {
            URI(value).host
        } catch (e: Exception) {
            null
        } ?: return true
        return isLoopbackHost(host)
    }

    /** Picks the origin other devices should open (mirrors network.pickBaseUrl). */
    private fun pickBaseUrl(request: DropFileHttpRequest): String {
        val hostHeader = request.header("host") ?: ""
        val hostname = hostnameFromHostHeader(hostHeader)
        if (hostname.isNotEmpty() && !isLoopbackHost(hostname)) {
            return "http://$hostHeader"
        }
        val first = config.addresses.firstOrNull()
        if (first != null && first.url.isNotEmpty()) return first.url
        return "http://localhost:${config.port}"
    }

    private fun createRoom(request: DropFileHttpRequest, lang: String): DropFileHttpResponse {
        val body = DropFileHttp.jsonBody(request)
        val rawName = (body["name"] as? String) ?: (body["hostName"] as? String)
        val rawType = (body["type"] as? String) ?: (body["hostType"] as? String)
        val hostName = DropFileUtil.sanitizeName(rawName, DropFileMessages.t(lang, "defaultHostName"), store.config.maxNameLength)
        val hostType = DropFileUtil.sanitizeName(rawType, DropFileMessages.t(lang, "defaultDeviceName"), 30)
        val baseUrl = pickBaseUrl(request)
        val localOnly = isLocalOnlyUrl(baseUrl)

        return synchronized(lock) {
            val created = store.createRoom(
                hostName = hostName,
                hostType = hostType,
                hostIp = request.remoteIp,
                localOnly = localOnly
            )
            val room = created.room
            val joinUrl = "$baseUrl/r/${room.code}"
            val qr = qrGenerator(joinUrl)
            room.joinUrl = joinUrl
            room.qrDataUrl = qr
            val state = store.buildState(room, Role.HOST, created.hostToken)
            state["hostToken"] = created.hostToken
            DropFileHttp.json(201, state)
        }
    }

    private fun pairGuest(request: DropFileHttpRequest, code: String, lang: String): DropFileHttpResponse {
        val room = findRoomOr404(code)
        val body = DropFileHttp.jsonBody(request)
        val rawName = body["name"] as? String
        val rawType = body["type"] as? String
        val guestName = DropFileUtil.sanitizeName(rawName, DropFileMessages.t(lang, "defaultGuestName"), store.config.maxNameLength)
        val guestType = DropFileUtil.sanitizeName(rawType, DropFileMessages.t(lang, "defaultDeviceName"), 30)

        return synchronized(lock) {
            if (store.getRoom(code) !== room) {
                throw DropFileException(status = 404, code = "ROOM_NOT_FOUND", key = "roomNotFound")
            }
            val guestToken = store.pairGuest(room, body["code"] as? String, guestName, guestType)
            val guest = room.guest
            if (guest != null) {
                emitToRole(
                    room, Role.HOST, "room:paired", listOf(
                        Json.obj(
                            "room" to store.publicRoom(room),
                            "peer" to Json.obj("name" to guest.name, "type" to guest.type, "online" to false)
                        )
                    )
                )
            }
            val state = store.buildState(room, Role.GUEST, guestToken)
            state["guestToken"] = guestToken
            DropFileHttp.json(200, state)
        }
    }

    private fun uploadFiles(request: DropFileHttpRequest, code: String, lang: String): DropFileHttpResponse {
        val auth = participantAuth(request, code)
        requirePaired(auth.room)

        // Precheck (same as uploadPrecheck in src/app.js).
        val room = auth.room
        synchronized(lock) {
            if (room.items.size >= store.config.maxRoomItems) {
                throw DropFileException(status = 413, code = "ROOM_FULL", key = "roomFull")
            }
            val remaining = store.config.maxRoomBytes - room.totalBytes
            val contentLength = request.header("content-length")?.trim()?.toDoubleOrNull() ?: 0.0
            if (remaining <= 0 || (contentLength > 0 && contentLength.toLong() > remaining + 1024 * 1024)) {
                throw DropFileException(status = 413, code = "ROOM_BYTES_FULL", key = "roomBytesFull")
            }
        }

        val boundary = DropFileHttp.multipartBoundary(request.header("content-type"))
        val tempRoot = File(store.config.tempDir, "dropfile-upload-${UUID.randomUUID()}")
        try {
            var parsedFiles: List<MultipartFile> = emptyList()
            if (boundary != null) {
                val sourceFile: File
                var createdTempBody = false
                val bodyFile = request.bodyFile
                if (bodyFile != null) {
                    sourceFile = bodyFile
                } else {
                    if (!tempRoot.exists() && !tempRoot.mkdirs()) {
                        throw DropFileException(status = 400, code = "UPLOAD_ERROR", key = "uploadError")
                    }
                    val tempBody = File(tempRoot, "body")
                    try {
                        tempBody.writeBytes(request.body)
                    } catch (e: Exception) {
                        throw DropFileException(status = 400, code = "UPLOAD_ERROR", key = "uploadError")
                    }
                    sourceFile = tempBody
                    createdTempBody = true
                }
                try {
                    parsedFiles = MultipartParser.parse(
                        file = sourceFile,
                        boundary = boundary,
                        maxFileSize = store.config.maxFileSize,
                        maxFiles = store.config.maxFilesPerSend,
                        tempDir = File(tempRoot, "parts"),
                        limitText = DropFileMessages.formatLimit(store.config.maxFileSize, lang)
                    )
                } catch (e: DropFileException) {
                    if (createdTempBody) sourceFile.delete()
                    throw e
                }
            }

            if (parsedFiles.isEmpty()) {
                throw DropFileException(status = 400, code = "NO_FILE", key = "noFile")
            }

            return synchronized(lock) {
                if (store.getRoom(code) !== room) {
                    parsedFiles.forEach { it.tempFile.delete() }
                    throw DropFileException(status = 404, code = "ROOM_NOT_FOUND", key = "roomNotFound")
                }
                val incomingBytes = parsedFiles.sumOf { it.size }
                val overCapacity = room.items.size + parsedFiles.size > store.config.maxRoomItems
                val overBytes = room.totalBytes + incomingBytes > store.config.maxRoomBytes
                if (overCapacity || overBytes) {
                    parsedFiles.forEach { it.tempFile.delete() }
                    throw DropFileException(
                        status = 413,
                        code = if (overBytes) "ROOM_BYTES_FULL" else "ROOM_FULL",
                        key = if (overBytes) "roomBytesFull" else "roomFull"
                    )
                }

                val actor = room.participant(auth.role)?.name ?: ""
                val created = ArrayList<RoomItem>()
                for (file in parsedFiles) {
                    val storedName = UUID.randomUUID().toString()
                    val destination = File(room.dir, storedName)
                    try {
                        if (!room.dir.exists()) room.dir.mkdirs()
                        if (!file.tempFile.renameTo(destination)) {
                            file.tempFile.copyTo(destination, overwrite = true)
                            file.tempFile.delete()
                            if (!destination.exists()) throw IllegalStateException("move failed")
                        }
                    } catch (e: Exception) {
                        parsedFiles.forEach { it.tempFile.delete() }
                        destination.delete()
                        throw DropFileException(status = 400, code = "UPLOAD_ERROR", key = "uploadError")
                    }
                    val item = store.addUploadedFile(
                        room = room,
                        originalName = file.originalName,
                        storedName = storedName,
                        size = file.size,
                        by = auth.role,
                        name = actor
                    )
                    created.add(item)
                    emitItem(room, item)
                }
                DropFileHttp.json(
                    201,
                    Json.obj(
                        "items" to created.map { store.itemFor(it, room.code, auth.token) },
                        "peerOnline" to store.peerOnline(room, auth.role)
                    )
                )
            }
        } finally {
            try {
                tempRoot.deleteRecursively()
            } catch (_: Exception) {
            }
        }
    }

    private fun fileRoute(request: DropFileHttpRequest, code: String, itemId: String, preview: Boolean): DropFileHttpResponse {
        val auth = participantAuth(request, code)
        return synchronized(lock) {
            val item = store.findItem(auth.room, itemId)
            val file = if (item != null && item.kind == "file") store.fileFor(auth.room, item) else null
            if (item == null || file == null || !file.exists() || !file.isFile) {
                throw DropFileException(status = 404, code = "FILE_NOT_FOUND", key = "fileNotFound")
            }
            val fileSize = if (file.exists()) file.length() else item.size
            val headers = LinkedHashMap<String, String>()
            headers["Content-Type"] = item.mime ?: "application/octet-stream"
            headers["Cache-Control"] = "private, no-store"
            headers["X-Content-Type-Options"] = "nosniff"
            if (preview) {
                if (item.previewKind.isNullOrEmpty()) {
                    throw DropFileException(status = 415, code = "NOT_PREVIEWABLE", key = "notPreviewable")
                }
            } else {
                headers["Content-Disposition"] = DropFileUtil.contentDispositionAttachment(item.name ?: "file")
            }
            DropFileHttpResponse(status = 200, headers = headers, file = file, fileOffset = 0, fileLength = fileSize)
        }
    }

    // --- Static web app -----------------------------------------------------

    private fun serveStatic(request: DropFileHttpRequest, lang: String): DropFileHttpResponse {
        val method = request.method
        if (method != "GET" && method != "HEAD") {
            return DropFileHttp.error(404, "NOT_FOUND", DropFileMessages.t(lang, "apiNotFound"))
        }
        val requestPath = request.path
        var relative = if (requestPath == "/") "index.html" else requestPath.trimStart('/')
        if (relative.isEmpty()) relative = "index.html"

        fun serveBytes(data: ByteArray, relativePath: String, cacheControl: String): DropFileHttpResponse {
            val type = DropFileUtil.mimeTypeForWebAsset(relativePath)
            val headers = LinkedHashMap<String, String>()
            headers["Content-Type"] = type
            headers["Cache-Control"] = cacheControl
            return DropFileHttpResponse(
                status = 200,
                headers = headers,
                body = if (method == "HEAD") ByteArray(0) else data
            )
        }

        if (!relative.contains("..") && !relative.contains('\u0000')) {
            val data = config.webRoot.read(relative)
            if (data != null) {
                val base = relative.substringAfterLast('/')
                val cache = if (base == "sw.js" || base.endsWith(".html")) "no-cache" else "public, max-age=300, must-revalidate"
                return serveBytes(data, relative, cache)
            }
        }

        // SPA fallback: every other page (/, /send, /receive, /r/:code, unknown paths) gets index.html.
        val index = config.webRoot.read("index.html")
        if (index != null) {
            return serveBytes(index, "index.html", "no-cache")
        }
        return DropFileHttp.text(
            500,
            "DropFile web assets are missing from the app bundle.",
            extraHeaders = mapOf("Cache-Control" to "no-store")
        )
    }

    // --- Sockets (Socket.IO over websocket) ---------------------------------

    fun webSocketConnected(send: (String) -> Unit, close: () -> Unit): SocketSession {
        synchronized(lock) {
            sessionCounter += 1
            val sid = DropFileUtil.randomToken(bytes = 12)
            val engineSid = DropFileUtil.randomToken(bytes = 12)
            val session = SocketSession(sid = sid, engineSid = engineSid, now = nowMs(), send = send, close = close)
            sessions[sid] = session
            send(SocketIO.openPacket(engineSid))
            return session
        }
    }

    fun socketReceived(sid: String, text: String) {
        synchronized(lock) {
            val session = sessions[sid] ?: return
            if (session.closed) return
            session.lastPongAt = nowMs()
            when (val packet = SocketIO.parse(text)) {
                is SocketPacket.Pong -> {}
                is SocketPacket.Ping -> session.send(SocketIO.PONG_PACKET)
                is SocketPacket.Disconnect -> {
                    removeSocketLocked(sid)
                    session.close()
                }
                is SocketPacket.Connect -> {
                    if (session.authenticated) return
                    val auth = packet.auth
                    val code = DropFileUtil.normalizeRoomCode(auth["roomCode"] as? String)
                    val token = (auth["token"] as? String) ?: ""
                    val room = store.getRoom(code)
                    if (room == null) {
                        session.closed = true
                        sessions.remove(sid)
                        session.send(SocketIO.connectError("ROOM_NOT_FOUND"))
                        session.close()
                        return
                    }
                    val role = store.resolveRole(room, token)
                    if (role == null) {
                        session.closed = true
                        sessions.remove(sid)
                        session.send(SocketIO.connectError("UNAUTHORIZED"))
                        session.close()
                        return
                    }
                    session.roomCode = code
                    session.role = role
                    session.token = token
                    store.touch(room)
                    room.addSocket(sid, role)
                    session.send(SocketIO.connectAck(sid))
                    session.emit("room:snapshot", listOf(store.buildState(room, role, token)))
                    emitToPeer(room, role, "peer:presence", listOf(Json.obj("role" to role.value, "online" to true)))
                }
                is SocketPacket.Event -> {
                    if (session.authenticated) {
                        val code = session.roomCode
                        if (packet.name == "room:touch" && code != null) {
                            store.getRoom(code)?.let { store.touch(it) }
                        }
                    }
                }
                is SocketPacket.Unknown -> {}
            }
        }
    }

    fun socketClosed(sid: String) {
        synchronized(lock) {
            val session = sessions[sid] ?: return
            session.closed = true
            removeSocketLocked(sid)
        }
    }

    private fun removeSocketLocked(sid: String) {
        val session = sessions.remove(sid) ?: return
        session.closed = true
        val code = session.roomCode ?: return
        val role = session.role ?: return
        val room = store.getRoom(code) ?: return
        room.removeSocket(sid, role)
        if (room.sockets(role).isEmpty()) {
            emitToPeer(room, role, "peer:presence", listOf(Json.obj("role" to role.value, "online" to false)))
        }
        store.touch(room)
    }

    /** Sends Engine.IO pings and drops sockets that stopped answering. */
    fun tickSockets(now: Double = nowMs()) {
        synchronized(lock) {
            for (sid in sessions.keys.toList()) {
                val session = sessions[sid] ?: continue
                if (session.closed) continue
                if (now - session.lastPongAt > SocketIO.PING_INTERVAL_MS + SocketIO.PING_TIMEOUT_MS) {
                    session.closed = true
                    removeSocketLocked(sid)
                    session.close()
                    continue
                }
                if (now - session.lastPingAt >= SocketIO.PING_INTERVAL_MS) {
                    session.lastPingAt = now
                    session.send(SocketIO.PING_PACKET)
                }
            }
        }
    }

    private fun emitItem(room: Room, item: RoomItem) {
        for (role in listOf(Role.HOST, Role.GUEST)) {
            for (sid in room.sockets(role).toList()) {
                val session = sessions[sid] ?: continue
                if (session.closed) continue
                val token = session.token ?: continue
                val code = session.roomCode ?: continue
                session.emit("item:new", listOf(store.itemFor(item, code, token)))
            }
        }
    }

    private fun emitToRole(room: Room, role: Role, event: String, args: List<Any?>) {
        for (sid in room.sockets(role).toList()) {
            sessions[sid]?.emit(event, args)
        }
    }

    private fun emitToPeer(room: Room, role: Role, event: String, args: List<Any?>) {
        if (room.guest == null) return
        emitToRole(room, role.peer(), event, args)
    }

    // --- Closing rooms & janitor --------------------------------------------

    private fun closeRoomLocked(room: Room, reason: String) {
        if (store.getRoom(room.code) !== room) return
        store.takeRoom(room.code)
        for (sid in room.allSocketIds.toList()) {
            val session = sessions.remove(sid) ?: continue
            // Emit before marking the session closed, otherwise emit() is a no-op.
            session.emit("room:closed", listOf(Json.obj("reason" to reason)))
            session.closed = true
            session.close()
        }
        room.hostSockets.clear()
        room.guestSockets.clear()
        store.removeRoomFiles(room)
    }

    fun runJanitor(now: Double = nowMs()) {
        synchronized(lock) {
            for (room in store.rooms.values.toList()) {
                if (store.isExpired(room, now = now)) closeRoomLocked(room, reason = "expired")
            }
        }
    }

    fun shutdown() {
        synchronized(lock) {
            for (room in store.rooms.values.toList()) {
                closeRoomLocked(room, reason = "closed")
            }
            for (session in sessions.values) {
                session.closed = true
                session.close()
            }
            sessions.clear()
        }
    }
}
