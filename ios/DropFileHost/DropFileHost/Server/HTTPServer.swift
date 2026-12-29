// dropFile Host — HTTP/1.1 + WebSocket server built on Network.framework.
// Serves the embedded DropFile web app, its REST API and the Socket.IO
// (websocket-only) realtime channel to browsers on the local network.

import Foundation
import Network

final class DropFileHTTPServer {
    private let engine: DropFileEngine
    private let queue = DispatchQueue(label: "app.dropfile.server")
    private var listener: NWListener?
    private var connections: [ObjectIdentifier: HTTPConnection] = [:]
    private var timers: [DispatchSourceTimer] = []
    private(set) var port: UInt16 = 0
    private var portCandidates: [UInt16] = []
    private var started = false
    var onReady: ((UInt16) -> Void)?
    var onError: ((String) -> Void)?

    init(engine: DropFileEngine) {
        self.engine = engine
    }

    func start(preferredPort: UInt16 = 3000) {
        queue.async { [weak self] in
            guard let self = self, !self.started else { return }
            self.started = true
            var candidates: [UInt16] = []
            for offset in 0..<12 {
                let value = preferredPort + UInt16(offset)
                if value > 0 && value < 65535 { candidates.append(value) }
            }
            candidates.append(0) // ephemeral fallback
            self.portCandidates = candidates
            self.tryStartNextPort()
        }
    }

    private func tryStartNextPort() {
        guard !portCandidates.isEmpty else {
            onError?("No free port available.")
            return
        }
        let candidate = portCandidates.removeFirst()
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        let listener: NWListener
        do {
            if candidate == 0 {
                listener = try NWListener(using: params)
            } else {
                guard let nwPort = NWEndpoint.Port(rawValue: candidate) else {
                    tryStartNextPort()
                    return
                }
                listener = try NWListener(using: params, on: nwPort)
            }
        } catch {
            tryStartNextPort()
            return
        }
        listener.service = NWListener.Service(name: "dropFile", type: "_dropfile._tcp")
        self.listener = listener
        var advanced = false
        listener.stateUpdateHandler = { [weak self, weak listener] state in
            guard let self = self else { return }
            switch state {
            case .ready:
                if let actual = listener?.port?.rawValue {
                    self.port = actual
                    self.started = true
                    self.startTimers()
                    self.onReady?(actual)
                }
            case .failed(let error):
                if advanced { return }
                advanced = true
                listener?.cancel()
                self.listener = nil
                if self.port == 0 {
                    self.tryStartNextPort()
                } else {
                    self.onError?(error.localizedDescription)
                }
            case .cancelled:
                break
            default:
                break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            self?.accept(connection)
        }
        listener.start(queue: queue)
    }

    private func accept(_ connection: NWConnection) {
        let handler = HTTPConnection(connection: connection, engine: engine, serverQueue: queue)
        let key = ObjectIdentifier(handler)
        connections[key] = handler
        handler.onClose = { [weak self] in
            self?.queue.async {
                self?.connections.removeValue(forKey: key)
            }
        }
        handler.start()
    }

    func stop() {
        queue.async { [weak self] in
            guard let self = self else { return }
            for timer in self.timers {
                timer.cancel()
            }
            self.timers.removeAll()
            self.listener?.cancel()
            self.listener = nil
            for (_, connection) in self.connections {
                connection.forceClose()
            }
            self.connections.removeAll()
            self.engine.shutdown()
            self.port = 0
            self.started = false
        }
    }

    private func startTimers() {
        let janitor = DispatchSource.makeTimerSource(queue: queue)
        janitor.schedule(deadline: .now() + 5, repeating: 5)
        janitor.setEventHandler { [weak self] in
            self?.engine.runJanitor()
        }
        janitor.resume()
        timers.append(janitor)

        let ping = DispatchSource.makeTimerSource(queue: queue)
        ping.schedule(deadline: .now() + 5, repeating: 5)
        ping.setEventHandler { [weak self] in
            self?.engine.tickSockets()
        }
        ping.resume()
        timers.append(ping)
    }

    deinit {
        for timer in timers { timer.cancel() }
    }
}

// MARK: - Per-connection HTTP / WebSocket handling

private final class HTTPConnection {
    private struct RequestHead {
        let method: String
        let target: String
        let version: String
        let headers: [String: String]
        let keepAlive: Bool
        let contentLength: Int
        let chunked: Bool
        let isMultipart: Bool
        let isWebSocket: Bool
    }

