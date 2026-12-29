// dropFile Host — request engine: implements the DropFile HTTP API, static web
// app serving, and the Socket.IO (websocket-only) realtime layer on top of the
// in-memory room store. Platform independent (Foundation only).

import Foundation

public struct DropFileAddress {
    public let name: String
    public let address: String
    public let url: String
    public let recommended: Bool
    public let virtual: Bool

    public init(name: String, address: String, url: String, recommended: Bool, virtual: Bool) {
        self.name = name
        self.address = address
        self.url = url
        self.recommended = recommended
        self.virtual = virtual
    }

    public var json: [String: Any] {
        ["name": name, "address": address, "url": url, "recommended": recommended, "virtual": virtual]
    }
}

public struct DropFileEngineConfig {
    public var webRoot: URL
    public var port: Int
    public var addresses: [DropFileAddress]
    public var version: String
    public var store: DropFileStoreConfig

    public init(webRoot: URL, port: Int, addresses: [DropFileAddress], store: DropFileStoreConfig, version: String = "2.0.0") {
        self.webRoot = webRoot
        self.port = port
        self.addresses = addresses
        self.store = store
        self.version = version
    }
}

public final class DropFileSocketSession {
    public let sid: String
    public let engineSid: String
    public var roomCode: String?
    public var role: DropFileRole?
    public var token: String?
    public var lastPongAt: Double
    public var lastPingAt: Double
    public var closed = false
    public let send: (String) -> Void
    public let close: () -> Void

    public init(sid: String, engineSid: String, now: Double, send: @escaping (String) -> Void, close: @escaping () -> Void) {
        self.sid = sid
        self.engineSid = engineSid
        self.lastPongAt = now
        self.lastPingAt = now
        self.send = send
        self.close = close
    }

    public var authenticated: Bool {
        role != nil && roomCode != nil && token != nil
    }

    public func emit(_ event: String, _ args: [Any] = []) {
        if closed { return }
        send(DropFileSocketIO.eventPacket(event, args))
    }
}

public final class DropFileEngine {
    public var config: DropFileEngineConfig
    public let store: DropFileRoomStore
    private let lock = NSRecursiveLock()
    private var sessions: [String: DropFileSocketSession] = [:]
    private var sessionCounter = 0
    private let qrGenerator: (String) -> String

    public init(config: DropFileEngineConfig, qrGenerator: @escaping (String) -> String) {
        self.config = config
        self.store = DropFileRoomStore(config: config.store)
        self.qrGenerator = qrGenerator
    }

    /// Updates the listening port and LAN addresses once the server is bound
    /// (the QR/join URL and /api/info depend on the actual port).
    public func updateNetwork(port: Int, addresses: [DropFileAddress]) {
        lock.lock()
        config.port = port
        config.addresses = addresses
        lock.unlock()
    }

    // MARK: - Request handling

    public func handle(_ request: DropFileHTTPRequest) -> DropFileHTTPResponse {
        let lang = DropFileMessages.resolveLang(query: request.query, headers: request.headers)
        var response: DropFileHTTPResponse
        do {
            if request.path == "/api" || request.path.hasPrefix("/api/") {
                response = try routeAPI(request, lang: lang)
            } else {
                response = serveStatic(request, lang: lang)
            }
        } catch let error as DropFileError {
            var resolved = error
            if error.code == "FILE_TOO_LARGE" {
                let current = (error.params["limit"] as? String) ?? ""
                if current.isEmpty {
                    resolved = DropFileError(
                        status: error.status,
                        code: error.code,
                        key: "fileTooLarge",
                        params: ["limit": DropFileMessages.formatLimit(store.config.maxFileSize, lang: lang)],
                        extra: error.extra
                    )
                }
            }
            response = DropFileHTTP.error(resolved.status, code: resolved.code, message: resolved.message(lang), extra: resolved.extra)
        } catch {
            response = DropFileHTTP.error(500, code: "INTERNAL_ERROR", message: DropFileMessages.t(lang, "internalError"))
        }
        DropFileHTTP.applySecurityHeaders(&response)
        return response
    }

