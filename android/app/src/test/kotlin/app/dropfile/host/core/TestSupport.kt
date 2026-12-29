// dropFile Host (Android) — shared helpers for the platform-independent core tests.

package app.dropfile.host.core

import java.io.File
import java.util.UUID
import org.junit.Assert.assertTrue

fun check(condition: Boolean, label: String) {
    assertTrue(label, condition)
}

fun hex(data: ByteArray): String = data.joinToString("") { String.format("%02x", it) }

class MultipartPart(val name: String, val filename: String?, val content: ByteArray)

fun makeMultipartBody(boundary: String, parts: List<MultipartPart>): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    for (part in parts) {
        out.write("--$boundary\r\n".toByteArray(Charsets.UTF_8))
        if (part.filename != null) {
            out.write(
                "Content-Disposition: form-data; name=\"${part.name}\"; filename=\"${part.filename}\"\r\nContent-Type: application/octet-stream\r\n\r\n"
                    .toByteArray(Charsets.UTF_8)
            )
        } else {
            out.write("Content-Disposition: form-data; name=\"${part.name}\"\r\n\r\n".toByteArray(Charsets.UTF_8))
        }
        out.write(part.content)
        out.write("\r\n".toByteArray(Charsets.UTF_8))
    }
    out.write("--$boundary--\r\n".toByteArray(Charsets.UTF_8))
    return out.toByteArray()
}

class FakeSocket(engine: Engine) {
    val sent: MutableList<String> = ArrayList()
    var closed: Boolean = false
    val session: SocketSession = engine.webSocketConnected(
        send = { text -> synchronized(sent) { sent.add(text) } },
        close = { closed = true }
    )

    fun eventPayloads(name: String): List<List<Any?>> {
        val result = ArrayList<List<Any?>>()
        for (packet in synchronized(sent) { sent.toList() }) {
            if (!packet.startsWith("42")) continue
            val parsed = try {
                Json.parse(packet.substring(2))
            } catch (e: Exception) {
                null
            }
            val array = parsed as? List<*> ?: continue
            if (array.firstOrNull() == name) result.add(array)
        }
        return result
    }

    fun lastPayload(name: String): Any? {
        val last = eventPayloads(name).lastOrNull() ?: return null
        return if (last.size > 1) last[1] else null
    }
}

@Suppress("UNCHECKED_CAST")
fun Any?.asMap(): Map<String, Any?> = (this as? Map<String, Any?>) ?: emptyMap()

@Suppress("UNCHECKED_CAST")
fun Any?.asList(): List<Any?> = (this as? List<Any?>) ?: emptyList()

fun Any?.asInt(): Int? = (this as? Number)?.toInt()

fun Any?.asLong(): Long? = (this as? Number)?.toLong()

fun Any?.asString(): String? = this as? String

fun Any?.asBool(): Boolean? = this as? Boolean

fun jsonRequest(
    method: String,
    target: String,
    body: Map<String, Any?>? = null,
    token: String? = null,
    headers: Map<String, String> = emptyMap(),
    remoteIp: String = "192.168.1.20"
): DropFileHttpRequest {
    val all = LinkedHashMap<String, String>()
    all.putAll(headers)
    if (token != null) all["Authorization"] = "Bearer $token"
    var bytes = ByteArray(0)
    if (body != null) {
        bytes = Json.encode(body).toByteArray(Charsets.UTF_8)
        all["Content-Type"] = "application/json"
    }
    return DropFileHttpRequest(method = method, target = target, headers = all, body = bytes, remoteIp = remoteIp)
}

@Suppress("UNCHECKED_CAST")
fun jsonObject(response: DropFileHttpResponse): Map<String, Any?> {
    val body = response.body ?: return emptyMap()
    val parsed = try {
        Json.parse(String(body, Charsets.UTF_8))
    } catch (e: Exception) {
        null
    }
    return (parsed as? Map<String, Any?>) ?: emptyMap()
}

class TestEngine(val engine: Engine, val root: File) : AutoCloseable {
    override fun close() {
        try {
            engine.shutdown()
        } catch (_: Exception) {
        }
        root.deleteRecursively()
    }
}

fun makeEngine(roomTtlMs: Double = 30 * 60 * 1000.0): TestEngine {
    val root = File(System.getProperty("java.io.tmpdir"), "dropfile-engine-${UUID.randomUUID()}")
    val uploads = File(root, "uploads")
    val web = File(root, "web")
    val js = File(web, "js")
    uploads.mkdirs()
    js.mkdirs()
    File(web, "index.html").writeBytes("<!doctype html><title>DropFile</title><div id=\"app\"></div>".toByteArray(Charsets.UTF_8))
    File(js, "room.js").writeBytes("export const ok = true;".toByteArray(Charsets.UTF_8))
    File(web, "sw.js").writeBytes("self.addEventListener('fetch', () => {});".toByteArray(Charsets.UTF_8))
    val store = StoreConfig(uploadsDir = uploads, tempDir = File(root, "tmp"))
    store.roomTtlMs = roomTtlMs
    val addresses = listOf(
        DropFileAddress(
            name = "en0",
            address = "192.168.1.5",
            url = "http://192.168.1.5:3000",
            recommended = true,
            virtual = false
        )
    )
    val config = EngineConfig(webRoot = FileWebRoot(web), port = 3000, addresses = addresses, store = store)
    val engine = Engine(config) { joinUrl -> "data:image/png;base64,QR($joinUrl)" }
    return TestEngine(engine, root)
}