    private enum BodySink {
        case memory
        case file(URL, FileHandle)

        /// Returns the bytes that still need to be kept in memory.
        func append(_ data: Data) throws -> Data {
            switch self {
            case .memory:
                return data
            case .file(_, let handle):
                try handle.write(contentsOf: data)
                return Data()
            }
        }

        func finish() -> URL? {
            switch self {
            case .memory:
                return nil
            case .file(let url, let handle):
                try? handle.close()
                return url
            }
        }
    }

    private enum SendItem {
        case data(Data)
        case file(FileHandle, Int64)
        case close
    }

    private let connection: NWConnection
    private let engine: DropFileEngine
    private let queue: DispatchQueue
    private var buffer = Data()
    private var closed = false

    private var head: RequestHead?
    private var bodyMemory = Data()
    private var bodySink: BodySink?
    private var bodyURL: URL?
    private var receivedBody: Int = 0
    private var chunks = ChunkedBodyDecoder()

    private var webSocketMode = false
    private var wsDecoder = DropFileWSDecoder()
    private var wsSession: DropFileSocketSession?
    private var fragmentBuffer = Data()
    private var fragmentOpcode: UInt8?

    private var pendingSends: [SendItem] = []
    private var isSending = false
    private var closeAfterSend = false
    var onClose: (() -> Void)?

    init(connection: NWConnection, engine: DropFileEngine, serverQueue: DispatchQueue) {
        self.connection = connection
        self.engine = engine
        self.queue = DispatchQueue(label: "app.dropfile.connection")
    }

    func start() {
        connection.stateUpdateHandler = { [weak self] state in
            switch state {
            case .failed, .cancelled:
                self?.queue.async { self?.cleanup() }
            default:
                break
            }
        }
        connection.start(queue: queue)
        receiveLoop()
    }

    func forceClose() {
        queue.async { [weak self] in
            self?.cleanup(cancel: true)
        }
    }

    private func cleanup(cancel: Bool = true) {
        if closed { return }
        closed = true
        if let session = wsSession {
            wsSession = nil
            engine.socketClosed(session.sid)
        }
        if let url = bodyURL {
            bodyURL = nil
            try? FileManager.default.removeItem(at: url)
        }
        connection.stateUpdateHandler = nil
        if cancel { connection.cancel() }
        onClose?()
    }

    // MARK: Receiving

    private func receiveLoop() {
        if closed { return }
        connection.receive(minimumIncompleteLength: 1, maximumLength: 128 * 1024) { [weak self] data, _, isComplete, error in
            guard let self = self else { return }
            self.queue.async {
                if let error = error {
                    _ = error
                    self.cleanup()
                    return
                }
                if let data = data, !data.isEmpty {
                    self.buffer.append(data)
                    self.process()
                }
                if isComplete {
                    self.cleanup(cancel: false)
                } else if !self.closed {
                    self.receiveLoop()
                }
            }
        }
    }

    private func process() {
        if closed { return }
        if webSocketMode {
            processWebSocket()
        } else {
            processHTTP()
        }
    }

    // MARK: HTTP parsing