    private func routeAPI(_ request: DropFileHTTPRequest, lang: String) throws -> DropFileHTTPResponse {
        let parts = request.path.split(separator: "/").map { String($0) }
        let method = request.method

        if parts.count == 2 && parts[0] == "api" && parts[1] == "health" && method == "GET" {
            return DropFileHTTP.json(200, ["ok": true, "name": "dropFile", "version": config.version])
        }
        if parts.count == 2 && parts[0] == "api" && parts[1] == "info" && method == "GET" {
            return DropFileHTTP.json(200, infoPayload())
        }
        if parts.count == 2 && parts[0] == "api" && parts[1] == "rooms" && method == "POST" {
            return try createRoom(request, lang: lang)
        }
        guard parts.count >= 3, parts[0] == "api", parts[1] == "rooms" else {
            return DropFileHTTP.error(404, code: "NOT_FOUND", message: DropFileMessages.t(lang, "apiNotFound"))
        }
        let code = DropFileUtil.normalizeRoomCode(parts[2])

        // /api/rooms/:code/public
        if parts.count == 4 && parts[3] == "public" && method == "GET" {
            let room = try findRoomOr404(code, lang: lang)
            lock.lock(); defer { lock.unlock() }
            return DropFileHTTP.json(200, store.joinInfo(room))
        }
        // /api/rooms/:code/pair
        if parts.count == 4 && parts[3] == "pair" && method == "POST" {
            return try pairGuest(request, code: code, lang: lang)
        }
        // /api/rooms/:code/regenerate-code
        if parts.count == 4 && parts[3] == "regenerate-code" && method == "POST" {
            let auth = try participantAuth(request, code: code, lang: lang)
            guard auth.role == .host else {
                return DropFileHTTP.error(403, code: "FORBIDDEN", message: DropFileMessages.t(lang, "forbiddenHostOnly"))
            }
            lock.lock(); defer { lock.unlock() }
            let pairingCode = try store.regeneratePairingCode(auth.room)
            return DropFileHTTP.json(200, ["pairingCode": pairingCode])
        }
        // /api/rooms/:code/text
        if parts.count == 4 && parts[3] == "text" && method == "POST" {
            let auth = try participantAuth(request, code: code, lang: lang)
            try requirePaired(auth.room, lang: lang)
            let body = try DropFileHTTP.jsonBody(request)
            guard let raw = body["text"] as? String else {
                throw DropFileError(status: 400, code: "EMPTY_TEXT", key: "emptyText")
            }
            let text = raw.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if text.isEmpty {
                throw DropFileError(status: 400, code: "EMPTY_TEXT", key: "emptyText")
            }
            if text.utf16.count > store.config.maxTextLength {
                throw DropFileError(status: 413, code: "TEXT_TOO_LONG", key: "textTooLong", params: ["max": store.config.maxTextLength])
            }
            lock.lock(); defer { lock.unlock() }
            guard store.getRoom(code) === auth.room, auth.room.guest != nil else {
                throw DropFileError(status: 404, code: "ROOM_NOT_FOUND", key: "roomNotFound")
            }
            let actor = actorOf(auth.room, role: auth.role)
            let item = try store.addText(auth.room, text: text, by: auth.role, name: actor)
            emitItem(auth.room, item)
            return DropFileHTTP.json(201, ["item": store.itemFor(item, roomCode: auth.room.code, token: auth.token)])
        }
        // /api/rooms/:code/files
        if parts.count == 4 && parts[3] == "files" && method == "POST" {
            return try uploadFiles(request, code: code, lang: lang)
        }
        // /api/rooms/:code/files/:itemId/(download|preview)
        if parts.count == 6 && parts[3] == "files" && (parts[5] == "download" || parts[5] == "preview") && method == "GET" {
            return try fileRoute(request, code: code, itemId: parts[4], preview: parts[5] == "preview", lang: lang)
        }
        // /api/rooms/:code  (GET state, DELETE room)
        if parts.count == 3 {
            if method == "GET" {
                let auth = try participantAuth(request, code: code, lang: lang)
                lock.lock(); defer { lock.unlock() }
                return DropFileHTTP.json(200, store.buildState(auth.room, role: auth.role, token: auth.token))
            }
            if method == "DELETE" {
                let auth = try participantAuth(request, code: code, lang: lang)
                lock.lock(); defer { lock.unlock() }
                closeRoomLocked(auth.room, reason: "closed")
                return DropFileHTTP.json(200, ["ok": true])
            }
        }
        return DropFileHTTP.error(404, code: "NOT_FOUND", message: DropFileMessages.t(lang, "apiNotFound"))
    }

