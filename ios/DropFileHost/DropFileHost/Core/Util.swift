// dropFile Host — shared, platform-independent helpers.
// These files only import Foundation so they can be compiled and unit-tested
// on any Swift platform (they are also the logic used by the iOS app).

import Foundation

// MARK: - Hashing (pure Swift, no CryptoKit dependency)

public enum DropFileHashing {
    @inline(__always)
    private static func rotr(_ x: UInt32, _ n: UInt32) -> UInt32 {
        (x >> n) | (x << (32 - n))
    }

    @inline(__always)
    private static func rotl(_ x: UInt32, _ n: UInt32) -> UInt32 {
        (x << n) | (x >> (32 - n))
    }

    /// SHA-256 of `data` (32 bytes).
    public static func sha256(_ data: Data) -> Data {
        let k: [UInt32] = [
            0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
            0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
            0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
            0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
            0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
            0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
            0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
        ]
        var h: [UInt32] = [
            0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
            0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
        ]
        var message = [UInt8](data)
        let bitLength = UInt64(message.count) * 8
        message.append(0x80)
        while message.count % 64 != 56 { message.append(0) }
        for shift in stride(from: 56, through: 0, by: -8) {
            message.append(UInt8((bitLength >> UInt64(shift)) & 0xff))
        }
        var w = [UInt32](repeating: 0, count: 64)
        for chunkStart in stride(from: 0, to: message.count, by: 64) {
            for i in 0..<16 {
                let j = chunkStart + i * 4
                w[i] = (UInt32(message[j]) << 24) | (UInt32(message[j + 1]) << 16) | (UInt32(message[j + 2]) << 8) | UInt32(message[j + 3])
            }
            for i in 16..<64 {
                let s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3)
                let s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10)
                w[i] = w[i - 16] &+ s0 &+ w[i - 7] &+ s1
            }
            var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7]
            for i in 0..<64 {
                let s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
                let ch = (e & f) ^ ((~e) & g)
                let temp1 = hh &+ s1 &+ ch &+ k[i] &+ w[i]
                let s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
                let maj = (a & b) ^ (a & c) ^ (b & c)
                let temp2 = s0 &+ maj
                hh = g
                g = f
                f = e
                e = d &+ temp1
                d = c
                c = b
                b = a
                a = temp1 &+ temp2
            }
            h[0] = h[0] &+ a
            h[1] = h[1] &+ b
            h[2] = h[2] &+ c
            h[3] = h[3] &+ d
            h[4] = h[4] &+ e
            h[5] = h[5] &+ f
            h[6] = h[6] &+ g
            h[7] = h[7] &+ hh
        }
        var out = Data(capacity: 32)
        for value in h {
            out.append(UInt8((value >> 24) & 0xff))
            out.append(UInt8((value >> 16) & 0xff))
            out.append(UInt8((value >> 8) & 0xff))
            out.append(UInt8(value & 0xff))
        }
        return out
    }

    /// SHA-1 of `data` (20 bytes). Used only for the WebSocket handshake.
    public static func sha1(_ data: Data) -> Data {
        var h0: UInt32 = 0x67452301
        var h1: UInt32 = 0xefcdab89
        var h2: UInt32 = 0x98badcfe
        var h3: UInt32 = 0x10325476
        var h4: UInt32 = 0xc3d2e1f0
        var message = [UInt8](data)
        let bitLength = UInt64(message.count) * 8
        message.append(0x80)
        while message.count % 64 != 56 { message.append(0) }
        for shift in stride(from: 56, through: 0, by: -8) {
            message.append(UInt8((bitLength >> UInt64(shift)) & 0xff))
        }
        var w = [UInt32](repeating: 0, count: 80)
        for chunkStart in stride(from: 0, to: message.count, by: 64) {
            for i in 0..<16 {
                let j = chunkStart + i * 4
                w[i] = (UInt32(message[j]) << 24) | (UInt32(message[j + 1]) << 16) | (UInt32(message[j + 2]) << 8) | UInt32(message[j + 3])
            }
            for i in 16..<80 {
                w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
            }
            var a = h0, b = h1, c = h2, d = h3, e = h4
            for i in 0..<80 {
                var f: UInt32
                var k: UInt32
                if i < 20 {
                    f = (b & c) | ((~b) & d)
                    k = 0x5a827999
                } else if i < 40 {
                    f = b ^ c ^ d
                    k = 0x6ed9eba1
                } else if i < 60 {
                    f = (b & c) | (b & d) | (c & d)
                    k = 0x8f1bbcdc
                } else {
                    f = b ^ c ^ d
                    k = 0xca62c1d6
                }
                let temp = rotl(a, 5) &+ f &+ e &+ k &+ w[i]
                e = d
                d = c
                c = rotl(b, 30)
                b = a
                a = temp
            }
            h0 = h0 &+ a
            h1 = h1 &+ b
            h2 = h2 &+ c
            h3 = h3 &+ d
            h4 = h4 &+ e
        }
        var out = Data(capacity: 20)
        for value in [h0, h1, h2, h3, h4] {
            out.append(UInt8((value >> 24) & 0xff))
            out.append(UInt8((value >> 16) & 0xff))
            out.append(UInt8((value >> 8) & 0xff))
            out.append(UInt8(value & 0xff))
        }
        return out
    }
}