    private func processHTTP() {
        var progressed = true
        while progressed && !closed && !webSocketMode && !closeAfterSend {
            progressed = false
            if head == nil {
                guard let separator = buffer.range(of: Data("\r\n\r\n".utf8)) else {
                    if buffer.count > 64 * 1024 { respondBadRequest(); return }
                    return
                }
                let headData = Data(buffer[buffer.startIndex..<separator.lowerBound])
                buffer = Data(buffer[separator.upperBound...])
                guard let parsed = parseHead(headData) else {
                    respondBadRequest()
                    return
                }
                head = parsed
                if parsed.contentLength > 0 || parsed.chunked {
                    let limit = bodyLimit(for: parsed)
                    if limit > 0 && !parsed.chunked && parsed.contentLength > limit {
                        let lang = DropFileMessages.resolveLang(query: DropFileHTTP.parseTarget(parsed.target).query, headers: parsed.headers)
                        let isMultipart = parsed.isMultipart
                        let code = isMultipart ? "FILE_TOO_LARGE" : "BODY_TOO_LARGE"
                        let key = isMultipart ? "fileTooLarge" : "bodyTooLarge"
                        let params: [String: Any] = isMultipart
                            ? ["limit": DropFileMessages.formatLimit(engine.store.config.maxFileSize, lang: lang)]
                            : [:]
                        var response = DropFileHTTP.error(413, code: code, message: DropFileMessages.t(lang, key, params))
                        DropFileHTTP.applySecurityHeaders(&response)
                        head = nil
                        sendResponse(response, keepAlive: false)
                        return
                    }
                    if parsed.isMultipart {
                        let url = FileManager.default.temporaryDirectory.appendingPathComponent("dropfile-body-\(UUID().uuidString)")
                        _ = FileManager.default.createFile(atPath: url.path, contents: nil)
                        if let writer = try? FileHandle(forWritingTo: url) {
                            bodySink = .file(url, writer)
                            bodyURL = url
                        } else {
                            bodySink = .memory
                        }
                    } else {
                        bodySink = .memory
                    }
                }
                if parsed.contentLength == 0 && !parsed.chunked {
                    finishRequestHead()
                    progressed = true
                } else {
                    progressed = true
                }
                continue
            }

            guard let currentHead = head else { return }
            if currentHead.chunked {
                let result = chunks.consume(buffer)
                buffer = result.remaining
                if !result.output.isEmpty {
                    appendBody(result.output, multipart: currentHead.isMultipart, limit: bodyLimit(for: currentHead))
                    if closed { return }
                }
                if chunks.done {
                    finishRequestHead()
                    progressed = true
                } else {
                    return
                }
            } else {
                let needed = currentHead.contentLength - receivedBody
                if needed <= 0 {
                    finishRequestHead()
                    progressed = true
                    continue
                }
                let take = min(needed, buffer.count)
                if take > 0 {
                    let piece = Data(buffer[buffer.startIndex..<(buffer.startIndex + take)])
                    buffer = Data(buffer.dropFirst(take))
                    receivedBody += take
                    appendBody(piece, multipart: currentHead.isMultipart, limit: bodyLimit(for: currentHead))
                    if closed { return }
                }
                if receivedBody >= currentHead.contentLength {
                    finishRequestHead()
                    progressed = true
                } else {
                    return
                }
            }
        }
    }

    private func appendBody(_ piece: Data, multipart: Bool, limit: Int) {
        if multipart, let sink = bodySink {
            do {
                let extra = try sink.append(piece)
                if !extra.isEmpty { bodyMemory.append(extra) }
            } catch {
                var response = DropFileHTTP.text(500, "Upload failed")
                DropFileHTTP.applySecurityHeaders(&response)
                head = nil
                sendResponse(response, keepAlive: false)
            }
        } else {
            bodyMemory.append(piece)
            if bodyMemory.count > limit {
                let lang = DropFileMessages.resolveLang(query: [:], headers: head?.headers ?? [:])
                var response = DropFileHTTP.error(413, code: "BODY_TOO_LARGE", message: DropFileMessages.t(lang, "bodyTooLarge"))
                DropFileHTTP.applySecurityHeaders(&response)
                head = nil
                sendResponse(response, keepAlive: false)
            }
        }
    }

    private func bodyLimit(for head: RequestHead) -> Int {
        if head.isMultipart {
            let config = engine.store.config
            let total = config.maxFileSize * Int64(max(1, config.maxFilesPerSend)) + 16 * 1024 * 1024
            return total > Int64(Int.max) ? Int.max : Int(total)
        }
        // JSON API bodies are small; Socket.IO polling is not used.
        return 512 * 1024
    }