    // MARK: - API helpers

    private struct ParticipantAuth {
        let room: DropFileRoom
        let role: DropFileRole
        let token: String
    }

    private func findRoomOr404(_ code: String, lang: String) throws -> DropFileRoom {
        guard DropFileUtil.isValidRoomCode(code) else {
            throw DropFileError(status: 404, code: "ROOM_NOT_FOUND", key: "roomNotFound")
        }
        lock.lock(); defer { lock.unlock() }
        guard let room = store.getRoom(code) else {
            throw DropFileError(status: 404, code: "ROOM_NOT_FOUND", key: "roomNotFound")
        }
        return room
    }

    private func participantToken(_ request: DropFileHTTPRequest) -> String? {
        if let header = request.header("authorization") {
            let trimmed = header.trimmingCharacters(in: .whitespaces)
            if trimmed.lowercased().hasPrefix("bearer ") {
                let token = trimmed.dropFirst(7).trimmingCharacters(in: .whitespaces)
                if !token.isEmpty { return token }
            }
        }
        if let token = request.query["token"], !token.isEmpty { return token }
        return nil
    }

    private func participantAuth(_ request: DropFileHTTPRequest, code: String, lang: String) throws -> ParticipantAuth {
        let room = try findRoomOr404(code, lang: lang)
        let token = participantToken(request) ?? ""
        lock.lock(); defer { lock.unlock() }
        guard let role = store.resolveRole(room, token: token) else {
            throw DropFileError(status: 401, code: "UNAUTHORIZED", key: "unauthorized")
        }
        return ParticipantAuth(room: room, role: role, token: token)
    }

    private func requirePaired(_ room: DropFileRoom, lang: String) throws {
        lock.lock(); defer { lock.unlock() }
        if room.guest == nil {
            throw DropFileError(status: 409, code: "NOT_PAIRED", key: "notPaired")
        }
    }

    private func actorOf(_ room: DropFileRoom, role: DropFileRole) -> String {
        lock.lock(); defer { lock.unlock() }
        return room.participant(role)?.name ?? ""
    }

    private func infoPayload() -> [String: Any] {
        let addresses = config.addresses.map { $0.json }
        let recommended = config.addresses.first?.url ?? "http://localhost:\(config.port)"
        let storeConfig = store.config
        return [
            "name": "dropFile",
            "version": config.version,
            "port": config.port,
            "addresses": addresses,
            "recommendedBaseUrl": recommended,
            "publicUrlConfigured": false,
            "limits": [
                "maxFileSize": storeConfig.maxFileSize,
                "maxFilesPerSend": storeConfig.maxFilesPerSend,
                "maxRoomBytes": storeConfig.maxRoomBytes,
                "maxTextLength": storeConfig.maxTextLength
            ] as [String: Any],
            "roomTtlMinutes": Int((storeConfig.roomTtlMs / 60_000).rounded())
        ]
    }

    private func hostnameFromHostHeader(_ hostHeader: String) -> String {
        let raw = hostHeader.trimmingCharacters(in: .whitespaces)
        if raw.isEmpty { return "" }
        if raw.hasPrefix("[") {
            if let close = raw.firstIndex(of: "]") {
                return String(raw[raw.index(after: raw.startIndex)..<close])
            }
            return raw
        }
        if let colon = raw.firstIndex(of: ":") {
            return String(raw[..<colon])
        }
        return raw
    }

    private func isLoopbackHost(_ hostname: String) -> Bool {
        let host = hostname.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        return host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "0.0.0.0" || host.hasSuffix(".localhost")
    }

    private func isLocalOnlyUrl(_ value: String) -> Bool {
        guard let url = URL(string: value), let host = url.host else { return true }
        return isLoopbackHost(host)
    }

