// dropFile Host (Android) — engine tests part 2: multipart uploads in both directions,
// download/preview, closing the room, janitor expiry and socket heartbeat
// (ported from ios/tests/test_engine_files.swift).

package app.dropfile.host.core

import java.io.File
import org.junit.Test

@Suppress("UNCHECKED_CAST")
class EngineFilesTest {
    @Test
    fun engineFiles() {
        val test = makeEngine()
        try {
            val engine = test.engine
            val root = test.root

            val createdObj = jsonObject(
                engine.handle(jsonRequest("POST", "/api/rooms", body = mapOf("name" to "لپ‌تاپ علی"), headers = mapOf("Host" to "127.0.0.1:3000")))
            )
            val code = createdObj["room"].asMap()["code"].asString() ?: ""
            val hostToken = createdObj["hostToken"].asString() ?: ""
            val pairingCode = createdObj["pairingCode"].asString() ?: ""
            val pairedObj = jsonObject(
                engine.handle(jsonRequest("POST", "/api/rooms/$code/pair", body = mapOf("code" to pairingCode, "name" to "آیفون", "type" to "iPhone")))
            )
            val guestToken = pairedObj["guestToken"].asString() ?: ""
            check(code.isNotEmpty() && hostToken.isNotEmpty() && guestToken.isNotEmpty(), "room setup for file tests")

            val hostSocket = FakeSocket(engine)
            engine.socketReceived(hostSocket.session.sid, "40{\"roomCode\":\"$code\",\"token\":\"$hostToken\"}")
            val guestSocket = FakeSocket(engine)
            engine.socketReceived(guestSocket.session.sid, "40{\"roomCode\":\"$code\",\"token\":\"$guestToken\"}")

            // Upload before pairing is rejected as NOT_PAIRED (fresh waiting room).
            val waitingObj = jsonObject(
                engine.handle(jsonRequest("POST", "/api/rooms", body = mapOf("name" to "Waiting"), headers = mapOf("Host" to "127.0.0.1:3000")))
            )
            val waitingCode = waitingObj["room"].asMap()["code"].asString() ?: ""
            val waitingToken = waitingObj["hostToken"].asString() ?: ""
            val waitingBoundary = "----BoundaryBeforePair"
            val waitingBody = makeMultipartBody(
                waitingBoundary,
                listOf(MultipartPart("files", "a.txt", "x".toByteArray(Charsets.UTF_8)))
            )
            val uploadBefore = engine.handle(
                DropFileHttpRequest(
                    method = "POST",
                    target = "/api/rooms/$waitingCode/files",
                    headers = mapOf(
                        "Authorization" to "Bearer $waitingToken",
                        "Content-Type" to "multipart/form-data; boundary=$waitingBoundary",
                        "Content-Length" to waitingBody.size.toString()
                    ),
                    body = waitingBody
                )
            )
            check(uploadBefore.status == 409 && jsonObject(uploadBefore)["code"].asString() == "NOT_PAIRED", "upload before pairing rejected")
            engine.handle(jsonRequest("DELETE", "/api/rooms/$waitingCode", token = waitingToken))

            // --- multipart upload from host (body stored on disk by the server) ---
            val pngBytes = File(File(root, "web"), "index.html").readBytes()
            val noteContent = "صورت‌جلسه تیم\nخط دوم"
            val htmlContent = "<h1>hello</h1><script>window.x=1</script>"
            val uploadBoundary = "----DropFileUploadBoundary"
            val uploadBody = makeMultipartBody(
                uploadBoundary,
                listOf(
                    MultipartPart("files", "تصویر تست.png", pngBytes),
                    MultipartPart("files", "یادداشت-جلسه.txt", noteContent.toByteArray(Charsets.UTF_8)),
                    MultipartPart("files", "page.html", htmlContent.toByteArray(Charsets.UTF_8))
                )
            )
            val uploadBodyFile = File(root, "upload-body.bin")
            uploadBodyFile.writeBytes(uploadBody)
            val hostUploadReq = DropFileHttpRequest(
                method = "POST",
                target = "/api/rooms/$code/files",
                headers = mapOf(
                    "Authorization" to "Bearer $hostToken",
                    "Content-Type" to "multipart/form-data; boundary=$uploadBoundary",
                    "Content-Length" to uploadBody.size.toString()
                ),
                bodyFile = uploadBodyFile
            )
            val uploadRes = engine.handle(hostUploadReq)
            val uploadObj = jsonObject(uploadRes)
            val uploadedItems = uploadObj["items"].asList().map { it.asMap() }
            check(uploadRes.status == 201 && uploadedItems.size == 3, "host upload 3 files")
            check(uploadedItems.first()["name"].asString() == "تصویر تست.png", "uploaded UTF-8 name")
            check(uploadedItems.first()["category"].asString() == "image" && uploadedItems.first()["previewKind"].asString() == "image", "png categorized")
            check(uploadedItems.first()["downloadUrl"].asString()?.contains("token=$hostToken") == true, "downloadUrl carries caller token")
            check(uploadedItems.last()["name"].asString() == "page.html", "html name kept")
            check(uploadedItems.last()["previewKind"] == null && !uploadedItems.last().containsKey("previewUrl"), "html has no preview")
            check(uploadObj["peerOnline"].asBool() == true, "peerOnline true for host")
            val guestFileEvent = guestSocket.lastPayload("item:new").asMap()
            check(guestFileEvent["downloadUrl"].asString()?.contains("token=$guestToken") == true, "guest item:new uses guest token")

            // --- upload from guest (body in memory, engine writes a temp file) ---
            val guestBoundary = "----GuestBoundary"
            val guestBody = makeMultipartBody(
                guestBoundary,
                listOf(MultipartPart("files", "از-گوشی.txt", "یادداشت مهمان".toByteArray(Charsets.UTF_8)))
            )
            val guestUpload = engine.handle(
                DropFileHttpRequest(
                    method = "POST",
                    target = "/api/rooms/$code/files",
                    headers = mapOf(
                        "Authorization" to "Bearer $guestToken",
                        "Content-Type" to "multipart/form-data; boundary=$guestBoundary"
                    ),
                    body = guestBody
                )
            )
            val guestItems = jsonObject(guestUpload)["items"].asList().map { it.asMap() }
            check(guestUpload.status == 201 && guestItems.size == 1, "guest upload works")
            check(guestItems.first()["from"].asMap()["role"].asString() == "guest", "guest upload attribution")
            check(guestItems.first()["downloadUrl"].asString()?.contains("token=$guestToken") == true, "guest upload url has guest token")

            // No file parts → NO_FILE.
            val emptyMultipart = makeMultipartBody(
                guestBoundary,
                listOf(MultipartPart("other", null, "x".toByteArray(Charsets.UTF_8)))
            )
            val noFile = engine.handle(
                DropFileHttpRequest(
                    method = "POST",
                    target = "/api/rooms/$code/files",
                    headers = mapOf(
                        "Authorization" to "Bearer $guestToken",
                        "Content-Type" to "multipart/form-data; boundary=$guestBoundary"
                    ),
                    body = emptyMultipart
                )
            )
            check(noFile.status == 400 && jsonObject(noFile)["code"].asString() == "NO_FILE", "no files rejected")

            // Two texts as well → 6 items in total.
            engine.handle(jsonRequest("POST", "/api/rooms/$code/text", body = mapOf("text" to "اول"), token = hostToken))
            engine.handle(jsonRequest("POST", "/api/rooms/$code/text", body = mapOf("text" to "دوم"), token = guestToken))
            val state = jsonObject(engine.handle(jsonRequest("GET", "/api/rooms/$code", token = guestToken)))
            val items = state["items"].asList().map { it.asMap() }
            check(items.size == 6, "6 items in room state")
            check(items.count { it["kind"].asString() == "text" } == 2, "2 texts")
            check(items.count { it["kind"].asString() == "file" } == 4, "4 files")

            // --- download / preview ---
            val txtItem = uploadedItems.first { it["name"].asString() == "یادداشت-جلسه.txt" }
            val txtId = txtItem["id"].asString() ?: ""
            val download = engine.handle(jsonRequest("GET", "/api/rooms/$code/files/$txtId/download?token=$guestToken"))
            check(download.status == 200 && download.file != null, "download returns file")
            check((download.headers["Content-Disposition"] ?: "").contains("filename*=UTF-8''"), "download attachment header")
            check(download.headers["Cache-Control"]?.contains("no-store") == true, "download no-store")
            check(download.file?.readBytes()?.contentEquals(noteContent.toByteArray(Charsets.UTF_8)) == true, "downloaded bytes equal uploaded bytes")
            val preview = engine.handle(jsonRequest("GET", "/api/rooms/$code/files/$txtId/preview?token=$guestToken"))
            check(preview.status == 200 && preview.headers["Content-Type"]?.startsWith("text/plain") == true, "text preview inline")
            check(preview.headers["Content-Disposition"] == null, "preview has no attachment header")
            check(preview.headers["X-Content-Type-Options"] == "nosniff", "preview nosniff")
            val htmlItem = uploadedItems.first { it["name"].asString() == "page.html" }
            val htmlId = htmlItem["id"].asString() ?: ""
            val htmlPreview = engine.handle(jsonRequest("GET", "/api/rooms/$code/files/$htmlId/preview?token=$guestToken"))
            check(htmlPreview.status == 415 && jsonObject(htmlPreview)["code"].asString() == "NOT_PREVIEWABLE", "html preview rejected")
            val noAuthDownload = engine.handle(jsonRequest("GET", "/api/rooms/$code/files/$txtId/download"))
            check(noAuthDownload.status == 401, "download without token 401")
            val missingFile = engine.handle(jsonRequest("GET", "/api/rooms/$code/files/nope/download?token=$guestToken"))
            check(missingFile.status == 404 && jsonObject(missingFile)["code"].asString() == "FILE_NOT_FOUND", "missing file 404")

            // --- closing the room from the guest ---
            val roomDir = File(engine.store.config.uploadsDir, code)
            check(roomDir.exists(), "room dir exists before close")
            val deleteRes = engine.handle(jsonRequest("DELETE", "/api/rooms/$code", token = guestToken))
            check(deleteRes.status == 200 && jsonObject(deleteRes)["ok"].asBool() == true, "guest can close room")
            check(hostSocket.eventPayloads("room:closed").size == 1, "host socket receives room:closed")
            check(guestSocket.eventPayloads("room:closed").size == 1, "guest socket receives room:closed")
            check(hostSocket.closed && guestSocket.closed, "sockets closed on room close")
            check(!roomDir.exists(), "room files deleted on close")
            val afterClose = engine.handle(jsonRequest("GET", "/api/rooms/$code/public"))
            check(afterClose.status == 404, "closed room 404")
            engine.socketClosed(guestSocket.session.sid) // idempotent

            // --- expiry via janitor ---
            val shortTest = makeEngine(roomTtlMs = 700.0)
            try {
                val shortEngine = shortTest.engine
                val expCreated = jsonObject(shortEngine.handle(jsonRequest("POST", "/api/rooms", body = mapOf("name" to "Temp"))))
                val expCode = expCreated["room"].asMap()["code"].asString() ?: ""
                val expToken = expCreated["hostToken"].asString() ?: ""
                val expSocket = FakeSocket(shortEngine)
                shortEngine.socketReceived(expSocket.session.sid, "40{\"roomCode\":\"$expCode\",\"token\":\"$expToken\"}")
                shortEngine.runJanitor(now = nowMs() + 5000)
                check(shortEngine.store.getRoom(expCode) != null, "connected room does not expire")
                shortEngine.socketClosed(expSocket.session.sid)
                check(expSocket.session.closed, "disconnected socket marked closed")
                shortEngine.runJanitor(now = nowMs() + 2000)
                check(shortEngine.store.getRoom(expCode) == null, "idle room expires via janitor")
                check(!File(shortEngine.store.config.uploadsDir, expCode).exists(), "expired room files removed")
            } finally {
                shortTest.close()
            }

            // --- socket ping / timeout ---
            val pingTest = makeEngine()
            try {
                val pingEngine = pingTest.engine
                val pingSocket = FakeSocket(pingEngine)
                val before = pingSocket.sent.size
                pingEngine.tickSockets(now = nowMs() + SocketIO.PING_INTERVAL_MS + 10)
                check(pingSocket.sent.size > before && pingSocket.sent.last() == "2", "server sends Engine.IO ping")
                pingEngine.socketReceived(pingSocket.session.sid, "3")
                pingEngine.tickSockets(now = nowMs() + SocketIO.PING_INTERVAL_MS * 3)
                check(pingSocket.closed, "silent socket is closed after timeout")
            } finally {
                pingTest.close()
            }
        } finally {
            test.close()
        }
    }
}
