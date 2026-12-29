// dropFile Host — engine tests part 1: health/info/static, room creation, auth,
// pairing/lockout/regenerate, sockets, presence and text exchange.

import Foundation

func testEngineRoom() throws {
    let (engine, root) = makeEngine()
    defer { try? FileManager.default.removeItem(at: root) }

    // --- health / info / static ---
    let health = engine.handle(jsonRequest("GET", "/api/health"))
    check(health.status == 200 && (jsonObject(health)["ok"] as? Bool) == true, "health ok")
    let info = engine.handle(jsonRequest("GET", "/api/info"))
    let infoObj = jsonObject(info)
    check(info.status == 200 && (infoObj["port"] as? Int) == 3000, "info port")
    check((infoObj["recommendedBaseUrl"] as? String) == "http://192.168.1.5:3000", "info recommended base url")
    check((infoObj["limits"] as? [String: Any])?["maxFilesPerSend"] as? Int == 10, "info limits")
    check(info.headers["Content-Security-Policy"] != nil, "security headers present")

    let home = engine.handle(jsonRequest("GET", "/"))
    check(home.status == 200 && home.headers["Content-Type"]?.hasPrefix("text/html") == true, "index served")
    check(String(data: home.body ?? Data(), encoding: .utf8)?.contains("DropFile") == true, "index content")
    check(home.headers["Cache-Control"] == "no-cache", "index no-cache")
    let roomJs = engine.handle(jsonRequest("GET", "/js/room.js"))
    check(roomJs.status == 200 && roomJs.headers["Content-Type"]?.hasPrefix("text/javascript") == true, "js asset served")
    let sw = engine.handle(jsonRequest("GET", "/sw.js"))
    check(sw.status == 200 && sw.headers["Cache-Control"] == "no-cache", "sw.js no-cache")
    let spa = engine.handle(jsonRequest("GET", "/r/ABCD2345"))
    check(spa.status == 200 && String(data: spa.body ?? Data(), encoding: .utf8)?.contains("id=\"app\"") == true, "SPA fallback")
    let traversal = engine.handle(jsonRequest("GET", "/../../etc/passwd"))
    check(traversal.status == 200 && String(data: traversal.body ?? Data(), encoding: .utf8)?.contains("DropFile") == true, "path traversal falls back to index")
    let api404 = engine.handle(jsonRequest("GET", "/api/does-not-exist"))
    check(api404.status == 404 && (jsonObject(api404)["code"] as? String) == "NOT_FOUND", "unknown API 404")
    let api404En = engine.handle(jsonRequest("GET", "/api/does-not-exist", headers: ["Accept-Language": "en"]))
    check((jsonObject(api404En)["error"] as? String)?.contains("not found") == true, "unknown API 404 in English")

    // --- create room ---
    let created = engine.handle(jsonRequest("POST", "/api/rooms", body: ["name": "لپ‌تاپ علی"], headers: ["Host": "127.0.0.1:3000"]))
    check(created.status == 201, "create room 201")
    let createdObj = jsonObject(created)
    let roomObj = createdObj["room"] as? [String: Any] ?? [:]
    let code = roomObj["code"] as? String ?? ""
    let hostToken = createdObj["hostToken"] as? String ?? ""
    let pairingCode = createdObj["pairingCode"] as? String ?? ""
    check(DropFileUtil.isValidRoomCode(code), "room code valid")
    check(hostToken.count >= 24, "host token returned")
    check((createdObj["joinUrl"] as? String) == "http://192.168.1.5:3000/r/\(code)", "joinUrl uses LAN address for localhost requests")
    check((createdObj["qrDataUrl"] as? String)?.hasPrefix("data:image/png;base64,") == true, "qr data url generated")
    check(pairingCode.count == 6, "pairing code returned")
    check((createdObj["role"] as? String) == "host", "host role")
    check((roomObj["host"] as? [String: Any])?["name"] as? String == "لپ‌تاپ علی", "host name")

    // LAN Host header is reused.
    let createdLan = engine.handle(jsonRequest("POST", "/api/rooms", body: ["name": "Mac"], headers: ["Host": "10.0.0.9:3000"]))
    check((jsonObject(createdLan)["joinUrl"] as? String)?.hasPrefix("http://10.0.0.9:3000/r/") == true, "LAN host header reused")
    let lanCode = (jsonObject(createdLan)["room"] as? [String: Any])?["code"] as? String ?? ""
    _ = engine.handle(jsonRequest("DELETE", "/api/rooms/\(lanCode)", token: jsonObject(createdLan)["hostToken"] as? String))

    // Default names localized.
    let createdEn = engine.handle(jsonRequest("POST", "/api/rooms", body: [:], headers: ["X-Lang": "en"]))
    let createdEnObj = jsonObject(createdEn)
    let enHost = ((createdEnObj["room"] as? [String: Any])?["host"] as? [String: Any])?["name"] as? String
    check(enHost == "Host", "English default host name")
    let enCode = (createdEnObj["room"] as? [String: Any])?["code"] as? String ?? ""
    _ = engine.handle(jsonRequest("DELETE", "/api/rooms/\(enCode)", token: createdEnObj["hostToken"] as? String))

    // --- public info & auth ---
    let publicInfo = engine.handle(jsonRequest("GET", "/api/rooms/\(code)/public"))
    let publicObj = jsonObject(publicInfo)
    check(publicInfo.status == 200 && publicObj["code"] as? String == code, "public join info")
    check(publicObj["pairingCode"] == nil && publicObj["joinUrl"] == nil && publicObj["hostToken"] == nil, "public info hides secrets")
    let noToken = engine.handle(jsonRequest("GET", "/api/rooms/\(code)"))
    check(noToken.status == 401 && (jsonObject(noToken)["code"] as? String) == "UNAUTHORIZED", "room state needs token")
    let wrongToken = engine.handle(jsonRequest("GET", "/api/rooms/\(code)", token: "nope"))
    check(wrongToken.status == 401, "wrong token rejected")
    let hostState = engine.handle(jsonRequest("GET", "/api/rooms/\(code)", token: hostToken))
    let hostStateObj = jsonObject(hostState)
    check(hostState.status == 200 && hostStateObj["role"] as? String == "host", "host state ok")
    check(hostStateObj["pairingCode"] as? String == pairingCode, "host sees pairing code")
    let queryAuth = engine.handle(jsonRequest("GET", "/api/rooms/\(code)?token=\(hostToken)"))
    check(queryAuth.status == 200, "query token auth")
    let legacyHeader = engine.handle(jsonRequest("GET", "/api/rooms/\(code)", headers: ["x-receiver-token": hostToken]))
    check(legacyHeader.status == 401, "legacy header rejected")
    let missing = engine.handle(jsonRequest("GET", "/api/rooms/ZZZZZZZZ/public"))
    check(missing.status == 404 && (jsonObject(missing)["code"] as? String) == "ROOM_NOT_FOUND", "missing room 404")
    let missingEn = engine.handle(jsonRequest("GET", "/api/rooms/ZZZZZZZZ/public", headers: ["Accept-Language": "en"]))
    check((jsonObject(missingEn)["error"] as? String)?.contains("Room not found") == true, "missing room English message")

    // --- not paired yet ---
    let textBefore = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/text", body: ["text": "hi"], token: hostToken))
    check(textBefore.status == 409 && (jsonObject(textBefore)["code"] as? String) == "NOT_PAIRED", "text before pairing is rejected")

    // --- pairing: wrong code (fa + en), regenerate, lockout ---
    let parsedPairing = Int(pairingCode) ?? 0
    var wrongValue = String((parsedPairing + 1) % 1_000_000)
    while wrongValue.count < 6 { wrongValue = "0" + wrongValue }
    if wrongValue == pairingCode { wrongValue = "000000" }
    let wrong = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/pair", body: ["code": wrongValue, "name": "iPhone"]))
    let wrongObj = jsonObject(wrong)
    check(wrong.status == 400 && wrongObj["code"] as? String == "INVALID_CODE", "wrong code 400")
    check((wrongObj["attemptsLeft"] as? Int) == 4, "attemptsLeft 4")
    check((wrongObj["error"] as? String)?.contains("incorrect") == true, "wrong code message en (default)")
    let wrongFa = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/pair", body: ["code": wrongValue, "name": "iPhone"], headers: ["X-Lang": "fa"]))
    check((jsonObject(wrongFa)["error"] as? String)?.contains("نادرست") == true, "wrong code message fa")
    let wrongEn = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/pair", body: ["code": wrongValue, "name": "iPhone"], headers: ["X-Lang": "en"]))
    check((jsonObject(wrongEn)["error"] as? String)?.contains("incorrect") == true, "wrong code message en")

    let regenGuest = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/regenerate-code", token: hostToken))
    check(regenGuest.status == 200, "host regenerates code")
    let newPairing = jsonObject(regenGuest)["pairingCode"] as? String ?? ""
    check(newPairing.count == 6 && newPairing != pairingCode, "new pairing code differs")

    for _ in 0..<5 {
        _ = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/pair", body: ["code": wrongValue, "name": "iPhone"]))
    }
    let locked = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/pair", body: ["code": newPairing, "name": "iPhone"]))
    let lockedObj = jsonObject(locked)
    check(locked.status == 429 && lockedObj["code"] as? String == "PAIR_LOCKED", "lockout after 5 attempts")
    check((lockedObj["retryAfter"] as? Int) ?? 0 > 0, "lockout retryAfter present")
    let regenUnlock = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/regenerate-code", token: hostToken))
    let pairing2 = jsonObject(regenUnlock)["pairingCode"] as? String ?? ""
    check(regenUnlock.status == 200 && pairing2 != newPairing, "regenerate resets lock")

    // --- host socket while waiting ---
    let hostSocket = FakeSocket(engine: engine)
    check(hostSocket.sent.first?.hasPrefix("0{") == true, "engine.io open packet sent first")
    engine.socketReceived(hostSocket.session.sid, text: "40{\"roomCode\":\"\(code)\",\"token\":\"\(hostToken)\"}")
    check(hostSocket.sent.contains { $0.hasPrefix("40{") }, "socket.io connect ack")
    let hostSnapshot = hostSocket.lastPayload("room:snapshot") as? [String: Any]
    check(hostSnapshot?["pairingCode"] as? String == pairing2, "host snapshot includes pairingCode")
    check(hostSnapshot?["joinUrl"] as? String == "http://192.168.1.5:3000/r/\(code)", "host snapshot joinUrl")

    let badSocket = FakeSocket(engine: engine)
    engine.socketReceived(badSocket.session.sid, text: "40{\"roomCode\":\"\(code)\",\"token\":\"bad\"}")
    check(badSocket.sent.contains { $0.hasPrefix("44{\"message\":\"UNAUTHORIZED\"") }, "socket unauthorized error")
    check(badSocket.closed, "bad socket closed")
    let missingSocket = FakeSocket(engine: engine)
    engine.socketReceived(missingSocket.session.sid, text: "40{\"roomCode\":\"ZZZZZZZZ\",\"token\":\"x\"}")
    check(missingSocket.sent.contains { $0.hasPrefix("44{\"message\":\"ROOM_NOT_FOUND\"") }, "socket room not found error")

    // --- pairing guest ---
    let paired = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/pair", body: ["code": pairing2, "name": "آیفون", "type": "iPhone"], headers: ["Host": "192.168.1.5:3000"]))
    let pairedObj = jsonObject(paired)
    let guestToken = pairedObj["guestToken"] as? String ?? ""
    check(paired.status == 200 && guestToken.count >= 24, "pairing succeeds with guestToken")
    check(pairedObj["role"] as? String == "guest", "guest role")
    check(pairedObj["pairingCode"] == nil, "guest state has no pairingCode")
    check((pairedObj["room"] as? [String: Any])?["status"] as? String == "paired", "room status paired")
    let pairedEvent = hostSocket.lastPayload("room:paired") as? [String: Any]
    check(pairedEvent != nil, "host receives room:paired")
    check(((pairedEvent?["peer"] as? [String: Any])?["name"] as? String) == "آیفون", "room:paired has peer info")
    let hostStateAfterPair = jsonObject(engine.handle(jsonRequest("GET", "/api/rooms/\(code)", token: hostToken)))
    check(hostStateAfterPair["pairingCode"] is NSNull, "pairingCode hidden after pairing")
    let pairAgain = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/pair", body: ["code": pairing2, "name": "x"]))
    check(pairAgain.status == 409 && (jsonObject(pairAgain)["code"] as? String) == "ALREADY_PAIRED", "second pair rejected")
    let regenGuestAfter = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/regenerate-code", token: guestToken))
    check(regenGuestAfter.status == 403 && (jsonObject(regenGuestAfter)["code"] as? String) == "FORBIDDEN", "guest cannot regenerate code")
    let regenHostAfter = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/regenerate-code", token: hostToken))
    check(regenHostAfter.status == 409 && (jsonObject(regenHostAfter)["code"] as? String) == "ALREADY_PAIRED", "regenerate rejected after pairing")

    // --- guest socket: snapshot + presence ---
    let guestSocket = FakeSocket(engine: engine)
    engine.socketReceived(guestSocket.session.sid, text: "40{\"roomCode\":\"\(code)\",\"token\":\"\(guestToken)\"}")
    let guestSnapshot = guestSocket.lastPayload("room:snapshot") as? [String: Any]
    check(guestSnapshot?["role"] as? String == "guest", "guest snapshot role")
    check(guestSnapshot?["pairingCode"] == nil, "guest snapshot has no pairingCode")
    let presence = hostSocket.eventPayloads("peer:presence").compactMap { $0.count > 1 ? $0[1] as? [String: Any] : nil }
    check(presence.contains { ($0["role"] as? String) == "guest" && ($0["online"] as? Bool) == true }, "host sees guest online")
    // The guest learns that the host is online from its snapshot (room.host.online).
    let guestSnapshotHost = (guestSnapshot?["room"] as? [String: Any])?["host"] as? [String: Any]
    check(guestSnapshotHost?["online"] as? Bool == true, "guest sees host online in snapshot")

    // --- text from both sides ---
    let message = "سلام سارا! 👋\nخط دوم"
    let textRes = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/text", body: ["text": message], token: hostToken))
    let textObj = jsonObject(textRes)
    check(textRes.status == 201, "host text 201")
    check((textObj["item"] as? [String: Any])?["text"] as? String == message, "text item echo")
    check(((textObj["item"] as? [String: Any])?["from"] as? [String: Any])?["role"] as? String == "host", "text from host")
    check(((textObj["item"] as? [String: Any])?["from"] as? [String: Any])?["name"] as? String == "لپ‌تاپ علی", "text from name")
    let guestIncoming = guestSocket.lastPayload("item:new") as? [String: Any]
    check(guestIncoming?["kind"] as? String == "text" && guestIncoming?["text"] as? String == message, "guest receives item:new text")
    check(guestIncoming?["downloadUrl"] == nil, "text item has no downloadUrl")

    let reply = "سلام علی!"
    let replyRes = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/text", body: ["text": reply], token: guestToken))
    check(replyRes.status == 201, "guest text 201")
    let hostIncoming = hostSocket.lastPayload("item:new") as? [String: Any]
    check(hostIncoming?["text"] as? String == reply, "host receives guest text")
    check((hostIncoming?["from"] as? [String: Any])?["role"] as? String == "guest", "guest text attribution")

    let emptyText = engine.handle(jsonRequest("POST", "/api/rooms/\(code)/text", body: ["text": "   "], token: guestToken))
    check(emptyText.status == 400 && (jsonObject(emptyText)["code"] as? String) == "EMPTY_TEXT", "empty text rejected")
    let badJson = engine.handle(DropFileHTTPRequest(method: "POST", target: "/api/rooms/\(code)/text", headers: ["Authorization": "Bearer \(guestToken)", "Content-Type": "application/json"], body: Data("{\"text\": ".utf8)))
    check(badJson.status == 400 && (jsonObject(badJson)["code"] as? String) == "BAD_JSON", "bad json rejected")

    // Disconnecting the guest notifies the host.
    engine.socketClosed(guestSocket.session.sid)
    let presenceOff = hostSocket.eventPayloads("peer:presence").compactMap { $0.count > 1 ? $0[1] as? [String: Any] : nil }
    check(presenceOff.contains { ($0["role"] as? String) == "guest" && ($0["online"] as? Bool) == false }, "host sees guest offline after disconnect")
}
