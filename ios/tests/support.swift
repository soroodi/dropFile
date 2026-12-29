// dropFile Host — shared helpers for the platform-independent core tests.

import Foundation

var passed = 0
var failed = 0

func check(_ condition: Bool, _ label: String, line: UInt = #line) {
    if condition {
        passed += 1
    } else {
        failed += 1
        print("FAIL [line \(line)]: \(label)")
    }
}

func hex(_ data: Data) -> String {
    data.map { String(format: "%02x", Int($0)) }.joined()
}

func makeMultipartBody(boundary: String, parts: [(name: String, filename: String?, content: Data)]) -> Data {
    var data = Data()
    for part in parts {
        data.append(Data("--\(boundary)\r\n".utf8))
        if let filename = part.filename {
            data.append(Data("Content-Disposition: form-data; name=\"\(part.name)\"; filename=\"\(filename)\"\r\nContent-Type: application/octet-stream\r\n\r\n".utf8))
        } else {
            data.append(Data("Content-Disposition: form-data; name=\"\(part.name)\"\r\n\r\n".utf8))
        }
        data.append(part.content)
        data.append(Data("\r\n".utf8))
    }
    data.append(Data("--\(boundary)--\r\n".utf8))
    return data
}

final class FakeSocket {
    var sent: [String] = []
    var closed = false
    var session: DropFileSocketSession!

    init(engine: DropFileEngine) {
        session = engine.webSocketConnected(
            send: { [weak self] text in self?.sent.append(text) },
            close: { [weak self] in self?.closed = true }
        )
    }

    func eventPayloads(_ name: String) -> [[Any]] {
        var result: [[Any]] = []
        for packet in sent where packet.hasPrefix("42") {
            guard let data = String(packet.dropFirst(2)).data(using: .utf8),
                  let array = (try? JSONSerialization.jsonObject(with: data)) as? [Any],
                  let event = array.first as? String, event == name else { continue }
            result.append(array)
        }
        return result
    }

    func lastPayload(_ name: String) -> Any? {
        eventPayloads(name).last.flatMap { $0.count > 1 ? $0[1] : nil }
    }
}

func jsonRequest(
    _ method: String,
    _ target: String,
    body: [String: Any]? = nil,
    token: String? = nil,
    headers: [String: String] = [:],
    remoteIp: String = "192.168.1.20"
) -> DropFileHTTPRequest {
    var all = headers
    if let token = token { all["Authorization"] = "Bearer \(token)" }
    var data = Data()
    if let body = body {
        data = (try? JSONSerialization.data(withJSONObject: body)) ?? Data()
        all["Content-Type"] = "application/json"
    }
    return DropFileHTTPRequest(method: method, target: target, headers: all, body: data, remoteIp: remoteIp)
}

func jsonObject(_ response: DropFileHTTPResponse) -> [String: Any] {
    guard let body = response.body,
          let object = try? JSONSerialization.jsonObject(with: body),
          let dict = object as? [String: Any] else { return [:] }
    return dict
}

func makeEngine(roomTtlMs: Double = 30 * 60 * 1000) -> (DropFileEngine, URL) {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("dropfile-engine-\(UUID().uuidString)")
    let uploads = root.appendingPathComponent("uploads")
    let web = root.appendingPathComponent("web")
    try? FileManager.default.createDirectory(at: uploads, withIntermediateDirectories: true, attributes: nil)
    try? FileManager.default.createDirectory(at: web.appendingPathComponent("js"), withIntermediateDirectories: true, attributes: nil)
    try? Data("<!doctype html><title>DropFile</title><div id=\"app\"></div>".utf8).write(to: web.appendingPathComponent("index.html"))
    try? Data("export const ok = true;".utf8).write(to: web.appendingPathComponent("js/room.js"))
    try? Data("self.addEventListener('fetch', () => {});".utf8).write(to: web.appendingPathComponent("sw.js"))
    var store = DropFileStoreConfig(uploadsDir: uploads)
    store.roomTtlMs = roomTtlMs
    let addresses = [
        DropFileAddress(name: "en0", address: "192.168.1.5", url: "http://192.168.1.5:3000", recommended: true, virtual: false)
    ]
    let config = DropFileEngineConfig(webRoot: web, port: 3000, addresses: addresses, store: store)
    let engine = DropFileEngine(config: config) { joinUrl in
        "data:image/png;base64,QR(\(joinUrl))"
    }
    return (engine, root)
}
