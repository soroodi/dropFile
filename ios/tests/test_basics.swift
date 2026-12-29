// dropFile Host — core tests: hashing, utils, messages, WebSocket/Socket.IO
// packets and the multipart parser.

import Foundation

func testHashing() {
    check(hex(DropFileHashing.sha256(Data("abc".utf8))) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "sha256('abc')")
    check(hex(DropFileHashing.sha256(Data())) == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "sha256('')")
    check(hex(DropFileHashing.sha1(Data("abc".utf8))) == "a9993e364706816aba3e25717850c26c9cd0d89d", "sha1('abc')")
    check(DropFileWS.acceptKey("dGhlIHNhbXBsZSBub25jZQ==") == "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", "WebSocket accept key")
}

func testUtil() {
    let token = DropFileUtil.randomToken()
    check(token.count == 32, "random token is 32 base64url chars")
    check(!token.contains("+") && !token.contains("/") && !token.contains("="), "token is base64url")

    for _ in 0..<20 {
        let code = DropFileUtil.randomRoomCode()
        check(DropFileUtil.isValidRoomCode(code), "random room code is valid")
        check(DropFileUtil.formatRoomCode(code).contains("-"), "display code has a dash")
    }
    check(DropFileUtil.formatRoomCode("k7m2p9qx") == "K7M2-P9QX", "formatRoomCode")
    check(DropFileUtil.normalizeRoomCode(" k7m2 - p9qx ") == "K7M2P9QX", "normalizeRoomCode")
    check(DropFileUtil.normalizeRoomCode("k۷m۲p۹q)x") == "K7M2P9QX", "Persian digits in room code")
    check(!DropFileUtil.isValidRoomCode("K7M2P9Q0"), "0 is not in the alphabet")
    check(DropFileUtil.normalizePairingCode("۱۲۳ ۴۵۶۷") == "123456", "normalizePairingCode")
    check(DropFileUtil.normalizePairingCode("12-34-56") == "123456", "normalizePairingCode punctuation")

    let p = DropFileUtil.randomPairingCode()
    check(p.count == 6 && p.allSatisfy { $0 >= "0" && $0 <= "9" }, "pairing code is 6 digits")

    check(DropFileUtil.sanitizeName("  علی   رضایی  ", fallback: "x") == "علی رضایی", "sanitizeName collapses spaces")
    check(DropFileUtil.sanitizeName("", fallback: "میزبان") == "میزبان", "sanitizeName fallback")
    check(DropFileUtil.sanitizeName("a\u{0007}b", fallback: "x") == "ab", "sanitizeName strips control chars")
    check(DropFileUtil.sanitizeName(String(repeating: "a", count: 60), fallback: "x").count == 40, "sanitizeName truncates")

    check(DropFileUtil.sanitizeFileName("../../etc/passwd") == "passwd", "sanitizeFileName path")
    check(DropFileUtil.sanitizeFileName("C:\\temp\\یادداشت.txt") == "یادداشت.txt", "sanitizeFileName windows path")
    check(DropFileUtil.sanitizeFileName("name...  ") == "name", "sanitizeFileName trailing dots")
    check(DropFileUtil.sanitizeFileName("   ") == "file", "sanitizeFileName empty")
    check(DropFileUtil.sanitizeFileName("..") == "file", "sanitizeFileName dotdot")
    let longName = DropFileUtil.sanitizeFileName(String(repeating: "ب", count: 250) + ".txt")
    check(longName.count <= 180 && longName.hasSuffix(".txt"), "sanitizeFileName long keeps extension")

    let png = DropFileUtil.inspectFile(name: "عکس.PNG", size: 1000)
    check(png.category == "image" && png.previewKind == "image" && png.mime == "image/png", "inspect png")
    let html = DropFileUtil.inspectFile(name: "page.html", size: 100)
    check(html.category == "other" && html.previewKind == nil, "html is never previewable")
    let svg = DropFileUtil.inspectFile(name: "x.svg", size: 100)
    check(svg.category == "image" && svg.previewKind == nil, "svg is never previewable")
    let txt = DropFileUtil.inspectFile(name: "note.txt", size: 1000)
    check(txt.category == "text" && txt.previewKind == "text", "small txt previewable")
    let bigTxt = DropFileUtil.inspectFile(name: "note.txt", size: DropFileUtil.maxTextPreviewBytes + 1)
    check(bigTxt.previewKind == nil, "large txt not previewable")
    let exe = DropFileUtil.inspectFile(name: "setup.exe", size: 10)
    check(exe.category == "app" && exe.previewKind == nil, "exe category")

    let disposition = DropFileUtil.contentDispositionAttachment("یادداشت-جلسه.txt")
    check(disposition.lowercased().hasPrefix("attachment;"), "attachment disposition")
    check(disposition.contains("filename*=UTF-8''%DB%8C%D8%A7%D8%AF%D8%AF%D8%A7%D8%B4%D8%AA"), "UTF-8 filename* encoding")
    check(DropFileUtil.contentDispositionAttachment("a\"b.txt").contains("filename=\"a_b.txt\""), "ASCII fallback strips quotes")

    check(DropFileUtil.mimeTypeForWebAsset("x.css").hasPrefix("text/css"), "css mime")
    check(DropFileUtil.mimeTypeForWebAsset("x.js").hasPrefix("text/javascript"), "js mime")

    let target = DropFileHTTP.parseTarget("/api/rooms/ABCD2345?token=abc%2Bdef&lang=en")
    check(target.path == "/api/rooms/ABCD2345", "parseTarget path")
    check(target.query["token"] == "abc+def", "parseTarget query decoding")
    check(target.query["lang"] == "en", "parseTarget lang")
    check(DropFileHTTP.multipartBoundary("multipart/form-data; boundary=----WebKitFormBoundaryABC") == "----WebKitFormBoundaryABC", "boundary parse")
    check(DropFileHTTP.multipartBoundary("multipart/form-data; boundary=\"quoted\"") == "quoted", "quoted boundary")
}

