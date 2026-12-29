// dropFile Host — room/participant/item models (mirrors src/store.js).

import Foundation

public enum DropFileRole: String {
    case host
    case guest

    public var peer: DropFileRole { self == .host ? .guest : .host }
}

public struct DropFileParticipant {
    public var name: String
    public var type: String
    public var ip: String?
    public var tokenHash: Data
    public var joinedAt: Double
}

public struct DropFileRoomItem {
    public let id: String
    public let kind: String // "text" | "file"
    public let text: String?
    public let name: String?
    public let storedName: String?
    public let size: Int64
    public let mime: String?
    public let category: String?
    public let previewKind: String?
    public let at: Double
    public let fromRole: String
    public let fromName: String
}

public struct DropFilePairing {
    public var code: String?
    public var attempts: Int = 0
    public var windowStart: Double
    public var lockedUntil: Double = 0
}

public final class DropFileRoom {
    public let code: String
    public let createdAt: Double
    public var lastActivity: Double
    public let dir: URL
    public var joinUrl: String
    public var qrDataUrl: String
    public var localOnly: Bool
    public var host: DropFileParticipant
    public var guest: DropFileParticipant?
    public var pairing: DropFilePairing
    public var items: [DropFileRoomItem] = []
    public var totalBytes: Int64 = 0
    public var hostSockets = Set<String>()
    public var guestSockets = Set<String>()

    public init(code: String, createdAt: Double, lastActivity: Double, dir: URL, joinUrl: String, qrDataUrl: String, localOnly: Bool, host: DropFileParticipant, pairing: DropFilePairing) {
        self.code = code
        self.createdAt = createdAt
        self.lastActivity = lastActivity
        self.dir = dir
        self.joinUrl = joinUrl
        self.qrDataUrl = qrDataUrl
        self.localOnly = localOnly
        self.host = host
        self.pairing = pairing
    }

    public var displayCode: String {
        DropFileUtil.formatRoomCode(code)
    }

    public func participant(_ role: DropFileRole) -> DropFileParticipant? {
        role == .host ? host : guest
    }

    public func sockets(_ role: DropFileRole) -> Set<String> {
        role == .host ? hostSockets : guestSockets
    }

    public func addSocket(_ sid: String, role: DropFileRole) {
        if role == .host {
            hostSockets.insert(sid)
        } else {
            guestSockets.insert(sid)
        }
    }

    public func removeSocket(_ sid: String, role: DropFileRole) {
        if role == .host {
            hostSockets.remove(sid)
        } else {
            guestSockets.remove(sid)
        }
    }

    public var allSocketIds: Set<String> {
        hostSockets.union(guestSockets)
    }
}

public struct DropFileStoreConfig {
    public var uploadsDir: URL
    public var maxRooms: Int = 300
    public var maxActiveRoomsPerIp: Int = 30
    public var maxRoomItems: Int = 1000
    public var maxRoomBytes: Int64 = 10 * 1024 * 1024 * 1024
    public var maxFileSize: Int64 = 2048 * 1024 * 1024
    public var maxFilesPerSend: Int = 10
    public var maxTextLength: Int = 50_000
    public var roomTtlMs: Double = 30 * 60 * 1000
    public var pairMaxAttempts: Int = 5
    public var pairLockMs: Double = 2 * 60 * 1000
    public var pairWindowMs: Double = 5 * 60 * 1000
    public var maxNameLength: Int = 40
    public var version: String = "2.0.0"

    public init(uploadsDir: URL) {
        self.uploadsDir = uploadsDir
    }
}

/// Error thrown by store/engine operations. Carries an HTTP status, a stable
/// error code, and an optional localised message key + parameters.
public struct DropFileError: Error {
    public let status: Int
    public let code: String
    public let key: String?
    public let params: [String: Any]
    public let extra: [String: Any]
    public let fallbackMessage: String

    public init(status: Int, code: String, key: String? = nil, params: [String: Any] = [:], extra: [String: Any] = [:], fallbackMessage: String = "") {
        self.status = status
        self.code = code
        self.key = key
        self.params = params
        self.extra = extra
        self.fallbackMessage = fallbackMessage
    }

    public func message(_ lang: String) -> String {
        if let key = key {
            return DropFileMessages.t(lang, key, params)
        }
        return fallbackMessage.isEmpty ? code : fallbackMessage
    }
}

public func azuNowMs() -> Double {
    Date().timeIntervalSince1970 * 1000.0
}