// MARK: - Codes, tokens and sanitising

public enum DropFileUtil {
    public static let roomAlphabet = Array("23456789ABCDEFGHJKLMNPQRSTUVWXYZ")
    public static let roomCodeLength = 8
    public static let maxTextPreviewBytes: Int64 = 512 * 1024

    public static func randomBytes(_ count: Int) -> [UInt8] {
        var generator = SystemRandomNumberGenerator()
        var bytes = [UInt8](repeating: 0, count: count)
        for index in bytes.indices {
            bytes[index] = UInt8.random(in: 0...255, using: &generator)
        }
        return bytes
    }

    public static func base64URL(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    public static func randomToken(bytes: Int = 24) -> String {
        base64URL(Data(randomBytes(bytes)))
    }

    public static func randomRoomCode() -> String {
        var generator = SystemRandomNumberGenerator()
        var code = ""
        for _ in 0..<roomCodeLength {
            let index = Int.random(in: 0..<roomAlphabet.count, using: &generator)
            code.append(roomAlphabet[index])
        }
        return code
    }

    public static func formatRoomCode(_ code: String?) -> String {
        let value = (code ?? "").uppercased()
        guard value.count == roomCodeLength else { return value }
        let first = value.prefix(4)
        let second = value.dropFirst(4)
        return "\(first)-\(second)"
    }

    public static func toLatinDigits(_ value: String?) -> String {
        guard let value = value else { return "" }
        var out = ""
        out.reserveCapacity(value.count)
        for scalar in value.unicodeScalars {
            let code = scalar.value
            if code >= 0x06F0 && code <= 0x06F9 {
                out.append(String(code - 0x06F0))
            } else if code >= 0x0660 && code <= 0x0669 {
                out.append(String(code - 0x0660))
            } else {
                out.unicodeScalars.append(scalar)
            }
        }
        return out
    }

    public static func normalizeRoomCode(_ value: String?) -> String {
        let latin = toLatinDigits(value).uppercased()
        let allowed = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
        return String(latin.filter { allowed.contains($0) })
    }

    public static func isValidRoomCode(_ code: String?) -> Bool {
        let value = code ?? ""
        guard value.count == roomCodeLength else { return false }
        let allowed = Set(roomAlphabet)
        return value.allSatisfy { allowed.contains($0) }
    }

    public static func normalizePairingCode(_ value: String?) -> String {
        let digits = toLatinDigits(value).filter { $0 >= "0" && $0 <= "9" }
        return String(digits.prefix(6))
    }

    public static func randomPairingCode() -> String {
        var generator = SystemRandomNumberGenerator()
        let number = Int.random(in: 0..<1_000_000, using: &generator)
        let raw = String(number)
        return String(repeating: "0", count: 6 - raw.count) + raw
    }

    public static func tokenMatches(token: String?, expectedHash: Data) -> Bool {
        guard let token = token, !token.isEmpty else { return false }
        let actual = DropFileHashing.sha256(Data(token.utf8))
        return constantTimeEquals(actual, expectedHash)
    }

    public static func codeEquals(_ a: String?, _ b: String?) -> Bool {
        constantTimeEquals(Data((a ?? "").utf8), Data((b ?? "").utf8))
    }

    public static func constantTimeEquals(_ a: Data, _ b: Data) -> Bool {
        guard a.count == b.count else { return false }
        var diff: UInt8 = 0
        let left = [UInt8](a)
        let right = [UInt8](b)
        for index in 0..<left.count {
            diff |= left[index] ^ right[index]
        }
        return diff == 0
    }

    public static func stripControlChars(_ value: String?) -> String {
        guard let value = value else { return "" }
        var out = String.UnicodeScalarView()
        for scalar in value.unicodeScalars {
            let code = scalar.value
            if code <= 0x08 || code == 0x0B || code == 0x0C || (code >= 0x0E && code <= 0x1F) || code == 0x7F {
                continue
            }
            out.append(scalar)
        }
        return String(out)
    }

    public static func sanitizeName(_ value: String?, fallback: String, maxLength: Int = 40) -> String {
        let stripped = stripControlChars(value)
        let collapsed = stripped.split(whereSeparator: { $0 == " " || $0 == "\t" || $0 == "\n" || $0 == "\r" }).joined(separator: " ")
        let clean = String(collapsed.trimmingCharacters(in: .whitespacesAndNewlines).prefix(maxLength))
        return clean.isEmpty ? fallback : clean
    }

    public static func sanitizeFileName(_ value: String?) -> String {
        var name = stripControlChars(value).replacingOccurrences(of: "\\", with: "/")
        if let slash = name.lastIndex(of: "/") {
            name = String(name[name.index(after: slash)...])
        }
        name = name.replacingOccurrences(of: "\r", with: " ")
            .replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: "\t", with: " ")
        name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        while name.hasSuffix(".") || name.hasSuffix(" ") {
            name.removeLast()
        }
        if name.isEmpty || name == "." || name == ".." {
            name = "file"
        }
        if name.count > 180 {
            let ext = fileExtension(name)
            let extPart = ext.isEmpty ? "" : String(("." + ext).prefix(24))
            let keep = max(0, 180 - extPart.count)
            name = String(name.prefix(keep)) + extPart
        }
        return name
    }