func testMessages() {
    check(DropFileMessages.resolveLang(query: [:], headers: [:]) == "en", "default language is en")
    check(DropFileMessages.resolveLang(query: ["lang": "fa"], headers: [:]) == "fa", "?lang=fa")
    check(DropFileMessages.resolveLang(query: ["lang": "en"], headers: [:]) == "en", "?lang=en")
    check(DropFileMessages.resolveLang(query: [:], headers: ["x-lang": "fa"]) == "fa", "X-Lang fa")
    check(DropFileMessages.resolveLang(query: [:], headers: ["x-lang": "en"]) == "en", "X-Lang en")
    check(DropFileMessages.resolveLang(query: [:], headers: ["accept-language": "fa-IR,fa;q=0.9,en;q=0.8"]) == "fa", "Accept-Language fa")
    check(DropFileMessages.resolveLang(query: [:], headers: ["accept-language": "en-US,en;q=0.9"]) == "en", "Accept-Language en")
    let en = DropFileMessages.t("en", "invalidCode", ["left": 4])
    check(en.contains("incorrect") && en.contains("4"), "English invalidCode has number")
    let fa = DropFileMessages.t("fa", "invalidCode", ["left": 4])
    check(fa.contains("نادرست") && fa.contains("۴"), "Persian invalidCode uses Persian digits")
    check(DropFileMessages.t("en", "textTooLong", ["max": 50000]).contains("50,000"), "textTooLong formats en number")
    check(DropFileMessages.formatLimit(2048 * 1024 * 1024, lang: "fa") == "2 گیگابایت", "formatLimit fa gb")
    check(DropFileMessages.formatLimit(2048 * 1024 * 1024, lang: "en") == "2 GB", "formatLimit en gb")
    check(DropFileMessages.formatLimit(200 * 1024 * 1024, lang: "fa") == "200 مگابایت", "formatLimit fa mb")
    check(DropFileMessages.formatLimit(200 * 1024 * 1024, lang: "en") == "200 MB", "formatLimit en mb")
}