    private func parseHead(_ data: Data) -> RequestHead? {
        guard let text = String(data: data, encoding: .utf8) else { return nil }
        let lines = text.components(separatedBy: "\r\n")
        guard let requestLine = lines.first else { return nil }
        let parts = requestLine.split(separator: " ")
        guard parts.count >= 3 else { return nil }
        let method = String(parts[0]).uppercased()
        let target = String(parts[1])
        let version = String(parts[2])
        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let name = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
            let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            if name.isEmpty { continue }
            if let existing = headers[name] {
                headers[name] = existing + ", " + value
            } else {
                headers[name] = value
            }
        }
        let connectionHeader = (headers["connection"] ?? "").lowercased()
        var keepAlive = version == "HTTP/1.1"
        if connectionHeader.contains("close") { keepAlive = false }
        if connectionHeader.contains("keep-alive") { keepAlive = true }
        let isWebSocket = (headers["upgrade"] ?? "").lowercased() == "websocket"
        let contentType = (headers["content-type"] ?? "").lowercased()
        let isMultipart = contentType.hasPrefix("multipart/form-data")
        let chunked = (headers["transfer-encoding"] ?? "").lowercased().contains("chunked")
        let contentLength = Int(headers["content-length"] ?? "") ?? 0
        if let expect = headers["expect"], expect.lowercased().contains("100-continue") {
            enqueueSend(.data(Data("HTTP/1.1 100 Continue\r\n\r\n".utf8)))
        }
        return RequestHead(
            method: method,
            target: target,
            version: version,
            headers: headers,
            keepAlive: keepAlive,
            contentLength: max(0, contentLength),
            chunked: chunked,
            isMultipart: isMultipart,
            isWebSocket: isWebSocket
        )
    }

    private func finishRequestHead() {
        guard let currentHead = head else { return }
        let sink = bodySink
        bodySink = nil
        let currentBodyURL = sink?.finish()
        bodyURL = nil
        let bodyData = bodyMemory
        head = nil
        bodyMemory = Data()
        receivedBody = 0
        chunks = ChunkedBodyDecoder()

        if currentHead.isWebSocket {
            let parsed = DropFileHTTP.parseTarget(currentHead.target)
            if parsed.path == "/socket.io" || parsed.path == "/socket.io/" {
                startWebSocket(currentHead)
                return
            }
        }

        let remoteIp = remoteAddress()
        let request = DropFileHTTPRequest(
            method: currentHead.method,
            target: currentHead.target,
            headers: currentHead.headers,
            body: bodyData,
            bodyFile: currentBodyURL,
            remoteIp: remoteIp
        )
        let response = engine.handle(request)
        if let url = currentBodyURL {
            try? FileManager.default.removeItem(at: url)
        }
        sendResponse(response, keepAlive: currentHead.keepAlive)
    }

    private func respondBadRequest() {
        var response = DropFileHTTP.text(400, "Bad Request")
        DropFileHTTP.applySecurityHeaders(&response)
        head = nil
        sendResponse(response, keepAlive: false)
    }

    private func remoteAddress() -> String {
        if case let .hostPort(host, _) = connection.endpoint {
            switch host {
            case .ipv4(let address):
                return "\(address)".components(separatedBy: "%").first ?? "\(address)"
            case .ipv6(let address):
                return "\(address)".components(separatedBy: "%").first ?? "\(address)"
            case .name(let name, _):
                return name
            @unknown default:
                return "unknown"
            }
        }
        return "unknown"
    }

    // MARK: HTTP responses