    /// Picks the origin other devices should open (mirrors network.pickBaseUrl).
    private func pickBaseUrl(_ request: DropFileHTTPRequest) -> String {
        let hostHeader = request.header("host") ?? ""
        let hostname = hostnameFromHostHeader(hostHeader)
        if !hostname.isEmpty && !isLoopbackHost(hostname) {
            return "http://\(hostHeader)"
        }
        if let first = config.addresses.first, !first.url.isEmpty {
            return first.url
        }
        return "http://localhost:\(config.port)"
    }

    private func createRoom(_ request: DropFileHTTPRequest, lang: String) throws -> DropFileHTTPResponse {
        let body = try DropFileHTTP.jsonBody(request)
        let rawName = (body["name"] as? String) ?? (body["hostName"] as? String)
        let rawType = (body["type"] as? String) ?? (body["hostType"] as? String)
        let hostName = DropFileUtil.sanitizeName(rawName, fallback: DropFileMessages.t(lang, "defaultHostName"), maxLength: store.config.maxNameLength)
        let hostType = DropFileUtil.sanitizeName(rawType, fallback: DropFileMessages.t(lang, "defaultDeviceName"), maxLength: 30)
        let baseUrl = pickBaseUrl(request)
        let localOnly = isLocalOnlyUrl(baseUrl)

        lock.lock(); defer { lock.unlock() }
        let created = try store.createRoom(hostName: hostName, hostType: hostType, hostIp: request.remoteIp, localOnly: localOnly)
        let room = created.room
        let joinUrl = "\(baseUrl)/r/\(room.code)"
        let qr = qrGenerator(joinUrl)
        room.joinUrl = joinUrl
        room.qrDataUrl = qr
        var state = store.buildState(room, role: .host, token: created.hostToken)
        state["hostToken"] = created.hostToken
        return DropFileHTTP.json(201, state)
    }

    private func pairGuest(_ request: DropFileHTTPRequest, code: String, lang: String) throws -> DropFileHTTPResponse {
        let room = try findRoomOr404(code, lang: lang)
        let body = try DropFileHTTP.jsonBody(request)
        let rawName = body["name"] as? String
        let rawType = body["type"] as? String
        let guestName = DropFileUtil.sanitizeName(rawName, fallback: DropFileMessages.t(lang, "defaultGuestName"), maxLength: store.config.maxNameLength)
        let guestType = DropFileUtil.sanitizeName(rawType, fallback: DropFileMessages.t(lang, "defaultDeviceName"), maxLength: 30)

        lock.lock(); defer { lock.unlock() }
        guard store.getRoom(code) === room else {
            throw DropFileError(status: 404, code: "ROOM_NOT_FOUND", key: "roomNotFound")
        }
        let guestToken = try store.pairGuest(room, code: body["code"] as? String, guestName: guestName, guestType: guestType)
        if let guest = room.guest {
            emitToRole(room, .host, "room:paired", [[
                "room": store.publicRoom(room),
                "peer": ["name": guest.name, "type": guest.type, "online": false] as [String: Any]
            ]])
        }
        var state = store.buildState(room, role: .guest, token: guestToken)
        state["guestToken"] = guestToken
        return DropFileHTTP.json(200, state)
    }