func testWebSocketAndSocketIO() {
    let mask: [UInt8] = [0x12, 0x34, 0x56, 0x78]
    let payload = Data("hello".utf8)
    var frame = Data([0x81, 0x80 | UInt8(payload.count)])
    frame.append(contentsOf: mask)
    var masked = [UInt8]()
    for (index, byte) in payload.enumerated() { masked.append(byte ^ mask[index % 4]) }
    frame.append(contentsOf: masked)
    let decoder = DropFileWSDecoder()
    decoder.append(frame.prefix(3))
    check(decoder.nextFrame() == nil, "decoder waits for full frame")
    decoder.append(frame.dropFirst(3))
    let decoded = decoder.nextFrame()
    check(decoded?.opcode == DropFileWS.opcodeText && decoded?.fin == true, "decoded ws frame header")
    check(decoded.map { String(data: $0.payload, encoding: .utf8) } == "hello", "decoded ws frame payload")

    let serverFrame = DropFileWS.textFrame("hi")
    check(Array(serverFrame.prefix(2)) == [0x81, 0x02], "server text frame header")

    if case .connect(let auth) = DropFileSocketIO.parse("40{\"roomCode\":\"ABCD2345\",\"token\":\"tok\"}") {
        check((auth["roomCode"] as? String) == "ABCD2345" && (auth["token"] as? String) == "tok", "socket connect auth parsed")
    } else {
        check(false, "socket connect packet parsed")
    }
    if case .event(let name, let args) = DropFileSocketIO.parse("42[\"room:touch\"]") {
        check(name == "room:touch" && args.isEmpty, "socket event parsed")
    } else {
        check(false, "socket event packet parsed")
    }
    if case .pong = DropFileSocketIO.parse("3") { check(true, "pong parsed") } else { check(false, "pong parsed") }
    if case .connect(let auth) = DropFileSocketIO.parse("40") { check(auth.isEmpty, "empty connect auth parsed") } else { check(false, "empty connect parsed") }
    check(DropFileSocketIO.openPacket(engineSid: "sid").hasPrefix("0{"), "open packet prefix")
    check(DropFileSocketIO.eventPacket("item:new", [["a": 1]]).hasPrefix("42["), "event packet prefix")
    check(DropFileSocketIO.connectError("UNAUTHORIZED").hasPrefix("44{"), "connect error prefix")
}

func testMultipart() throws {
    let temp = FileManager.default.temporaryDirectory.appendingPathComponent("dropfile-multipart-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: temp, withIntermediateDirectories: true, attributes: nil)
    defer { try? FileManager.default.removeItem(at: temp) }
    let boundary = "----DropFileTestBoundary123"
    let pngBytes = Data([0x89, 0x50, 0x4E, 0x47, 1, 2, 3, 4, 5])
    let noteBytes = Data("سلام دنیا\nline2".utf8)
    let body = makeMultipartBody(boundary: boundary, parts: [
        (name: "files", filename: "تصویر تست.png", content: pngBytes),
        (name: "note", filename: nil, content: Data("ignored field".utf8)),
        (name: "files", filename: "یادداشت.txt", content: noteBytes)
    ])
    let bodyURL = temp.appendingPathComponent("body")
    try body.write(to: bodyURL)
    let files = try DropFileMultipartParser.parse(
        fileURL: bodyURL,
        boundary: boundary,
        maxFileSize: 1024 * 1024,
        maxFiles: 10,
        tempDir: temp.appendingPathComponent("parts")
    )
    check(files.count == 2, "multipart parsed two files")
    check(files.first?.originalName == "تصویر تست.png", "multipart UTF-8 filename")
    if let first = files.first, let data = try? Data(contentsOf: first.tempURL) {
        check(data == pngBytes, "multipart first file bytes")
    } else {
        check(false, "multipart first file bytes")
    }
    check(files.last?.originalName == "یادداشت.txt", "multipart second filename")
    if let last = files.last, let data = try? Data(contentsOf: last.tempURL) {
        check(data == noteBytes, "multipart second file bytes")
    } else {
        check(false, "multipart second file bytes")
    }

    do {
        _ = try DropFileMultipartParser.parse(fileURL: bodyURL, boundary: boundary, maxFileSize: 1024 * 1024, maxFiles: 1, tempDir: temp.appendingPathComponent("p2"))
        check(false, "too many files rejected")
    } catch let error as DropFileError {
        check(error.code == "TOO_MANY_FILES", "too many files code")
    }
    do {
        _ = try DropFileMultipartParser.parse(fileURL: bodyURL, boundary: boundary, maxFileSize: 4, maxFiles: 10, tempDir: temp.appendingPathComponent("p3"))
        check(false, "oversized file rejected")
    } catch let error as DropFileError {
        check(error.code == "FILE_TOO_LARGE", "file too large code")
    }
}