    /// Lower-cased extension without the dot ("" when there is none).
    public static func fileExtension(_ name: String?) -> String {
        let value = name ?? ""
        guard let dot = value.lastIndex(of: ".") else { return "" }
        let ext = value[value.index(after: dot)...]
        let lowered = String(ext).lowercased()
        if lowered.isEmpty || lowered.count > 12 || lowered.contains("/") { return "" }
        return lowered
    }

    // MARK: File inspection (safe preview types derived from the extension only)

    public struct FileInspection {
        public let ext: String
        public let mime: String
        public let category: String
        public let previewKind: String?
    }

    private static let fileTypes: [String: (mime: String, category: String, previewKind: String?)] = [
        "jpg": ("image/jpeg", "image", "image"),
        "jpeg": ("image/jpeg", "image", "image"),
        "png": ("image/png", "image", "image"),
        "gif": ("image/gif", "image", "image"),
        "webp": ("image/webp", "image", "image"),
        "avif": ("image/avif", "image", "image"),
        "bmp": ("image/bmp", "image", "image"),
        "svg": ("image/svg+xml", "image", nil),
        "heic": ("image/heic", "image", nil),
        "heif": ("image/heif", "image", nil),
        "mp4": ("video/mp4", "video", "video"),
        "m4v": ("video/mp4", "video", "video"),
        "webm": ("video/webm", "video", "video"),
        "ogv": ("video/ogg", "video", "video"),
        "mov": ("video/quicktime", "video", "video"),
        "mkv": ("video/x-matroska", "video", nil),
        "avi": ("video/x-msvideo", "video", nil),
        "mp3": ("audio/mpeg", "audio", "audio"),
        "wav": ("audio/wav", "audio", "audio"),
        "ogg": ("audio/ogg", "audio", "audio"),
        "oga": ("audio/ogg", "audio", "audio"),
        "m4a": ("audio/mp4", "audio", "audio"),
        "aac": ("audio/aac", "audio", "audio"),
        "flac": ("audio/flac", "audio", "audio"),
        "opus": ("audio/ogg", "audio", "audio"),
        "pdf": ("application/pdf", "pdf", "pdf"),
        "txt": ("text/plain; charset=utf-8", "text", "text"),
        "md": ("text/plain; charset=utf-8", "text", "text"),
        "log": ("text/plain; charset=utf-8", "text", "text"),
        "csv": ("text/plain; charset=utf-8", "text", "text"),
        "json": ("text/plain; charset=utf-8", "text", "text"),
        "zip": ("application/zip", "archive", nil),
        "rar": ("application/vnd.rar", "archive", nil),
        "7z": ("application/x-7z-compressed", "archive", nil),
        "tar": ("application/x-tar", "archive", nil),
        "gz": ("application/gzip", "archive", nil),
        "bz2": ("application/x-bzip2", "archive", nil),
        "xz": ("application/x-xz", "archive", nil),
        "iso": ("application/x-iso9660-image", "archive", nil),
        "doc": ("application/msword", "office", nil),
        "docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "office", nil),
        "xls": ("application/vnd.ms-excel", "office", nil),
        "xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "office", nil),
        "ppt": ("application/vnd.ms-powerpoint", "office", nil),
        "pptx": ("application/vnd.openxmlformats-officedocument.presentationml.presentation", "office", nil),
        "apk": ("application/vnd.android.package-archive", "app", nil),
        "apks": ("application/octet-stream", "app", nil),
        "exe": ("application/vnd.microsoft.portable-executable", "app", nil),
        "msi": ("application/x-msi", "app", nil),
        "dmg": ("application/x-apple-diskimage", "app", nil),
        "ipa": ("application/octet-stream", "app", nil),
        "deb": ("application/vnd.debian.binary-package", "app", nil),
        "appimage": ("application/octet-stream", "app", nil),
        "html": ("text/html; charset=utf-8", "other", nil),
        "htm": ("text/html; charset=utf-8", "other", nil),
        "css": ("text/plain; charset=utf-8", "text", "text"),
        "js": ("text/plain; charset=utf-8", "text", "text"),
        "xml": ("text/plain; charset=utf-8", "text", "text"),
        "yml": ("text/plain; charset=utf-8", "text", "text"),
        "yaml": ("text/plain; charset=utf-8", "text", "text")
    ]

