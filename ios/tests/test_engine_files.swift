// dropFile Host — engine tests part 2: multipart uploads in both directions,
// download/preview, closing the room, janitor expiry and socket heartbeat.

import Foundation

func testEngineFiles() throws {
    let (engine, root) = makeEngine()
    defer { try? FileManager.default.removeItem(at: root) }

    let createdObj = jsonObject(engine.handle(jsonRequest("POST", "/api/rooms", body: ["name": "لپ‌تاپ علی"], headers: ["Host": "127.0.0.1:3000"])))
    let code = (createdObj["room"] as? [String: Any])?["code"] as? String ?? ""
    let hostToken = createdObj["hostToken"] as? String ?? ""
    let pairingCode = createdObj["pairingCode"] as? String ?? ""
    let pairedObj = jsonObject(engine.handle(jsonRequest("POST", "/api/rooms/\(code)/pair", body: ["code": pairingCode, "name": "آیفون", "type": "iPhone"])))
    let guestToken = pairedObj["guestToken"] as? String ?? ""
    check(!code.isEmpty && !hostToken.isEmpty && !guestToken.isEmpty, "room setup for file tests")

    let hostSocket = FakeSocket(engine: engine)
    engine.socketReceived(hostSocket.session.sid, text: "40{\"roomCode\":\"\(code)\",\"token\":\"\(hostToken)\"}")
    let guestSocket = FakeSocket(engine: engine)
    engine.socketReceived(guestSocket.session.sid, text: "40{\"roomCode\":\"\(code)\",\"token\":\"\(guestToken)\"}")

    // Upload before pairing is rejected as NOT_PAIRED (fresh waiting room).
    let waitingObj = jsonObject(engine.handle(jsonRequest("POST", "/api/rooms", body: ["name": "Waiting"], headers: ["Host": "127.0.0.1:3000"])))
    let waitingCode = (waitingObj["room"] as? [String: Any])?["code"] as? String ?? ""
    let waitingToken = waitingObj["hostToken"] as? String ?? ""
    let waitingBoundary = "----BoundaryBeforePair"
    let waitingBody = makeMultipartBody(boundary: waitingBoundary, parts: [(name: "files", filename: "a.txt", content: Data("x".utf8))])
    let uploadBefore = engine.handle(DropFileHTTPRequest(
        method: "POST",
        target: "/api/rooms/\(waitingCode)/files",
        headers: ["Authorization": "Bearer \(waitingToken)", "Content-Type": "multipart/form-data; boundary=\(waitingBoundary)", "Content-Length": "\(waitingBody.count)"],
        body: waitingBody
    ))
    check(uploadBefore.status == 409 && (jsonObject(uploadBefore)["code"] as? String) == "NOT_PAIRED", "upload before pairing rejected")
    _ = engine.handle(jsonRequest("DELETE", "/api/rooms/\(waitingCode)", token: waitingToken))

    // --- multipart upload from host (body stored on disk by the server) ---
    let pngBytes = try Data(contentsOf: root.appendingPathComponent("web/index.html"))
    let noteContent = "صورت‌جلسه تیم\nخط دوم"
    let htmlContent = "<h1>hello</h1><script>window.x=1</script>"
    let uploadBoundary = "----DropFileUploadBoundary"
    let uploadBody = makeMultipartBody(boundary: uploadBoundary, parts: [
        (name: "files", filename: "تصویر تست.png", content: pngBytes),
        (name: "files", filename: "یادداشت-جلسه.txt", content: Data(noteContent.utf8)),
        (name: "files", filename: "page.html", content: Data(htmlContent.utf8))
    ])
    let uploadBodyURL = root.appendingPathComponent("upload-body.bin")
    try uploadBody.write(to: uploadBodyURL)
    let hostUploadReq = DropFileHTTPRequest(
        method: "POST",
        target: "/api/rooms/\(code)/files",
        headers: [
            "Authorization": "Bearer \(hostToken)",
            "Content-Type": "multipart/form-data; boundary=\(uploadBoundary)",
            "Content-Length": "\(uploadBody.count)"
        ],
        bodyFile: uploadBodyURL
    )
    let uploadRes = engine.handle(hostUploadReq)
    let uploadObj = jsonObject(uploadRes)
    let uploadedItems = uploadObj["items"] as? [[String: Any]] ?? []
    check(uploadRes.status == 201 && uploadedItems.count == 3, "host upload 3 files")
    check(uploadedItems.first?["name"] as? String == "تصویر تست.png", "uploaded UTF-8 name")
    check(uploadedItems.first?["category"] as? String == "image" && uploadedItems.first?["previewKind"] as? String == "image", "png categorized")
    check((uploadedItems.first?["downloadUrl"] as? String)?.contains("token=\(hostToken)") == true, "downloadUrl carries caller token")
    check((uploadedItems.last?["name"] as? String) == "page.html", "html name kept")
    check(uploadedItems.last?["previewUrl"] == nil && uploadedItems.last?["previewKind"] is NSNull, "html has no preview")
    check(uploadObj["peerOnline"] as? Bool == true, "peerOnline true for host")
    let guestFileEvent = guestSocket.lastPayload("item:new") as? [String: Any]
    check((guestFileEvent?["downloadUrl"] as? String)?.contains("token=\(guestToken)") == true, "guest item:new uses guest token")

    // --- upload from guest (body in memory, engine writes a temp file) ---
    let guestBoundary = "----GuestBoundary"
    let guestBody = makeMultipartBody(boundary: guestBoundary, parts: [
        (name: "files", filename: "از-گوشی.txt", content: Data("یادداشت مهمان".utf8))
    ])
    let guestUpload = engine.handle(DropFileHTTPRequest(
        method: "POST",
        target: "/api/rooms/\(code)/files",
        headers: ["Authorization": "Bearer \(guestToken)", "Content-Type": "multipart/form-data; boundary=\(guestBoundary)"],
        body: guestBody
    ))
    let guestItems = jsonObject(guestUpload)["items"] as? [[String: Any]] ?? []
    check(guestUpload.status == 201 && guestItems.count == 1, "guest upload works")
    check((guestItems.first?["from"] as? [String: Any])?["role"] as? String == "guest", "guest upload attribution")
    check((guestItems.first?["downloadUrl"] as? String)?.contains("token=\(guestToken)") == true, "guest upload url has guest token")

    // No file parts → NO_FILE.
    let emptyMultipart = makeMultipartBody(boundary: guestBoundary, parts: [(name: "other", filename: nil, content: Data("x".utf8))])
    let noFile = engine.handle(DropFileHTTPRequest(
        method: "POST",
        target: "/api/rooms/\(code)/files",
        headers: ["Authorization": "Bearer \(guestToken)", "Content-Type": "multipart/form-data; boundary=\(guestBoundary)"],
        body: emptyMultipart
    ))
    check(noFile.status == 400 && (jsonObject(noFile)["code"] as? String) == "NO_FILE", "no files rejected")

    // Two texts as well → 6 items in total.
    _ = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/text", body: ["text": "اول"], token: hostToken))
    _ = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/text", body: ["text": "دوم"], token: guestToken))
    let state = jsonObject(engine.handle(jsonRequest("GET", "/api/rooms/\(code)", token: guestToken)))
    let items = state["items"] as? [[String: Any]] ?? []
    check(items.count == 6, "6 items in room state")
    check(items.filter { ($0["kind"] as? String) == "text" }.count == 2, "2 texts")
    check(items.filter { ($0["kind"] as? String) == "file" }.count == 4, "4 files")

    // --- download / preview ---
    let txtItem = uploadedItems.first { ($0["name"] as? String) == "یادداشت-جلسه.txt" } ?? [:]
    let txtId = txtItem["id"] as? String ?? ""
    let download = engine.handle(jsonRequest("GET", "/api/rooms/\(code)/files/\(txtId)/download?token=\(guestToken)"))
    check(download.status == 200 && download.fileURL != nil, "download returns file")
    check((download.headers["Content-Disposition"] ?? "").contains("filename*=UTF-8''"), "download attachment header")
    check(download.headers["Cache-Control"]?.contains("no-store") == true, "download no-store")
    if let url = download.fileURL {
        check((try? Data(contentsOf: url)) == Data(noteContent.utf8), "downloaded bytes equal uploaded bytes")
    } else {
        check(false, "downloaded bytes equal uploaded bytes")
    }
    let preview = engine.handle(jsonRequest("GET", "/api/rooms/\(code)/files/\(txtId)/preview?token=\(guestToken)"))
    check(preview.status == 200 && preview.headers["Content-Type"]?.hasPrefix("text/plain") == true, "text preview inline")
    check(preview.headers["Content-Disposition"] == nil, "preview has no attachment header")
    check(preview.headers["X-Content-Type-Options"] == "nosniff", "preview nosniff")
    let htmlItem = uploadedItems.first { ($0["name"] as? String) == "page.html" } ?? [:]
    let htmlId = htmlItem["id"] as? String ?? ""
    let htmlPreview = engine.handle(jsonRequest("GET", "/api/rooms/\(code)/files/\(htmlId)/preview?token=\(guestToken)"))
    check(htmlPreview.status == 415 && (jsonObject(htmlPreview)["code"] as? String) == "NOT_PREVIEWABLE", "html preview rejected")
    let noAuthDownload = engine.handle(jsonRequest("GET", "/api/rooms/\(code)/files/\(txtId)/download"))
    check(noAuthDownload.status == 401, "download without token 401")
    let missingFile = engine.handle(jsonRequest("GET", "/api/rooms/\(code)/files/nope/download?token=\(guestToken)"))
    check(missingFile.status == 404 && (jsonObject(missingFile)["code"] as? String) == "FILE_NOT_FOUND", "missing file 404")

    // --- closing the room from the guest ---
    let roomDir = engine.store.config.uploadsDir.appendingPathComponent(code)
    check(FileManager.default.fileExists(atPath: roomDir.path), "room dir exists before close")
    let deleteRes = engine.handle(jsonRequest("DELETE", "/api/rooms/\(code)", token: guestToken))
    check(deleteRes.status == 200 && (jsonObject(deleteRes)["ok"] as? Bool) == true, "guest can close room")
    check(hostSocket.eventPayloads("room:closed").count == 1, "host socket receives room:closed")
    check(guestSocket.eventPayloads("room:closed").count == 1, "guest socket receives room:closed")
    check(hostSocket.closed && guestSocket.closed, "sockets closed on room close")
    check(!FileManager.default.fileExists(atPath: roomDir.path), "room files deleted on close")
    let afterClose = engine.handle(jsonRequest("GET", "/api/rooms/\(code)/public"))
    check(afterClose.status == 404, "closed room 404")
    engine.socketClosed(guestSocket.session.sid) // idempotent

    // --- expiry via janitor ---
    let (shortEngine, shortRoot) = makeEngine(roomTtlMs: 700)
    defer { try? FileManager.default.removeItem(at: shortRoot) }
    let expCreated = jsonObject(shortEngine.handle(jsonRequest("POST", "/api/rooms", body: ["name": "Temp"])))
    let expCode = (expCreated["room"] as? [String: Any])?["code"] as? String ?? ""
    let expToken = expCreated["hostToken"] as? String ?? ""
    let expSocket = FakeSocket(engine: shortEngine)
    shortEngine.socketReceived(expSocket.session.sid, text: "40{\"roomCode\":\"\(expCode)\",\"token\":\"\(expToken)\"}")
    shortEngine.runJanitor(now: azuNowMs() + 5000)
    check(shortEngine.store.getRoom(expCode) != nil, "connected room does not expire")
    shortEngine.socketClosed(expSocket.session.sid)
    check(expSocket.session.closed, "disconnected socket marked closed")
    shortEngine.runJanitor(now: azuNowMs() + 2000)
    check(shortEngine.store.getRoom(expCode) == nil, "idle room expires via janitor")
    check(!FileManager.default.fileExists(atPath: shortEngine.store.config.uploadsDir.appendingPathComponent(expCode).path), "expired room files removed")

    // --- socket ping / timeout ---
    let (pingEngine, pingRoot) = makeEngine()
    defer { try? FileManager.default.removeItem(at: pingRoot) }
    let pingSocket = FakeSocket(engine: pingEngine)
    let before = pingSocket.sent.count
    pingEngine.tickSockets(now: azuNowMs() + DropFileSocketIO.pingIntervalMs + 10)
    check(pingSocket.sent.count > before && pingSocket.sent.last == "2", "server sends Engine.IO ping")
    pingEngine.socketReceived(pingSocket.session.sid, text: "3")
    pingEngine.tickSockets(now: azuNowMs() + DropFileSocketIO.pingIntervalMs * 3)
    check(pingSocket.closed, "silent socket is closed after timeout")
}