    private func uploadFiles(_ request: DropFileHTTPRequest, code: String, lang: String) throws -> DropFileHTTPResponse {
        let auth = try participantAuth(request, code: code, lang: lang)
        try requirePaired(auth.room, lang: lang)

        // Precheck (same as uploadPrecheck in src/app.js).
        lock.lock()
        let room = auth.room
        if room.items.count >= store.config.maxRoomItems {
            lock.unlock()
            throw DropFileError(status: 413, code: "ROOM_FULL", key: "roomFull")
        }
        let remaining = store.config.maxRoomBytes - room.totalBytes
        let contentLength = Double(request.header("content-length") ?? "") ?? 0
        if remaining <= 0 || (contentLength > 0 && Int64(contentLength) > remaining + 1024 * 1024) {
            lock.unlock()
            throw DropFileError(status: 413, code: "ROOM_BYTES_FULL", key: "roomBytesFull")
        }
        lock.unlock()

        let boundary = DropFileHTTP.multipartBoundary(request.header("content-type"))
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("dropfile-upload-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        var parsedFiles: [DropFileMultipartFile] = []
        if let boundary = boundary {
            let sourceFile: URL
            var createdTempBody = false
            if let bodyFile = request.bodyFile {
                sourceFile = bodyFile
            } else {
                try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true, attributes: nil)
                let tempBody = tempDir.appendingPathComponent("body")
                try request.body.write(to: tempBody)
                sourceFile = tempBody
                createdTempBody = true
            }
            do {
                parsedFiles = try DropFileMultipartParser.parse(
                    fileURL: sourceFile,
                    boundary: boundary,
                    maxFileSize: store.config.maxFileSize,
                    maxFiles: store.config.maxFilesPerSend,
                    tempDir: tempDir.appendingPathComponent("parts", isDirectory: true),
                    limitText: DropFileMessages.formatLimit(store.config.maxFileSize, lang: lang)
                )
            } catch let error as DropFileError {
                if createdTempBody { try? FileManager.default.removeItem(at: sourceFile) }
                throw error
            }
        }

        if parsedFiles.isEmpty {
            throw DropFileError(status: 400, code: "NO_FILE", key: "noFile")
        }

        lock.lock(); defer { lock.unlock() }
        guard store.getRoom(code) === room else {
            for file in parsedFiles { try? FileManager.default.removeItem(at: file.tempURL) }
            throw DropFileError(status: 404, code: "ROOM_NOT_FOUND", key: "roomNotFound")
        }
        let incomingBytes = parsedFiles.reduce(Int64(0)) { $0 + $1.size }
        let overCapacity = room.items.count + parsedFiles.count > store.config.maxRoomItems
        let overBytes = room.totalBytes + incomingBytes > store.config.maxRoomBytes
        if overCapacity || overBytes {
            for file in parsedFiles { try? FileManager.default.removeItem(at: file.tempURL) }
            throw DropFileError(status: 413, code: overBytes ? "ROOM_BYTES_FULL" : "ROOM_FULL", key: overBytes ? "roomBytesFull" : "roomFull")
        }

        let actor = room.participant(auth.role)?.name ?? ""
        var created: [DropFileRoomItem] = []
        for file in parsedFiles {
            let storedName = UUID().uuidString
            let destination = room.dir.appendingPathComponent(storedName)
            do {
                try? FileManager.default.createDirectory(at: room.dir, withIntermediateDirectories: true, attributes: nil)
                try FileManager.default.moveItem(at: file.tempURL, to: destination)
            } catch {
                for leftover in parsedFiles { try? FileManager.default.removeItem(at: leftover.tempURL) }
                try? FileManager.default.removeItem(at: destination)
                throw DropFileError(status: 400, code: "UPLOAD_ERROR", key: "uploadError")
            }
            let item = try store.addUploadedFile(
                room,
                originalName: file.originalName,
                storedName: storedName,
                size: file.size,
                by: auth.role,
                name: actor
            )
            created.append(item)
            emitItem(room, item)
        }
        return DropFileHTTP.json(201, [
            "items": created.map { store.itemFor($0, roomCode: room.code, token: auth.token) },
            "peerOnline": store.peerOnline(room, role: auth.role)
        ])
    }

    private func fileRoute(_ request: DropFileHTTPRequest, code: String, itemId: String, preview: Bool, lang: String) throws -> DropFileHTTPResponse {
        let auth = try participantAuth(request, code: code, lang: lang)
        lock.lock(); defer { lock.unlock() }
        guard let item = store.findItem(auth.room, id: itemId), item.kind == "file", let fileURL = store.fileURL(auth.room, item: item) else {
            throw DropFileError(status: 404, code: "FILE_NOT_FOUND", key: "fileNotFound")
        }
        let attrs = try? FileManager.default.attributesOfItem(atPath: fileURL.path)
        let fileSize = (attrs?[.size] as? NSNumber)?.int64Value ?? item.size
        guard FileManager.default.fileExists(atPath: fileURL.path) else {
            throw DropFileError(status: 404, code: "FILE_NOT_FOUND", key: "fileNotFound")
        }
        var headers: [String: String] = [
            "Content-Type": item.mime ?? "application/octet-stream",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff"
        ]
        if preview {
            guard let kind = item.previewKind, !kind.isEmpty else {
                throw DropFileError(status: 415, code: "NOT_PREVIEWABLE", key: "notPreviewable")
            }
        } else {
            headers["Content-Disposition"] = DropFileUtil.contentDispositionAttachment(item.name ?? "file")
        }
        return DropFileHTTPResponse(status: 200, headers: headers, fileURL: fileURL, fileOffset: 0, fileLength: fileSize)
    }