    public static func inspectFile(name: String?, size: Int64) -> FileInspection {
        let ext = fileExtension(name)
        let known = fileTypes[ext] ?? (mime: "application/octet-stream", category: "other", previewKind: nil as String?)
        var previewKind = known.previewKind
        if previewKind == "text" && size > maxTextPreviewBytes { previewKind = nil }
        return FileInspection(ext: ext, mime: known.mime, category: known.category, previewKind: previewKind)
    }

    // MARK: HTTP helpers

    /// Percent-encodes a file name for `Content-Disposition: ... filename*=UTF-8''…`.
    public static func percentEncodeFileName(_ name: String) -> String {
        let keep = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
        var out = ""
        for byte in [UInt8](name.utf8) {
            if byte < 0x80 {
                let scalar = UnicodeScalar(byte)
                let character = Character(scalar)
                if keep.contains(character) {
                    out.append(character)
                    continue
                }
            }
            out += String(format: "%%%02X", Int(byte))
        }
        return out
    }

    /// RFC 6266 `Content-Disposition: attachment` header with UTF-8 file name.
    public static func contentDispositionAttachment(_ name: String) -> String {
        let encoded = percentEncodeFileName(name)
        let asciiFallback = String(name.unicodeScalars.map { scalar -> Character in
            if scalar.value >= 0x20 && scalar.value < 0x7F && scalar.value != 0x22 && scalar.value != 0x5C {
                return Character(scalar)
            }
            return "_"
        })
        let safeFallback = asciiFallback.isEmpty ? "file" : asciiFallback
        return "attachment; filename=\"\(safeFallback)\"; filename*=UTF-8''\(encoded)"
    }

    public static func mimeTypeForWebAsset(_ path: String) -> String {
        let ext = fileExtension(path)
        switch ext {
        case "html", "htm": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "json", "webmanifest": return "application/manifest+json; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "ico": return "image/x-icon"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "ttf": return "font/ttf"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }

    public static func jsonString(_ object: Any) -> String {
        guard JSONSerialization.isValidJSONObject(object),
              let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
              let text = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return text
    }
}
