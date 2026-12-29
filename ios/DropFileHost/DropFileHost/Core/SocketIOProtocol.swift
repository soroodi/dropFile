// dropFile Host — WebSocket frame codec + Engine.IO v4 / Socket.IO v5 packet
// helpers. The web client connects with `transports: ['websocket']`, so only
// the WebSocket transport is implemented here (no long-polling).

import Foundation

public struct DropFileWSFrame {
    public let fin: Bool
    public let opcode: UInt8
    public let payload: Data

    public init(fin: Bool, opcode: UInt8, payload: Data) {
        self.fin = fin
        self.opcode = opcode
        self.payload = payload
    }
}

public final class DropFileWSDecoder {
    private var buffer = Data()
    private let maxFrameSize = 8 * 1024 * 1024

    public init() {}

    public func append(_ data: Data) {
        buffer.append(data)
    }

    /// Returns the next complete frame, or nil when more bytes are needed.
    public func nextFrame() -> DropFileWSFrame? {
        guard buffer.count >= 2 else { return nil }
        let start = buffer.startIndex
        let b0 = buffer[start]
        let b1 = buffer[start + 1]
        let fin = (b0 & 0x80) != 0
        let opcode = b0 & 0x0F
        let masked = (b1 & 0x80) != 0
        var length = Int(b1 & 0x7F)
        var offset = 2
        if length == 126 {
            guard buffer.count >= offset + 2 else { return nil }
            length = (Int(buffer[start + offset]) << 8) | Int(buffer[start + offset + 1])
            offset += 2
        } else if length == 127 {
            guard buffer.count >= offset + 8 else { return nil }
            var value: UInt64 = 0
            for index in 0..<8 {
                value = (value << 8) | UInt64(buffer[start + offset + index])
            }
            offset += 8
            if value > UInt64(Int.max) || value > UInt64(maxFrameSize) {
                buffer = Data()
                return nil
            }
            length = Int(value)
        }
        guard length <= maxFrameSize else {
            buffer = Data()
            return nil
        }
        var maskKey: [UInt8] = []
        if masked {
            guard buffer.count >= offset + 4 else { return nil }
            maskKey = (0..<4).map { buffer[start + offset + $0] }
            offset += 4
        }
        guard buffer.count >= offset + length else { return nil }
        var payload = Data(buffer[(start + offset)..<(start + offset + length)])
        if masked {
            var bytes = [UInt8](payload)
            for index in bytes.indices {
                bytes[index] ^= maskKey[index % 4]
            }
            payload = Data(bytes)
        }
        buffer = Data(buffer.dropFirst(offset + length))
        return DropFileWSFrame(fin: fin, opcode: opcode, payload: payload)
    }
}

public enum DropFileWS {
    public static let opcodeContinuation: UInt8 = 0x0
    public static let opcodeText: UInt8 = 0x1
    public static let opcodeBinary: UInt8 = 0x2
    public static let opcodeClose: UInt8 = 0x8
    public static let opcodePing: UInt8 = 0x9
    public static let opcodePong: UInt8 = 0xA

    public static func encodeFrame(opcode: UInt8, payload: Data, fin: Bool = true) -> Data {
        var frame = Data()
        frame.append((fin ? 0x80 : 0x00) | (opcode & 0x0F))
        let length = payload.count
        if length < 126 {
            frame.append(UInt8(length))
        } else if length <= 0xFFFF {
            frame.append(126)
            frame.append(UInt8((length >> 8) & 0xFF))
            frame.append(UInt8(length & 0xFF))
        } else {
            frame.append(127)
            let value = UInt64(length)
            for shift in stride(from: 56, through: 0, by: -8) {
                frame.append(UInt8((value >> UInt64(shift)) & 0xFF))
            }
        }
        frame.append(payload)
        return frame
    }

    public static func textFrame(_ text: String) -> Data {
        encodeFrame(opcode: opcodeText, payload: Data(text.utf8))
    }

    public static func pongFrame(_ payload: Data) -> Data {
        encodeFrame(opcode: opcodePong, payload: payload)
    }

    public static func closeFrame(code: UInt16 = 1000) -> Data {
        var payload = Data()
        payload.append(UInt8((code >> 8) & 0xFF))
        payload.append(UInt8(code & 0xFF))
        return encodeFrame(opcode: opcodeClose, payload: payload)
    }

    /// Computes the `Sec-WebSocket-Accept` value for a handshake key.
    public static func acceptKey(_ key: String) -> String {
        let magic = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        let digest = DropFileHashing.sha1(Data((key + magic).utf8))
        return digest.base64EncodedString()
    }
}

// MARK: - Engine.IO v4 / Socket.IO v5

public enum DropFileSocketPacket {
    case connect(auth: [String: Any])
    case disconnect
    case event(name: String, args: [Any])
    case pong
    case ping
    case unknown(String)
}

public enum DropFileSocketIO {
    public static let pingIntervalMs = 25_000.0
    public static let pingTimeoutMs = 20_000.0
    public static let maxPayload = 1_000_000

    /// Engine.IO OPEN packet with the Socket.IO handshake details.
    public static func openPacket(engineSid: String) -> String {
        let payload: [String: Any] = [
            "sid": engineSid,
            "upgrades": [String](),
            "pingInterval": Int(pingIntervalMs),
            "pingTimeout": Int(pingTimeoutMs),
            "maxPayload": maxPayload
        ]
        return "0" + DropFileUtil.jsonString(payload)
    }

    public static func connectAck(socketSid: String) -> String {
        "40" + DropFileUtil.jsonString(["sid": socketSid])
    }

    public static func connectError(_ message: String) -> String {
        "44" + DropFileUtil.jsonString(["message": message])
    }

    public static func eventPacket(_ name: String, _ args: [Any]) -> String {
        var array: [Any] = [name]
        array.append(contentsOf: args)
        return "42" + DropFileUtil.jsonString(array)
    }

    public static let disconnectPacket = "41"
    public static let pingPacket = "2"
    public static let pongPacket = "3"

    /// Parses one Engine.IO text packet coming from the browser.
    public static func parse(_ text: String) -> DropFileSocketPacket {
        guard let first = text.first else { return .unknown(text) }
        switch first {
        case "3":
            return .pong
        case "2":
            return .ping
        case "1":
            return .disconnect
        case "4":
            let rest = String(text.dropFirst())
            guard let type = rest.first else { return .unknown(text) }
            let payload = String(rest.dropFirst())
            switch type {
            case "0": // Socket.IO CONNECT
                var auth: [String: Any] = [:]
                if !payload.isEmpty,
                   let data = payload.data(using: .utf8),
                   let object = try? JSONSerialization.jsonObject(with: data, options: []),
                   let dict = object as? [String: Any] {
                    auth = dict
                }
                return .connect(auth: auth)
            case "1":
                return .disconnect
            case "2": // EVENT
                guard let data = payload.data(using: .utf8),
                      let object = try? JSONSerialization.jsonObject(with: data, options: []),
                      let array = object as? [Any],
                      let name = array.first as? String else {
                    return .unknown(text)
                }
                return .event(name: name, args: Array(array.dropFirst()))
            default:
                return .unknown(text)
            }
        default:
            return .unknown(text)
        }
    }
}