    // MARK: - Static web app

    private func serveStatic(_ request: DropFileHTTPRequest, lang: String) -> DropFileHTTPResponse {
        let method = request.method
        guard method == "GET" || method == "HEAD" else {
            return DropFileHTTP.error(404, code: "NOT_FOUND", message: DropFileMessages.t(lang, "apiNotFound"))
        }
        let webRoot = config.webRoot.standardizedFileURL
        let requestPath = request.path
        var relative = requestPath == "/" ? "index.html" : String(requestPath.drop(while: { $0 == "/" }))
        if relative.isEmpty { relative = "index.html" }

        func serveFile(_ url: URL, cacheControl: String) -> DropFileHTTPResponse? {
            guard let data = try? Data(contentsOf: url) else { return nil }
            let type = DropFileUtil.mimeTypeForWebAsset(url.path)
            return DropFileHTTPResponse(
                status: 200,
                headers: ["Content-Type": type, "Cache-Control": cacheControl],
                body: method == "HEAD" ? Data() : data
            )
        }

        let indexURL = webRoot.appendingPathComponent("index.html")
        if !relative.contains("..") && !relative.contains("\0") {
            let candidate = webRoot.appendingPathComponent(relative).standardizedFileURL
            let rootPrefix = webRoot.path.hasSuffix("/") ? webRoot.path : webRoot.path + "/"
            if candidate.path.hasPrefix(rootPrefix) {
                var isDir: ObjCBool = false
                if FileManager.default.fileExists(atPath: candidate.path, isDirectory: &isDir), !isDir.boolValue {
                    let base = candidate.lastPathComponent
                    let cache = (base == "sw.js" || base.hasSuffix(".html")) ? "no-cache" : "public, max-age=300, must-revalidate"
                    if let response = serveFile(candidate, cacheControl: cache) { return response }
                }
            }
        }

        // SPA fallback: every other page (/, /send, /receive, /r/:code, unknown paths) gets index.html.
        if let index = serveFile(indexURL, cacheControl: "no-cache") {
            return index
        }
        return DropFileHTTP.text(500, "DropFile web assets are missing from the app bundle.", extraHeaders: ["Cache-Control": "no-store"])
    }

    // MARK: - Sockets (Socket.IO over websocket)

    public func webSocketConnected(send: @escaping (String) -> Void, close: @escaping () -> Void) -> DropFileSocketSession {
        lock.lock(); defer { lock.unlock() }
        sessionCounter += 1
        let sid = DropFileUtil.randomToken(bytes: 12)
        let engineSid = DropFileUtil.randomToken(bytes: 12)
        let session = DropFileSocketSession(sid: sid, engineSid: engineSid, now: azuNowMs(), send: send, close: close)
        sessions[sid] = session
        send(DropFileSocketIO.openPacket(engineSid: engineSid))
        return session
    }

    public func socketReceived(_ sid: String, text: String) {
        lock.lock(); defer { lock.unlock() }
        guard let session = sessions[sid], !session.closed else { return }
        let now = azuNowMs()
        session.lastPongAt = now
        switch DropFileSocketIO.parse(text) {
        case .pong:
            break
        case .ping:
            session.send(DropFileSocketIO.pongPacket)
        case .disconnect:
            removeSocketLocked(sid, closeTransport: true)
            session.close()
        case .connect(let auth):
            guard !session.authenticated else { break }
            let code = DropFileUtil.normalizeRoomCode(auth["roomCode"] as? String)
            let token = (auth["token"] as? String) ?? ""
            guard let room = store.getRoom(code) else {
                session.closed = true
                sessions.removeValue(forKey: sid)
                session.send(DropFileSocketIO.connectError("ROOM_NOT_FOUND"))
                session.close()
                break
            }
            guard let role = store.resolveRole(room, token: token) else {
                session.closed = true
                sessions.removeValue(forKey: sid)
                session.send(DropFileSocketIO.connectError("UNAUTHORIZED"))
                session.close()
                break
            }
            session.roomCode = code
            session.role = role
            session.token = token
            store.touch(room)
            room.addSocket(sid, role: role)
            session.send(DropFileSocketIO.connectAck(socketSid: sid))
            session.emit("room:snapshot", [store.buildState(room, role: role, token: token)])
            emitToPeer(room, role, "peer:presence", [["role": role.rawValue, "online": true]])
        case .event(let name, _):
            guard session.authenticated, let code = session.roomCode else { break }
            if name == "room:touch", let room = store.getRoom(code) {
                store.touch(room)
            }
        case .unknown:
            break
        }
    }

