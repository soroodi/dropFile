// dropFile Host — minimal HTTP request/response types shared by the engine
// (platform independent) and the Network.framework server (iOS).

import Foundation

public struct DropFileHTTPRequest {
    public var method: String
    public var target: String
    public var path: String
    public var query: [String: String]
    public var headers: [String: String]
    public var body: Data
    public var bodyFile: URL?
    public var remoteIp: String

    public init(
        method: String = "GET",
        target: String = "/",
        headers: [String: String] = [:],
        body: Data = Data(),
        bodyFile: URL? = nil,
        remoteIp: String = "127.0.0.1"
    ) {
        self.method = method.uppercased()
        self.target = target
        self.headers = Dictionary(uniqueKeysWithValues: headers.map { ($0.key.lowercased(), $0.value) })
        self.body = body
        self.bodyFile = bodyFile
        self.remoteIp = remoteIp
        let parsed = DropFileHTTP.parseTarget(target)
        self.path = parsed.path
        self.query = parsed.query
    }

    public func header(_ name: String) -> String? {
        headers[name.lowercased()]
    }
}

public struct DropFileHTTPResponse {
    public var status: Int
    public var headers: [String: String]
    public var body: Data?
    public var fileURL: URL?
    public var fileOffset: Int64
    public var fileLength: Int64?
    public var closeConnection: Bool

    public init(
        status: Int,
        headers: [String: String] = [:],
        body: Data? = nil,
        fileURL: URL? = nil,
        fileOffset: Int64 = 0,
        fileLength: Int64? = nil,
        closeConnection: Bool = false
    ) {
        self.status = status
        self.headers = headers
        self.body = body
        self.fileURL = fileURL
        self.fileOffset = fileOffset
        self.fileLength = fileLength
        self.closeConnection = closeConnection
    }

    public var contentLength: Int64 {
        if let length = fileLength { return length }
        if fileURL != nil { return 0 }
        return Int64(body?.count ?? 0)
    }
}

public enum DropFileHTTP {
    public static let jsonLimit = 256 * 1024

    public static let csp = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "font-src 'self'",
        "connect-src 'self' ws: wss:",
        "frame-src 'self'",
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'self'"
    ].joined(separator: "; ")

    /// Headers applied to every response, mirroring the Express middleware.
    public static let securityHeaders: [String: String] = [
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
        "Referrer-Policy": "no-referrer",
        "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
        "Content-Security-Policy": csp
    ]

    public static func applySecurityHeaders(_ response: inout DropFileHTTPResponse) {
        for (key, value) in securityHeaders {
            response.headers[key] = value
        }
    }

    public static func statusText(_ status: Int) -> String {
        switch status {
        case 101: return "Switching Protocols"
        case 200: return "OK"
        case 201: return "Created"
        case 204: return "No Content"
        case 206: return "Partial Content"
        case 301: return "Moved Permanently"
        case 302: return "Found"
        case 304: return "Not Modified"
        case 400: return "Bad Request"
        case 401: return "Unauthorized"
        case 403: return "Forbidden"
        case 404: return "Not Found"
        case 405: return "Method Not Allowed"
        case 409: return "Conflict"
        case 413: return "Payload Too Large"
        case 415: return "Unsupported Media Type"
        case 429: return "Too Many Requests"
        case 500: return "Internal Server Error"
        case 503: return "Service Unavailable"
        default: return "OK"
        }
    }

    /// Splits a request target into a decoded path and decoded query dictionary.
    public static func parseTarget(_ target: String) -> (path: String, query: [String: String]) {
        let raw = target.isEmpty ? "/" : target
        let parts = raw.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
        let rawPath = parts.first.map(String.init) ?? "/"
        var path = rawPath.removingPercentEncoding ?? rawPath
        if path.isEmpty { path = "/" }
        if path.count > 1 && path.hasSuffix("/") {
            while path.count > 1 && path.hasSuffix("/") { path.removeLast() }
        }
        var query: [String: String] = [:]
        if parts.count > 1 {
            for pair in parts[1].split(separator: "&", omittingEmptySubsequences: true) {
                let kv = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
                let key = decodeQueryComponent(kv.first.map(String.init) ?? "")
                let value = kv.count > 1 ? decodeQueryComponent(String(kv[1])) : ""
                if !key.isEmpty && query[key] == nil { query[key] = value }
            }
        }
        return (path, query)
    }

    private static func decodeQueryComponent(_ value: String) -> String {
        let plusFixed = value.replacingOccurrences(of: "+", with: " ")
        return plusFixed.removingPercentEncoding ?? plusFixed
    }

    public static func headerValue(_ headers: [String: String], _ name: String) -> String? {
        headers[name.lowercased()]
    }

    /// Extracts the multipart boundary from a Content-Type header.
    public static func multipartBoundary(_ contentType: String?) -> String? {
        guard let contentType = contentType else { return nil }
        for part in contentType.split(separator: ";") {
            let piece = part.trimmingCharacters(in: .whitespaces)
            if piece.lowercased().hasPrefix("boundary=") {
                var value = String(piece.dropFirst("boundary=".count))
                if value.hasPrefix("\"") && value.hasSuffix("\"") && value.count >= 2 {
                    value = String(value.dropFirst().dropLast())
                }
                return value.isEmpty ? nil : value
            }
        }
        return nil
    }

    /// Parses a JSON object body (rejects arrays/scalars and oversized bodies).
    public static func jsonBody(_ request: DropFileHTTPRequest) throws -> [String: Any] {
        if request.body.count > jsonLimit {
            throw DropFileError(status: 413, code: "BODY_TOO_LARGE", key: "bodyTooLarge")
        }
        if request.body.isEmpty { return [:] }
        let object: Any
        do {
            object = try JSONSerialization.jsonObject(with: request.body, options: [])
        } catch {
            throw DropFileError(status: 400, code: "BAD_JSON", key: "badJson")
        }
        return object as? [String: Any] ?? [:]
    }

    public static func json(_ status: Int, _ object: Any, extraHeaders: [String: String] = [:]) -> DropFileHTTPResponse {
        let data: Data
        if JSONSerialization.isValidJSONObject(object),
           let encoded = try? JSONSerialization.data(withJSONObject: object, options: []) {
            data = encoded
        } else if let encoded = try? JSONSerialization.data(withJSONObject: [String: Any](), options: []) {
            data = encoded
        } else {
            data = Data("{}".utf8)
        }
        var headers = extraHeaders
        headers["Content-Type"] = "application/json; charset=utf-8"
        headers["Cache-Control"] = "no-store"
        return DropFileHTTPResponse(status: status, headers: headers, body: data)
    }

    public static func error(_ status: Int, code: String, message: String, extra: [String: Any] = [:]) -> DropFileHTTPResponse {
        var payload: [String: Any] = ["error": message, "code": code]
        for (key, value) in extra { payload[key] = value }
        return json(status, payload)
    }

    public static func text(_ status: Int, _ body: String, contentType: String = "text/plain; charset=utf-8", extraHeaders: [String: String] = [:]) -> DropFileHTTPResponse {
        var headers = extraHeaders
        headers["Content-Type"] = contentType
        return DropFileHTTPResponse(status: status, headers: headers, body: Data(body.utf8))
    }

    public static func empty(_ status: Int, headers: [String: String] = [:]) -> DropFileHTTPResponse {
        DropFileHTTPResponse(status: status, headers: headers, body: Data())
    }
}