    private func sendResponse(_ response: DropFileHTTPResponse, keepAlive: Bool) {
        var headers = response.headers
        let statusLine = "HTTP/1.1 \(response.status) \(DropFileHTTP.statusText(response.status))\r\n"
        var length: Int64 = 0
        if response.fileURL != nil {
            length = response.contentLength
        } else {
            length = Int64(response.body?.count ?? 0)
        }
        headers["Content-Length"] = String(length)
        headers["Connection"] = (keepAlive && !response.closeConnection) ? "keep-alive" : "close"
        if headers["Cache-Control"] == nil, response.fileURL == nil {
            headers["Cache-Control"] = "no-store"
        }
        var headerText = statusLine
        for (key, value) in headers {
            headerText += "\(key): \(value)\r\n"
        }
        headerText += "\r\n"
        let headerData = Data(headerText.utf8)
        let shouldKeepAlive = keepAlive && !response.closeConnection

        if let fileURL = response.fileURL {
            enqueueSend(.data(headerData))
            if let handle = try? FileHandle(forReadingFrom: fileURL) {
                if response.fileOffset > 0 {
                    try? handle.seek(toOffset: UInt64(response.fileOffset))
                }
                enqueueSend(.file(handle, length))
            }
        } else {
            var payload = headerData
            if let body = response.body { payload.append(body) }
            enqueueSend(.data(payload))
        }

        if !shouldKeepAlive {
            closeAfterSend = true
            enqueueSend(.close)
        }
    }

    // MARK: Sending

    private func enqueueSend(_ item: SendItem) {
        pendingSends.append(item)
        drainSends()
    }

    private func drainSends() {
        if closed || isSending { return }
        guard !pendingSends.isEmpty else { return }
        isSending = true
        let item = pendingSends[0]
        switch item {
        case .close:
            pendingSends.removeAll()
            isSending = false
            cleanup(cancel: true)
        case .data(let data):
            connection.send(content: data, completion: .contentProcessed { [weak self] error in
                guard let self = self else { return }
                self.queue.async {
                    self.isSending = false
                    if error != nil {
                        self.cleanup()
                        return
                    }
                    if !self.pendingSends.isEmpty { self.pendingSends.removeFirst() }
                    self.drainSends()
                }
            })
        case .file(let handle, let remaining):
            if remaining <= 0 {
                try? handle.close()
                pendingSends.removeFirst()
                isSending = false
                drainSends()
                return
            }
            let toRead = Int(min(Int64(256 * 1024), remaining))
            let chunk: Data
            do {
                chunk = try handle.read(upToCount: toRead) ?? Data()
            } catch {
                chunk = Data()
            }
            if chunk.isEmpty {
                try? handle.close()
                pendingSends.removeFirst()
                isSending = false
                drainSends()
                return
            }
            connection.send(content: chunk, completion: .contentProcessed { [weak self] error in
                guard let self = self else { return }
                self.queue.async {
                    self.isSending = false
                    if error != nil {
                        self.cleanup()
                        return
                    }
                    let left = remaining - Int64(chunk.count)
                    if left <= 0 {
                        try? handle.close()
                        if !self.pendingSends.isEmpty { self.pendingSends.removeFirst() }
                    } else {
                        self.pendingSends[0] = .file(handle, left)
                    }
                    self.drainSends()
                }
            })
        }
    }

    // MARK: WebSocket

    private func startWebSocket(_ head: RequestHead) {
        guard let key = head.headers["sec-websocket-key"], !key.isEmpty else {
            var response = DropFileHTTP.text(400, "Bad Request")
            DropFileHTTP.applySecurityHeaders(&response)
            sendResponse(response, keepAlive: false)
            return
        }
        let accept = DropFileWS.acceptKey(key)
        let handshake = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: \(accept)\r\n\r\n"
        webSocketMode = true
        enqueueSend(.data(Data(handshake.utf8)))
        let session = engine.webSocketConnected(
            send: { [weak self] text in
                self?.sendWebSocketText(text)
            },
            close: { [weak self] in
                self?.closeWebSocket()
            }
        )
        wsSession = session
        // Any bytes already buffered after the handshake belong to WebSocket frames.
        processWebSocket()
    }

    private func sendWebSocketText(_ text: String) {
        queue.async { [weak self] in
            self?.enqueueSend(.data(DropFileWS.textFrame(text)))
        }
    }

