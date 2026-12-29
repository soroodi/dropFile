// dropFile Host — room store (port of src/store.js).

import Foundation

public final class DropFileRoomStore {
    public let config: DropFileStoreConfig
    public private(set) var rooms: [String: DropFileRoom] = [:]

    public init(config: DropFileStoreConfig) {
        self.config = config
        try? FileManager.default.createDirectory(at: config.uploadsDir, withIntermediateDirectories: true, attributes: nil)
    }

    public func countRoomsForIp(_ ip: String) -> Int {
        rooms.values.filter { $0.host.ip == ip }.count
    }

    public func createRoom(
        hostName: String,
        hostType: String,
        hostIp: String,
        joinUrl: String = "",
        qrDataUrl: String = "",
        localOnly: Bool = false
    ) throws -> (room: DropFileRoom, hostToken: String) {
        if rooms.count >= config.maxRooms {
            throw DropFileError(status: 503, code: "SERVER_BUSY", key: "serverBusy")
        }
        if countRoomsForIp(hostIp) >= config.maxActiveRoomsPerIp {
            throw DropFileError(status: 429, code: "TOO_MANY_ROOMS", key: "tooManyRooms")
        }

        var code = DropFileUtil.randomRoomCode()
        while rooms[code] != nil { code = DropFileUtil.randomRoomCode() }

        let now = azuNowMs()
        let hostToken = DropFileUtil.randomToken()
        let dir = config.uploadsDir.appendingPathComponent(code, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: nil)
        } catch {
            throw DropFileError(status: 500, code: "INTERNAL_ERROR", key: "internalError")
        }