    public func socketClosed(_ sid: String) {
        lock.lock(); defer { lock.unlock() }
        guard let session = sessions[sid] else { return }
        session.closed = true
        removeSocketLocked(sid, closeTransport: false)
    }

    private func removeSocketLocked(_ sid: String, closeTransport: Bool) {
        guard let session = sessions.removeValue(forKey: sid) else { return }
        session.closed = true
        guard let code = session.roomCode, let role = session.role, let room = store.getRoom(code) else { return }
        room.removeSocket(sid, role: role)
        if room.sockets(role).isEmpty {
            emitToPeer(room, role, "peer:presence", [["role": role.rawValue, "online": false]])
        }
        store.touch(room)
        _ = closeTransport
    }

    /// Sends Engine.IO pings and drops sockets that stopped answering.
    public func tickSockets(now: Double = azuNowMs()) {
        lock.lock(); defer { lock.unlock() }
        for sid in Array(sessions.keys) {
            guard let session = sessions[sid], !session.closed else { continue }
            if now - session.lastPongAt > DropFileSocketIO.pingIntervalMs + DropFileSocketIO.pingTimeoutMs {
                session.closed = true
                removeSocketLocked(sid, closeTransport: false)
                session.close()
                continue
            }
            if now - session.lastPingAt >= DropFileSocketIO.pingIntervalMs {
                session.lastPingAt = now
                session.send(DropFileSocketIO.pingPacket)
            }
        }
    }

    private func emitItem(_ room: DropFileRoom, _ item: DropFileRoomItem) {
        for role in [DropFileRole.host, .guest] {
            for sid in room.sockets(role) {
                guard let session = sessions[sid], !session.closed, let token = session.token, let code = session.roomCode else { continue }
                session.emit("item:new", [store.itemFor(item, roomCode: code, token: token)])
            }
        }
    }

    private func emitToRole(_ room: DropFileRoom, _ role: DropFileRole, _ event: String, _ args: [Any]) {
        for sid in room.sockets(role) {
            sessions[sid]?.emit(event, args)
        }
    }

    private func emitToPeer(_ room: DropFileRoom, _ role: DropFileRole, _ event: String, _ args: [Any]) {
        guard room.guest != nil else { return }
        emitToRole(room, role.peer, event, args)
    }

    // MARK: - Closing rooms & janitor

    private func closeRoomLocked(_ room: DropFileRoom, reason: String) {
        guard store.getRoom(room.code) === room else { return }
        _ = store.takeRoom(room.code)
        let ids = room.allSocketIds
        for sid in ids {
            guard let session = sessions.removeValue(forKey: sid) else { continue }
            // Emit before marking the session closed, otherwise emit() is a no-op.
            session.emit("room:closed", [["reason": reason]])
            session.closed = true
            session.close()
        }
        room.hostSockets.removeAll()
        room.guestSockets.removeAll()
        store.removeRoomFiles(room)
    }

    public func runJanitor(now: Double = azuNowMs()) {
        lock.lock(); defer { lock.unlock() }
        for room in Array(store.rooms.values) where store.isExpired(room, now: now) {
            closeRoomLocked(room, reason: "expired")
        }
    }

    public func shutdown() {
        lock.lock(); defer { lock.unlock() }
        for room in Array(store.rooms.values) {
            closeRoomLocked(room, reason: "closed")
        }
        for (_, session) in sessions {
            session.closed = true
            session.close()
        }
        sessions.removeAll()
    }
}
