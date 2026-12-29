// dropFile Host (Android) — engine tests part 1: health/info/static, room creation,
// auth, pairing/lockout/regenerate, sockets, presence and text exchange
// (ported from ios/tests/test_engine_room.swift).

package app.dropfile.host.core

import org.junit.Test

@Suppress("UNCHECKED_CAST")
class EngineRoomTest {
    @Test
    fun engineRoom() {
        val test = makeEngine()
        try {
            val engine = test.engine

            // --- health / info / static ---
            val health = engine.handle(jsonRequest("GET", "/api/health"))
            check(health.status == 200 && jsonObject(health)["ok"].asBool() == true, "health ok")
            val info = engine.handle(jsonRequest("GET", "/api/info"))
            val infoObj = jsonObject(info)
            check(info.status == 200 && infoObj["port"].asInt() == 3000, "info port")
            check(infoObj["recommendedBaseUrl"].asString() == "http://192.168.1.5:3000", "info recommended base url")
            check(infoObj["limits"].asMap()["maxFilesPerSend"].asInt() == 10, "info limits")
            check(info.headers["Content-Security-Policy"] != null, "security headers present")

            val home = engine.handle(jsonRequest("GET", "/"))
            check(home.status == 200 && home.headers["Content-Type"]?.startsWith("text/html") == true, "index served")
            check(String(home.body ?: ByteArray(0), Charsets.UTF_8).contains("DropFile"), "index content")
            check(home.headers["Cache-Control"] == "no-cache", "index no-cache")
            val roomJs = engine.handle(jsonRequest("GET", "/js/room.js"))
            check(roomJs.status == 200 && roomJs.headers["Content-Type"]?.startsWith("text/javascript") == true, "js asset served")
            val sw = engine.handle(jsonRequest("GET", "/sw.js"))
            check(sw.status == 200 && sw.headers["Cache-Control"] == "no-cache", "sw.js no-cache")
            val spa = engine.handle(jsonRequest("GET", "/r/ABCD2345"))
            check(spa.status == 200 && String(spa.body ?: ByteArray(0), Charsets.UTF_8).contains("id=\"app\""), "SPA fallback")
            val traversal = engine.handle(jsonRequest("GET", "/../../etc/passwd"))
            check(traversal.status == 200 && String(traversal.body ?: ByteArray(0), Charsets.UTF_8).contains("DropFile"), "path traversal falls back to index")
            val api404 = engine.handle(jsonRequest("GET", "/api/does-not-exist"))
            check(api404.status == 404 && jsonObject(api404)["code"].asString() == "NOT_FOUND", "unknown API 404")
            val api404En = engine.handle(jsonRequest("GET", "/api/does-not-exist", headers = mapOf("Accept-Language" to "en")))
            check(jsonObject(api404En)["error"].asString()?.contains("not found") == true, "unknown API 404 in English")

            // --- create room ---
            val created = engine.handle(jsonRequest("POST", "/api/rooms", body = mapOf("name" to "لپ‌تاپ علی"), headers = mapOf("Host" to "127.0.0.1:3000")))
            check(created.status == 201, "create room 201")
            val createdObj = jsonObject(created)
            val roomObj = createdObj["room"].asMap()
            val code = roomObj["code"].asString() ?: ""
            val hostToken = createdObj["hostToken"].asString() ?: ""
            val pairingCode = createdObj["pairingCode"].asString() ?: ""
            check(DropFileUtil.isValidRoomCode(code), "room code valid")
            check(hostToken.length >= 24, "host token returned")
            check(createdObj["joinUrl"].asString() == "http://192.168.1.5:3000/r/$code", "joinUrl uses LAN address for localhost requests")
            check(createdObj["qrDataUrl"].asString()?.startsWith("data:image/png;base64,") == true, "qr data url generated")
            check(pairingCode.length == 6, "pairing code returned")
            check(createdObj["role"].asString() == "host", "host role")
            check(roomObj["host"].asMap()["name"].asString() == "لپ‌تاپ علی", "host name")

            // LAN Host header is reused.
            val createdLan = engine.handle(jsonRequest("POST", "/api/rooms", body = mapOf("name" to "Mac"), headers = mapOf("Host" to "10.0.0.9:3000")))
            check(jsonObject(createdLan)["joinUrl"].asString()?.startsWith("http://10.0.0.9:3000/r/") == true, "LAN host header reused")
            val lanCode = jsonObject(createdLan)["room"].asMap()["code"].asString() ?: ""
            engine.handle(jsonRequest("DELETE", "/api/rooms/$lanCode", token = jsonObject(createdLan)["hostToken"].asString()))

            // Default names localized.
            val createdEn = engine.handle(jsonRequest("POST", "/api/rooms", body = emptyMap(), headers = mapOf("X-Lang" to "en")))
            val createdEnObj = jsonObject(createdEn)
            val enHost = createdEnObj["room"].asMap()["host"].asMap()["name"].asString()
            check(enHost == "Host", "English default host name")
            val enCode = createdEnObj["room"].asMap()["code"].asString() ?: ""
            engine.handle(jsonRequest("DELETE", "/api/rooms/$enCode", token = createdEnObj["hostToken"].asString()))

            // --- public info & auth ---
            val publicInfo = engine.handle(jsonRequest("GET", "/api/rooms/$code/public"))
            val publicObj = jsonObject(publicInfo)
            check(publicInfo.status == 200 && publicObj["code"].asString() == code, "public join info")
            check(
                !publicObj.containsKey("pairingCode") && !publicObj.containsKey("joinUrl") && !publicObj.containsKey("hostToken") &&
                    !publicObj.containsKey("qrDataUrl") && !publicObj.containsKey("localOnly"),
                "public info hides secrets"
            )
            val noToken = engine.handle(jsonRequest("GET", "/api/rooms/$code"))
            check(noToken.status == 401 && jsonObject(noToken)["code"].asString() == "UNAUTHORIZED", "room state needs token")
            val wrongToken = engine.handle(jsonRequest("GET", "/api/rooms/$code", token = "nope"))
            check(wrongToken.status == 401, "wrong token rejected")
            val hostState = engine.handle(jsonRequest("GET", "/api/rooms/$code", token = hostToken))
            val hostStateObj = jsonObject(hostState)
            check(hostState.status == 200 && hostStateObj["role"].asString() == "host", "host state ok")
            check(hostStateObj["pairingCode"].asString() == pairingCode, "host sees pairing code")
            val queryAuth = engine.handle(jsonRequest("GET", "/api/rooms/$code?token=$hostToken"))
            check(queryAuth.status == 200, "query token auth")
            val legacyHeader = engine.handle(jsonRequest("GET", "/api/rooms/$code", headers = mapOf("x-receiver-token" to hostToken)))
            check(legacyHeader.status == 401, "legacy header rejected")
            val missing = engine.handle(jsonRequest("GET", "/api/rooms/ZZZZZZZZ/public"))
            check(missing.status == 404 && jsonObject(missing)["code"].asString() == "ROOM_NOT_FOUND", "missing room 404")
            val missingEn = engine.handle(jsonRequest("GET", "/api/rooms/ZZZZZZZZ/public", headers = mapOf("Accept-Language" to "en")))
            check(jsonObject(missingEn)["error"].asString()?.contains("Room not found") == true, "missing room English message")

            // --- not paired yet ---
            val textBefore = engine.handle(jsonRequest("POST", "/api/rooms/$code/text", body = mapOf("text" to "hi"), token = hostToken))
            check(textBefore.status == 409 && jsonObject(textBefore)["code"].asString() == "NOT_PAIRED", "text before pairing is rejected")

            // --- pairing: wrong code (fa + en), regenerate, lockout ---
            val parsedPairing = pairingCode.toIntOrNull() ?: 0
            var wrongValue = ((parsedPairing + 1) % 1_000_000).toString()
            while (wrongValue.length < 6) wrongValue = "0$wrongValue"
            if (wrongValue == pairingCode) wrongValue = "000000"
            val wrong = engine.handle(jsonRequest("POST", "/api/rooms/$code/pair", body = mapOf("code" to wrongValue, "name" to "iPhone")))
            val wrongObj = jsonObject(wrong)
            check(wrong.status == 400 && wrongObj["code"].asString() == "INVALID_CODE", "wrong code 400")
            check(wrongObj["attemptsLeft"].asInt() == 4, "attemptsLeft 4")
            check(wrongObj["error"].asString()?.contains("incorrect") == true, "wrong code message en (default)")
            val wrongFa = engine.handle(jsonRequest("POST", "/api/rooms/$code/pair", body = mapOf("code" to wrongValue, "name" to "iPhone"), headers = mapOf("X-Lang" to "fa")))
            check(jsonObject(wrongFa)["error"].asString()?.contains("نادرست") == true, "wrong code message fa")
            val wrongEn = engine.handle(jsonRequest("POST", "/api/rooms/$code/pair", body = mapOf("code" to wrongValue, "name" to "iPhone"), headers = mapOf("X-Lang" to "en")))
            check(jsonObject(wrongEn)["error"].asString()?.contains("incorrect") == true, "wrong code message en")

            val regenGuest = engine.handle(jsonRequest("POST", "/api/rooms/$code/regenerate-code", token = hostToken))
            check(regenGuest.status == 200, "host regenerates code")
            val newPairing = jsonObject(regenGuest)["pairingCode"].asString() ?: ""
            check(newPairing.length == 6 && newPairing != pairingCode, "new pairing code differs")

            repeat(5) {
                engine.handle(jsonRequest("POST", "/api/rooms/$code/pair", body = mapOf("code" to wrongValue, "name" to "iPhone")))
            }
            val locked = engine.handle(jsonRequest("POST", "/api/rooms/$code/pair", body = mapOf("code" to newPairing, "name" to "iPhone")))
            val lockedObj = jsonObject(locked)
            check(locked.status == 429 && lockedObj["code"].asString() == "PAIR_LOCKED", "lockout after 5 attempts")
            check((lockedObj["retryAfter"].asInt() ?: 0) > 0, "lockout retryAfter present")
            val regenUnlock = engine.handle(jsonRequest("POST", "/api/rooms/$code/regenerate-code", token = hostToken))
            val pairing2 = jsonObject(regenUnlock)["pairingCode"].asString() ?: ""
            check(regenUnlock.status == 200 && pairing2 != newPairing, "regenerate resets lock")

            // --- host socket while waiting ---
            val hostSocket = FakeSocket(engine)
            check(hostSocket.sent.firstOrNull()?.startsWith("0{") == true, "engine.io open packet sent first")
            engine.socketReceived(hostSocket.session.sid, "40{\"roomCode\":\"$code\",\"token\":\"$hostToken\"}")
            check(hostSocket.sent.any { it.startsWith("40{") }, "socket.io connect ack")
            val hostSnapshot = hostSocket.lastPayload("room:snapshot").asMap()
            check(hostSnapshot["pairingCode"].asString() == pairing2, "host snapshot includes pairingCode")
            check(hostSnapshot["joinUrl"].asString() == "http://192.168.1.5:3000/r/$code", "host snapshot joinUrl")

            val badSocket = FakeSocket(engine)
            engine.socketReceived(badSocket.session.sid, "40{\"roomCode\":\"$code\",\"token\":\"bad\"}")
            check(badSocket.sent.any { it.startsWith("44{\"message\":\"UNAUTHORIZED\"") }, "socket unauthorized error")
            check(badSocket.closed, "bad socket closed")
            val missingSocket = FakeSocket(engine)
            engine.socketReceived(missingSocket.session.sid, "40{\"roomCode\":\"ZZZZZZZZ\",\"token\":\"x\"}")
            check(missingSocket.sent.any { it.startsWith("44{\"message\":\"ROOM_NOT_FOUND\"") }, "socket room not found error")

            // --- pairing guest ---
            val paired = engine.handle(
                jsonRequest(
                    "POST", "/api/rooms/$code/pair",
                    body = mapOf("code" to pairing2, "name" to "آیفون", "type" to "iPhone"),
                    headers = mapOf("Host" to "192.168.1.5:3000")
                )
            )
            val pairedObj = jsonObject(paired)
            val guestToken = pairedObj["guestToken"].asString() ?: ""
            check(paired.status == 200 && guestToken.length >= 24, "pairing succeeds with guestToken")
            check(pairedObj["role"].asString() == "guest", "guest role")
            check(!pairedObj.containsKey("pairingCode"), "guest state has no pairingCode")
            check(pairedObj["room"].asMap()["status"].asString() == "paired", "room status paired")
            val pairedEvent = hostSocket.lastPayload("room:paired").asMap()
            check(pairedEvent.isNotEmpty(), "host receives room:paired")
            check(pairedEvent["peer"].asMap()["name"].asString() == "آیفون", "room:paired has peer info")
            val hostStateAfterPair = jsonObject(engine.handle(jsonRequest("GET", "/api/rooms/$code", token = hostToken)))
            check(hostStateAfterPair.containsKey("pairingCode") && hostStateAfterPair["pairingCode"] == null, "pairingCode hidden after pairing")
            val pairAgain = engine.handle(jsonRequest("POST", "/api/rooms/$code/pair", body = mapOf("code" to pairing2, "name" to "x")))
            check(pairAgain.status == 409 && jsonObject(pairAgain)["code"].asString() == "ALREADY_PAIRED", "second pair rejected")
            val regenGuestAfter = engine.handle(jsonRequest("POST", "/api/rooms/$code/regenerate-code", token = guestToken))
            check(regenGuestAfter.status == 403 && jsonObject(regenGuestAfter)["code"].asString() == "FORBIDDEN", "guest cannot regenerate code")
            val regenHostAfter = engine.handle(jsonRequest("POST", "/api/rooms/$code/regenerate-code", token = hostToken))
            check(regenHostAfter.status == 409 && jsonObject(regenHostAfter)["code"].asString() == "ALREADY_PAIRED", "regenerate rejected after pairing")

            // --- guest socket: snapshot + presence ---
            val guestSocket = FakeSocket(engine)
            engine.socketReceived(guestSocket.session.sid, "40{\"roomCode\":\"$code\",\"token\":\"$guestToken\"}")
            val guestSnapshot = guestSocket.lastPayload("room:snapshot").asMap()
            check(guestSnapshot["role"].asString() == "guest", "guest snapshot role")
            check(!guestSnapshot.containsKey("pairingCode"), "guest snapshot has no pairingCode")
            val presence = hostSocket.eventPayloads("peer:presence").mapNotNull { it.getOrNull(1) as? Map<String, Any?> }
            check(presence.any { it["role"].asString() == "guest" && it["online"].asBool() == true }, "host sees guest online")
            // The guest learns that the host is online from its snapshot (room.host.online).
            val guestSnapshotHost = guestSnapshot["room"].asMap()["host"].asMap()
            check(guestSnapshotHost["online"].asBool() == true, "guest sees host online in snapshot")

            // --- text from both sides ---
            val message = "سلام سارا! 👋\nخط دوم"
            val textRes = engine.handle(jsonRequest("POST", "/api/rooms/$code/text", body = mapOf("text" to message), token = hostToken))
            val textObj = jsonObject(textRes)
            check(textRes.status == 201, "host text 201")
            check(textObj["item"].asMap()["text"].asString() == message, "text item echo")
            check(textObj["item"].asMap()["from"].asMap()["role"].asString() == "host", "text from host")
            check(textObj["item"].asMap()["from"].asMap()["name"].asString() == "لپ‌تاپ علی", "text from name")
            val guestIncoming = guestSocket.lastPayload("item:new").asMap()
            check(guestIncoming["kind"].asString() == "text" && guestIncoming["text"].asString() == message, "guest receives item:new text")
            check(!guestIncoming.containsKey("downloadUrl"), "text item has no downloadUrl")

            val reply = "سلام علی!"
            val replyRes = engine.handle(jsonRequest("POST", "/api/rooms/$code/text", body = mapOf("text" to reply), token = guestToken))
            check(replyRes.status == 201, "guest text 201")
            val hostIncoming = hostSocket.lastPayload("item:new").asMap()
            check(hostIncoming["text"].asString() == reply, "host receives guest text")
            check(hostIncoming["from"].asMap()["role"].asString() == "guest", "guest text attribution")

            val emptyText = engine.handle(jsonRequest("POST", "/api/rooms/$code/text", body = mapOf("text" to "   "), token = guestToken))
            check(emptyText.status == 400 && jsonObject(emptyText)["code"].asString() == "EMPTY_TEXT", "empty text rejected")
            val badJson = engine.handle(
                DropFileHttpRequest(
                    method = "POST",
                    target = "/api/rooms/$code/text",
                    headers = mapOf("Authorization" to "Bearer $guestToken", "Content-Type" to "application/json"),
                    body = "{\"text\": ".toByteArray(Charsets.UTF_8)
                )
            )
            check(badJson.status == 400 && jsonObject(badJson)["code"].asString() == "BAD_JSON", "bad json rejected")

            // Disconnecting the guest notifies the host.
            engine.socketClosed(guestSocket.session.sid)
            val presenceOff = hostSocket.eventPayloads("peer:presence").mapNotNull { it.getOrNull(1) as? Map<String, Any?> }
            check(presenceOff.any { it["role"].asString() == "guest" && it["online"].asBool() == false }, "host sees guest offline after disconnect")
        } finally {
            test.close()
        }
    }
}