    private func closeWebSocket() {
        queue.async { [weak self] in
            guard let self = self, !self.closed else { return }
            self.enqueueSend(.data(DropFileWS.closeFrame()))
            self.closeAfterSend = true
            self.enqueueSend(.close)
        }
    }

    private func processWebSocket() {
        while true {
            guard let frame = wsDecoder.nextFrame() else { return }
            switch frame.opcode {
            case DropFileWS.opcodeText, DropFileWS.opcodeBinary:
                if frame.fin {
                    handleWebSocketMessage(opcode: frame.opcode, payload: frame.payload)
                } else {
                    fragmentOpcode = frame.opcode
                    fragmentBuffer = frame.payload
                }
            case DropFileWS.opcodeContinuation:
                guard let opcode = fragmentOpcode else { continue }
                fragmentBuffer.append(frame.payload)
                if frame.fin {
                    let payload = fragmentBuffer
                    fragmentBuffer = Data()
                    fragmentOpcode = nil
                    handleWebSocketMessage(opcode: opcode, payload: payload)
                }
            case DropFileWS.opcodePing:
                enqueueSend(.data(DropFileWS.encodeFrame(opcode: DropFileWS.opcodePong, payload: frame.payload)))
            case DropFileWS.opcodePong:
                break
            case DropFileWS.opcodeClose:
                if let session = wsSession {
                    wsSession = nil
                    engine.socketClosed(session.sid)
                }
                enqueueSend(.data(DropFileWS.closeFrame()))
                closeAfterSend = true
                enqueueSend(.close)
                return
            default:
                break
            }
        }
    }

    private func handleWebSocketMessage(opcode: UInt8, payload: Data) {
        guard opcode == DropFileWS.opcodeText else { return }
        guard let text = String(data: payload, encoding: .utf8) else { return }
        guard let session = wsSession, !closed else { return }
        engine.socketReceived(session.sid, text: text)
    }
}

// MARK: - Incremental chunked transfer decoder

private struct ChunkedBodyDecoder {
    private var state = 0 // 0 = size line, 1 = data, 2 = CRLF after data, 3 = trailers
    private var remaining = 0
    private var lineBuffer = Data()
    private(set) var done = false

    mutating func consume(_ input: Data) -> (output: Data, remaining: Data) {
        var data = input
        var output = Data()
        while !done && !data.isEmpty {
            switch state {
            case 0:
                while let range = data.range(of: Data("\r\n".utf8)) {
                    let lineData = Data(data[data.startIndex..<range.lowerBound])
                    data = Data(data[range.upperBound...])
                    guard let line = String(data: lineData, encoding: .utf8) else { done = true; break }
                    let sizePart = line.split(separator: ";").first.map { String($0) } ?? ""
                    let size = Int(sizePart.trimmingCharacters(in: .whitespaces), radix: 16) ?? -1
                    if size < 0 { done = true; break }
                    if size == 0 {
                        state = 3
                    } else {
                        remaining = size
                        state = 1
                    }
                    break
                }
                if state == 0 { return (output, data) }
            case 1:
                let take = min(remaining, data.count)
                if take > 0 {
                    output.append(Data(data[data.startIndex..<(data.startIndex + take)]))
                    data = Data(data.dropFirst(take))
                    remaining -= take
                }
                if remaining == 0 { state = 2 }
                if state == 1 { return (output, data) }
            case 2:
                if data.count < 2 { return (output, data) }
                data = Data(data.dropFirst(2))
                state = 0
            case 3:
                // Consume optional trailer lines up to the terminating empty line.
                var combined = lineBuffer
                combined.append(data)
                data = Data()
                while let range = combined.range(of: Data("\r\n".utf8)) {
                    let lineData = Data(combined[combined.startIndex..<range.lowerBound])
                    combined = Data(combined[range.upperBound...])
                    if lineData.isEmpty {
                        done = true
                        break
                    }
                }
                lineBuffer = done ? Data() : combined
                return (output, data)
            default:
                done = true
            }
        }
        return (output, data)
    }
}