        let host = DropFileParticipant(
            name: hostName,
            type: hostType,
            ip: hostIp,
            tokenHash: DropFileHashing.sha256(Data(hostToken.utf8)),
            joinedAt: now
        )
        let pairing = DropFilePairing(code: DropFileUtil.randomPairingCode(), windowStart: now)
        let room = DropFileRoom(
            code: code,
            createdAt: now,
            lastActivity: now,
            dir: dir,
            joinUrl: joinUrl,
            qrDataUrl: qrDataUrl,
            localOnly: localOnly,
            host: host,
            pairing: pairing
        )
        rooms[code] = room
        return (room, hostToken)
    }

    public func getRoom(_ code: String) -> DropFileRoom? {
        rooms[code]
    }

    public func touch(_ room: DropFileRoom) {
        room.lastActivity = azuNowMs()
    }

    public func isExpired(_ room: DropFileRoom, now: Double = azuNowMs()) -> Bool {
        let disconnected = room.hostSockets.isEmpty && room.guestSockets.isEmpty
        return disconnected && (now - room.lastActivity > config.roomTtlMs)
    }

    public func takeRoom(_ code: String) -> DropFileRoom? {
        rooms.removeValue(forKey: code)
    }

    public func removeRoomFiles(_ room: DropFileRoom) {
        try? FileManager.default.removeItem(at: room.dir)
    }

    public func verifyHost(_ room: DropFileRoom, token: String?) -> Bool {
        DropFileUtil.tokenMatches(token: token, expectedHash: room.host.tokenHash)
    }

    public func verifyGuest(_ room: DropFileRoom, token: String?) -> Bool {
        guard let guest = room.guest else { return false }
        return DropFileUtil.tokenMatches(token: token, expectedHash: guest.tokenHash)
    }

    /// Maps any valid participant token to its role (the token alone decides).
    public func resolveRole(_ room: DropFileRoom, token: String?) -> DropFileRole? {
        guard let token = token, !token.isEmpty else { return nil }
        if verifyHost(room, token: token) { return .host }
        if room.guest != nil && verifyGuest(room, token: token) { return .guest }
        return nil
    }

    public func peerOnline(_ room: DropFileRoom, role: DropFileRole) -> Bool {
        !room.sockets(role.peer).isEmpty
    }

    public func regeneratePairingCode(_ room: DropFileRoom) throws -> String {
        if room.guest != nil {
            throw DropFileError(status: 409, code: "ALREADY_PAIRED", key: "alreadyPairedShort")
        }
        let code = DropFileUtil.randomPairingCode()
        room.pairing.code = code
        room.pairing.attempts = 0
        room.pairing.windowStart = azuNowMs()
        room.pairing.lockedUntil = 0
        touch(room)
        return code
    }

    public func pairGuest(_ room: DropFileRoom, code: String?, guestName: String, guestType: String) throws -> String {
        let now = azuNowMs()
        if room.guest != nil {
            throw DropFileError(status: 409, code: "ALREADY_PAIRED", key: "alreadyPairedLong")
        }

        if room.pairing.lockedUntil > now {
            let retryAfter = Int(ceil((room.pairing.lockedUntil - now) / 1000.0))
            throw DropFileError(
                status: 429,
                code: "PAIR_LOCKED",
                key: "pairLocked",
                params: ["seconds": retryAfter],
                extra: ["retryAfter": retryAfter]
            )
        }

        if now - room.pairing.windowStart > config.pairWindowMs {
            room.pairing.attempts = 0
            room.pairing.windowStart = now
        }

        let entered = DropFileUtil.normalizePairingCode(code)
        if entered.count != 6 || !DropFileUtil.codeEquals(entered, room.pairing.code) {
            room.pairing.attempts += 1
            if room.pairing.attempts >= config.pairMaxAttempts {
                room.pairing.attempts = 0
                room.pairing.windowStart = now
                room.pairing.lockedUntil = now + config.pairLockMs
                let retryAfter = Int(ceil(config.pairLockMs / 1000.0))
                throw DropFileError(
                    status: 429,
                    code: "PAIR_LOCKED",
                    key: "pairLockedOut",
                    params: ["max": config.pairMaxAttempts],
                    extra: ["retryAfter": retryAfter]
                )
            }
            let attemptsLeft = config.pairMaxAttempts - room.pairing.attempts
            throw DropFileError(
                status: 400,
                code: "INVALID_CODE",
                key: "invalidCode",
                params: ["left": attemptsLeft],
                extra: ["attemptsLeft": attemptsLeft]
            )
        }

        let guestToken = DropFileUtil.randomToken()
        room.guest = DropFileParticipant(
            name: guestName,
            type: guestType,
            ip: nil,
            tokenHash: DropFileHashing.sha256(Data(guestToken.utf8)),
            joinedAt: now
        )
        room.pairing.code = nil
        room.pairing.attempts = 0
        room.pairing.lockedUntil = 0
        touch(room)
        return guestToken
    }

    public func assertCapacity(_ room: DropFileRoom, incomingItems: Int = 1) throws {
        if room.items.count + incomingItems > config.maxRoomItems {
            throw DropFileError(status: 413, code: "ROOM_FULL", key: "roomFullShort")
        }
    }

    public func addText(_ room: DropFileRoom, text: String, by role: DropFileRole, name: String) throws -> DropFileRoomItem {
        try assertCapacity(room, incomingItems: 1)
        let item = DropFileRoomItem(
            id: DropFileUtil.randomToken(bytes: 9),
            kind: "text",
            text: text,
            name: nil,
            storedName: nil,
            size: 0,
            mime: nil,
            category: nil,
            previewKind: nil,
            at: azuNowMs(),
            fromRole: role.rawValue,
            fromName: name
        )
        room.items.append(item)
        touch(room)
        return item
    }

    public func addUploadedFile(
        _ room: DropFileRoom,
        originalName: String,
        storedName: String,
        size: Int64,
        by role: DropFileRole,
        name: String
    ) throws -> DropFileRoomItem {
        let cleanName = DropFileUtil.sanitizeFileName(originalName)
        let info = DropFileUtil.inspectFile(name: cleanName, size: size)
        let item = DropFileRoomItem(
            id: DropFileUtil.randomToken(bytes: 9),
            kind: "file",
            text: nil,
            name: cleanName,
            storedName: (storedName as NSString).lastPathComponent,
            size: size,
            mime: info.mime,
            category: info.category,
            previewKind: info.previewKind,
            at: azuNowMs(),
            fromRole: role.rawValue,
            fromName: name
        )
        room.items.append(item)
        room.totalBytes += size
        touch(room)
        return item
    }

    public func findItem(_ room: DropFileRoom, id: String) -> DropFileRoomItem? {
        room.items.first { $0.id == id }
    }

    /// Resolves the on-disk URL of a file item, refusing any path tricks.
    public func fileURL(_ room: DropFileRoom, item: DropFileRoomItem) -> URL? {
        guard item.kind == "file", let stored = item.storedName else { return nil }
        let base = (stored as NSString).lastPathComponent
        guard !base.isEmpty, base == stored, base != ".", base != ".." else { return nil }
        return room.dir.appendingPathComponent(base)
    }

    // MARK: - DTOs

    public func publicRoom(_ room: DropFileRoom) -> [String: Any] {
        var host: [String: Any] = [
            "name": room.host.name,
            "type": room.host.type,
            "online": !room.hostSockets.isEmpty
        ]
        if let ip = room.host.ip, !ip.isEmpty { host["ip"] = ip }
        var guestValue: Any = NSNull()
        if let guest = room.guest {
            guestValue = [
                "name": guest.name,
                "type": guest.type,
                "online": !room.guestSockets.isEmpty
            ] as [String: Any]
        }
        return [
            "code": room.code,
            "displayCode": room.displayCode,
            "status": room.guest != nil ? "paired" : "waiting",
            "host": host,
            "guest": guestValue,
            "createdAt": room.createdAt,
            "ttlMinutes": Int((config.roomTtlMs / 60_000).rounded())
        ]
    }

    public func joinInfo(_ room: DropFileRoom) -> [String: Any] {
        [
            "code": room.code,
            "displayCode": room.displayCode,
            "status": room.guest != nil ? "paired" : "waiting",
            "host": ["name": room.host.name, "type": room.host.type] as [String: Any]
        ]
    }

    /// Item DTO for one participant: file URLs carry that participant's token.
    public func itemFor(_ item: DropFileRoomItem, roomCode: String, token: String) -> [String: Any] {
        var base: [String: Any] = [
            "id": item.id,
            "kind": item.kind,
            "at": item.at,
            "from": ["role": item.fromRole, "name": item.fromName] as [String: Any]
        ]
        if item.kind == "text" {
            let text = item.text ?? ""
            base["text"] = text
            base["length"] = text.utf16.count
            return base
        }
        base["name"] = item.name ?? "file"
        base["size"] = item.size
        base["category"] = item.category ?? "other"
        if let previewKind = item.previewKind {
            base["previewKind"] = previewKind
        } else {
            base["previewKind"] = NSNull()
        }
        let query = "token=\(token)"
        base["downloadUrl"] = "/api/rooms/\(roomCode)/files/\(item.id)/download?\(query)"
        if let previewKind = item.previewKind, !previewKind.isEmpty {
            base["previewUrl"] = "/api/rooms/\(roomCode)/files/\(item.id)/preview?\(query)"
        }
        return base
    }

    public func buildState(_ room: DropFileRoom, role: DropFileRole, token: String) -> [String: Any] {
        var state: [String: Any] = [
            "role": role.rawValue,
            "room": publicRoom(room),
            "items": room.items.map { itemFor($0, roomCode: room.code, token: token) },
            "limits": [
                "maxFileSize": config.maxFileSize,
                "maxFilesPerSend": config.maxFilesPerSend,
                "maxTextLength": config.maxTextLength
            ] as [String: Any]
        ]
        if role == .host {
            if room.guest == nil, let code = room.pairing.code {
                state["pairingCode"] = code
            } else {
                state["pairingCode"] = NSNull()
            }
            state["joinUrl"] = room.joinUrl
            state["qrDataUrl"] = room.qrDataUrl
            state["localOnly"] = room.localOnly
        }
        return state
    }
}
