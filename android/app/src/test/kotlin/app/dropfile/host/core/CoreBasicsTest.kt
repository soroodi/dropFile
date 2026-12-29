// dropFile Host (Android) — core tests: hashing, utils, messages, WebSocket/Socket.IO
// packets and the multipart parser (ported from ios/tests/test_basics.swift).

package app.dropfile.host.core

import java.io.File
import java.util.UUID
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CoreBasicsTest {
    @Test
    fun hashing() {
        check(hex(DropFileUtil.sha256("abc".toByteArray(Charsets.UTF_8))) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "sha256('abc')")
        check(hex(DropFileUtil.sha256(ByteArray(0))) == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "sha256('')")
        check(hex(DropFileUtil.sha1("abc".toByteArray(Charsets.UTF_8))) == "a9993e364706816aba3e25717850c26c9cd0d89d", "sha1('abc')")
        check(Ws.acceptKey("dGhlIHNhbXBsZSBub25jZQ==") == "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", "WebSocket accept key")
    }

    @Test
    fun util() {
        val token = DropFileUtil.randomToken()
        check(token.length == 32, "random token is 32 base64url chars")
        check(!token.contains("+") && !token.contains("/") && !token.contains("="), "token is base64url")

        repeat(20) {
            val code = DropFileUtil.randomRoomCode()
            check(DropFileUtil.isValidRoomCode(code), "random room code is valid")
            check(DropFileUtil.formatRoomCode(code).contains("-"), "display code has a dash")
        }
        check(DropFileUtil.formatRoomCode("k7m2p9qx") == "K7M2-P9QX", "formatRoomCode")
        check(DropFileUtil.normalizeRoomCode(" k7m2 - p9qx ") == "K7M2P9QX", "normalizeRoomCode")
        check(DropFileUtil.normalizeRoomCode("k\u06F7m\u06F2p\u06F9q)x") == "K7M2P9QX", "Persian digits in room code")
        check(!DropFileUtil.isValidRoomCode("K7M2P9Q0"), "0 is not in the alphabet")
        check(DropFileUtil.normalizePairingCode("\u06F1\u06F2\u06F3 \u06F4\u06F5\u06F6\u06F7") == "123456", "normalizePairingCode")
        check(DropFileUtil.normalizePairingCode("12-34-56") == "123456", "normalizePairingCode punctuation")

        val p = DropFileUtil.randomPairingCode()
        check(p.length == 6 && p.all { it in '0'..'9' }, "pairing code is 6 digits")

        check(DropFileUtil.sanitizeName("  علی   رضایی  ", "x") == "علی رضایی", "sanitizeName collapses spaces")
        check(DropFileUtil.sanitizeName("", "میزبان") == "میزبان", "sanitizeName fallback")
        check(DropFileUtil.sanitizeName("a\u0007b", "x") == "ab", "sanitizeName strips control chars")
        check(DropFileUtil.sanitizeName("a".repeat(60), "x").length == 40, "sanitizeName truncates")

        check(DropFileUtil.sanitizeFileName("../../etc/passwd") == "passwd", "sanitizeFileName path")
        check(DropFileUtil.sanitizeFileName("C:\\temp\\یادداشت.txt") == "یادداشت.txt", "sanitizeFileName windows path")
        check(DropFileUtil.sanitizeFileName("name...  ") == "name", "sanitizeFileName trailing dots")
        check(DropFileUtil.sanitizeFileName("   ") == "file", "sanitizeFileName empty")
        check(DropFileUtil.sanitizeFileName("..") == "file", "sanitizeFileName dotdot")
        val longName = DropFileUtil.sanitizeFileName("ب".repeat(250) + ".txt")
        check(longName.length <= 180 && longName.endsWith(".txt"), "sanitizeFileName long keeps extension")

        val png = DropFileUtil.inspectFile("عکس.PNG", 1000)
        check(png.category == "image" && png.previewKind == "image" && png.mime == "image/png", "inspect png")
        val html = DropFileUtil.inspectFile("page.html", 100)
        check(html.category == "other" && html.previewKind == null, "html is never previewable")
        val svg = DropFileUtil.inspectFile("x.svg", 100)
        check(svg.category == "image" && svg.previewKind == null, "svg is never previewable")
        val txt = DropFileUtil.inspectFile("note.txt", 1000)
        check(txt.category == "text" && txt.previewKind == "text", "small txt previewable")
        val bigTxt = DropFileUtil.inspectFile("note.txt", DropFileUtil.MAX_TEXT_PREVIEW_BYTES + 1)
        check(bigTxt.previewKind == null, "large txt not previewable")
        val exe = DropFileUtil.inspectFile("setup.exe", 10)
        check(exe.category == "app" && exe.previewKind == null, "exe category")

        val disposition = DropFileUtil.contentDispositionAttachment("یادداشت-جلسه.txt")
        check(disposition.lowercase().startsWith("attachment;"), "attachment disposition")
        check(disposition.contains("filename*=UTF-8''%DB%8C%D8%A7%D8%AF%D8%AF%D8%A7%D8%B4%D8%AA"), "UTF-8 filename* encoding")
        check(DropFileUtil.contentDispositionAttachment("a\"b.txt").contains("filename=\"a_b.txt\""), "ASCII fallback strips quotes")

        check(DropFileUtil.mimeTypeForWebAsset("x.css").startsWith("text/css"), "css mime")
        check(DropFileUtil.mimeTypeForWebAsset("x.js").startsWith("text/javascript"), "js mime")

        val target = DropFileHttp.parseTarget("/api/rooms/ABCD2345?token=abc%2Bdef&lang=en")
        check(target.first == "/api/rooms/ABCD2345", "parseTarget path")
        check(target.second["token"] == "abc+def", "parseTarget query decoding")
        check(target.second["lang"] == "en", "parseTarget lang")
        check(DropFileHttp.multipartBoundary("multipart/form-data; boundary=----WebKitFormBoundaryABC") == "----WebKitFormBoundaryABC", "boundary parse")
        check(DropFileHttp.multipartBoundary("multipart/form-data; boundary=\"quoted\"") == "quoted", "quoted boundary")
    }

    @Test
    fun messages() {
        check(DropFileMessages.resolveLang(emptyMap(), emptyMap()) == "en", "default language is en")
        check(DropFileMessages.resolveLang(mapOf("lang" to "fa"), emptyMap()) == "fa", "?lang=fa")
        check(DropFileMessages.resolveLang(mapOf("lang" to "en"), emptyMap()) == "en", "?lang=en")
        check(DropFileMessages.resolveLang(emptyMap(), mapOf("x-lang" to "fa")) == "fa", "X-Lang fa")
        check(DropFileMessages.resolveLang(emptyMap(), mapOf("x-lang" to "en")) == "en", "X-Lang en")
        check(DropFileMessages.resolveLang(emptyMap(), mapOf("accept-language" to "fa-IR,fa;q=0.9,en;q=0.8")) == "fa", "Accept-Language fa")
        check(DropFileMessages.resolveLang(emptyMap(), mapOf("accept-language" to "en-US,en;q=0.9")) == "en", "Accept-Language en")
        val en = DropFileMessages.t("en", "invalidCode", mapOf("left" to 4))
        check(en.contains("incorrect") && en.contains("4"), "English invalidCode has number")
        val fa = DropFileMessages.t("fa", "invalidCode", mapOf("left" to 4))
        check(fa.contains("نادرست") && fa.contains("۴"), "Persian invalidCode uses Persian digits")
        check(DropFileMessages.t("en", "textTooLong", mapOf("max" to 50000)).contains("50,000"), "textTooLong formats en number")
        check(DropFileMessages.formatLimit(2048L * 1024 * 1024, "fa") == "2 گیگابایت", "formatLimit fa gb")
        check(DropFileMessages.formatLimit(2048L * 1024 * 1024, "en") == "2 GB", "formatLimit en gb")
        check(DropFileMessages.formatLimit(200L * 1024 * 1024, "fa") == "200 مگابایت", "formatLimit fa mb")
        check(DropFileMessages.formatLimit(200L * 1024 * 1024, "en") == "200 MB", "formatLimit en mb")
    }

    @Test
    fun webSocketAndSocketIO() {
        val mask = intArrayOf(0x12, 0x34, 0x56, 0x78)
        val payload = "hello".toByteArray(Charsets.UTF_8)
        val out = java.io.ByteArrayOutputStream()
        out.write(0x81)
        out.write(0x80 or payload.size)
        for (m in mask) out.write(m)
        for (index in payload.indices) {
            out.write((payload[index].toInt() xor mask[index % 4]) and 0xFF)
        }
        val frame = out.toByteArray()
        val decoder = WsDecoder()
        decoder.append(frame.copyOfRange(0, 3))
        assertNull("decoder waits for full frame", decoder.nextFrame())
        decoder.append(frame.copyOfRange(3, frame.size))
        val decoded = decoder.nextFrame()
        assertNotNull("decoded ws frame", decoded)
        check(decoded!!.opcode == Ws.OPCODE_TEXT && decoded.fin, "decoded ws frame header")
        check(String(decoded.payload, Charsets.UTF_8) == "hello", "decoded ws frame payload")

        val serverFrame = Ws.textFrame("hi")
        check(serverFrame[0] == 0x81.toByte() && serverFrame[1] == 0x02.toByte(), "server text frame header")

        when (val packet = SocketIO.parse("40{\"roomCode\":\"ABCD2345\",\"token\":\"tok\"}")) {
            is SocketPacket.Connect -> check(
                packet.auth["roomCode"] == "ABCD2345" && packet.auth["token"] == "tok",
                "socket connect auth parsed"
            )
            else -> check(false, "socket connect packet parsed")
        }
        when (val packet = SocketIO.parse("42[\"room:touch\"]")) {
            is SocketPacket.Event -> check(packet.name == "room:touch" && packet.args.isEmpty(), "socket event parsed")
            else -> check(false, "socket event packet parsed")
        }
        when (SocketIO.parse("3")) {
            is SocketPacket.Pong -> check(true, "pong parsed")
            else -> check(false, "pong parsed")
        }
        when (val packet = SocketIO.parse("40")) {
            is SocketPacket.Connect -> check(packet.auth.isEmpty(), "empty connect auth parsed")
            else -> check(false, "empty connect parsed")
        }
        check(SocketIO.openPacket("sid").startsWith("0{"), "open packet prefix")
        check(SocketIO.eventPacket("item:new", listOf(mapOf("a" to 1))).startsWith("42["), "event packet prefix")
        check(SocketIO.connectError("UNAUTHORIZED").startsWith("44{"), "connect error prefix")
    }

    @Test
    fun multipart() {
        val temp = File(System.getProperty("java.io.tmpdir"), "dropfile-multipart-${UUID.randomUUID()}")
        temp.mkdirs()
        try {
            val boundary = "----DropFileTestBoundary123"
            val pngBytes = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 1, 2, 3, 4, 5)
            val noteBytes = "سلام دنیا\nline2".toByteArray(Charsets.UTF_8)
            val body = makeMultipartBody(
                boundary,
                listOf(
                    MultipartPart("files", "تصویر تست.png", pngBytes),
                    MultipartPart("note", null, "ignored field".toByteArray(Charsets.UTF_8)),
                    MultipartPart("files", "یادداشت.txt", noteBytes)
                )
            )
            val bodyFile = File(temp, "body")
            bodyFile.writeBytes(body)
            val files = MultipartParser.parse(
                file = bodyFile,
                boundary = boundary,
                maxFileSize = 1024L * 1024,
                maxFiles = 10,
                tempDir = File(temp, "parts")
            )
            check(files.size == 2, "multipart parsed two files")
            check(files.first().originalName == "تصویر تست.png", "multipart UTF-8 filename")
            check(files.first().tempFile.readBytes().contentEquals(pngBytes), "multipart first file bytes")
            check(files.last().originalName == "یادداشت.txt", "multipart second filename")
            check(files.last().tempFile.readBytes().contentEquals(noteBytes), "multipart second file bytes")

            try {
                MultipartParser.parse(bodyFile, boundary, 1024L * 1024, 1, File(temp, "p2"))
                check(false, "too many files rejected")
            } catch (e: DropFileException) {
                check(e.code == "TOO_MANY_FILES", "too many files code")
            }
            try {
                MultipartParser.parse(bodyFile, boundary, 4, 10, File(temp, "p3"))
                check(false, "oversized file rejected")
            } catch (e: DropFileException) {
                check(e.code == "FILE_TOO_LARGE", "file too large code")
            }
        } finally {
            temp.deleteRecursively()
        }
    }

    @Test
    fun jsonRoundTrip() {
        val value = Json.obj(
            "a" to 1,
            "b" to "سلام \"x\"\n",
            "c" to listOf(1, 2, true, null),
            "d" to Json.obj("nested" to 2.5)
        )
        val parsed = Json.parse(Json.encode(value)).asMap()
        assertEquals(1L, parsed["a"].asLong())
        assertEquals("سلام \"x\"\n", parsed["b"].asString())
        assertEquals(listOf<Any?>(1L, 2L, true, null), parsed["c"].asList())
        assertEquals(2.5, (parsed["d"].asMap()["nested"] as Number).toDouble(), 0.0)
        var failed = false
        try {
            Json.parse("{bad")
        } catch (e: JsonParseException) {
            failed = true
        }
        assertTrue("invalid JSON rejected", failed)
    }
}
