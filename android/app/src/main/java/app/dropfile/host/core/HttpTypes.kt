// dropFile Host (Android) — minimal HTTP request/response types shared by the
// engine (platform independent) and the socket server.

package app.dropfile.host.core

import java.io.File
import java.util.Locale

class DropFileHttpRequest(
    val method: String = "GET",
    target: String = "/",
    headers: Map<String, String> = emptyMap(),
    val body: ByteArray = ByteArray(0),
    val bodyFile: File? = null,
    val remoteIp: String = "127.0.0.1"
) {
    val target: String = target
    val headers: Map<String, String> = headers.entries.associate { it.key.lowercase(Locale.ROOT) to it.value }
    val path: String
    val query: Map<String, String>

    init {
        val parsed = DropFileHttp.parseTarget(target)
        path = parsed.first
        query = parsed.second
    }

    fun header(name: String): String? = headers[name.lowercase(Locale.ROOT)]
}

class DropFileHttpResponse(
    val status: Int,
    val headers: MutableMap<String, String> = LinkedHashMap(),
    val body: ByteArray? = null,
    val file: File? = null,
    val fileOffset: Long = 0,
    val fileLength: Long? = null,
    val closeConnection: Boolean = false
) {
    val contentLength: Long
        get() = fileLength ?: if (file != null) 0L else (body?.size ?: 0).toLong()
}

object DropFileHttp {
    const val JSON_LIMIT = 256 * 1024

    val csp: String = listOf(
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
    ).joinToString("; ")

    /** Headers applied to every response, mirroring the Express middleware. */
    val securityHeaders: Map<String, String> = linkedMapOf(
        "X-Content-Type-Options" to "nosniff",
        "X-Frame-Options" to "SAMEORIGIN",
        "Referrer-Policy" to "no-referrer",
        "Permissions-Policy" to "camera=(self), microphone=(), geolocation=()",
        "Content-Security-Policy" to csp
    )

    fun applySecurityHeaders(response: DropFileHttpResponse) {
        for ((key, value) in securityHeaders) {
            response.headers[key] = value
        }
    }

    fun statusText(status: Int): String = when (status) {
        101 -> "Switching Protocols"
        200 -> "OK"
        201 -> "Created"
        204 -> "No Content"
        206 -> "Partial Content"
        301 -> "Moved Permanently"
        302 -> "Found"
        304 -> "Not Modified"
        400 -> "Bad Request"
        401 -> "Unauthorized"
        403 -> "Forbidden"
        404 -> "Not Found"
        405 -> "Method Not Allowed"
        409 -> "Conflict"
        413 -> "Payload Too Large"
        415 -> "Unsupported Media Type"
        429 -> "Too Many Requests"
        500 -> "Internal Server Error"
        503 -> "Service Unavailable"
        else -> "OK"
    }

    /** Splits a request target into a decoded path and decoded query dictionary. */
    fun parseTarget(target: String): Pair<String, Map<String, String>> {
        val raw = if (target.isEmpty()) "/" else target
        val qIndex = raw.indexOf('?')
        val rawPath = if (qIndex >= 0) raw.substring(0, qIndex) else raw
        var path = DropFileUtil.percentDecode(rawPath, plusAsSpace = false)
        if (path.isEmpty()) path = "/"
        while (path.length > 1 && path.endsWith("/")) path = path.dropLast(1)
        val query = LinkedHashMap<String, String>()
        if (qIndex >= 0) {
            val queryString = raw.substring(qIndex + 1)
            for (pair in queryString.split('&')) {
                if (pair.isEmpty()) continue
                val eq = pair.indexOf('=')
                val rawKey = if (eq >= 0) pair.substring(0, eq) else pair
                val rawValue = if (eq >= 0) pair.substring(eq + 1) else ""
                val key = DropFileUtil.percentDecode(rawKey, plusAsSpace = true)
                val value = DropFileUtil.percentDecode(rawValue, plusAsSpace = true)
                if (key.isNotEmpty() && !query.containsKey(key)) query[key] = value
            }
        }
        return Pair(path, query)
    }

    fun headerValue(headers: Map<String, String>, name: String): String? =
        headers[name.lowercase(Locale.ROOT)]

    /** Extracts the multipart boundary from a Content-Type header. */
    fun multipartBoundary(contentType: String?): String? {
        if (contentType == null) return null
        for (part in contentType.split(';')) {
            val piece = part.trim()
            if (piece.lowercase(Locale.ROOT).startsWith("boundary=")) {
                var value = piece.substring("boundary=".length)
                if (value.length >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
                    value = value.substring(1, value.length - 1)
                }
                return if (value.isEmpty()) null else value
            }
        }
        return null
    }

    /** Parses a JSON object body (rejects oversized or malformed bodies). */
    fun jsonBody(request: DropFileHttpRequest): Map<String, Any?> {
        if (request.body.size > JSON_LIMIT) {
            throw DropFileException(status = 413, code = "BODY_TOO_LARGE", key = "bodyTooLarge")
        }
        if (request.body.isEmpty()) return emptyMap()
        val parsed: Any? = try {
            Json.parse(String(request.body, Charsets.UTF_8))
        } catch (e: Exception) {
            throw DropFileException(status = 400, code = "BAD_JSON", key = "badJson")
        }
        @Suppress("UNCHECKED_CAST")
        return (parsed as? Map<String, Any?>) ?: emptyMap()
    }

    fun json(status: Int, payload: Any?, extraHeaders: Map<String, String> = emptyMap()): DropFileHttpResponse {
        val headers = LinkedHashMap<String, String>(extraHeaders)
        headers["Content-Type"] = "application/json; charset=utf-8"
        headers["Cache-Control"] = "no-store"
        return DropFileHttpResponse(status = status, headers = headers, body = Json.encode(payload).toByteArray(Charsets.UTF_8))
    }

    fun error(status: Int, code: String, message: String, extra: Map<String, Any?> = emptyMap()): DropFileHttpResponse {
        val payload = LinkedHashMap<String, Any?>()
        payload["error"] = message
        payload["code"] = code
        for ((key, value) in extra) payload[key] = value
        return json(status, payload)
    }

    fun text(
        status: Int,
        body: String,
        contentType: String = "text/plain; charset=utf-8",
        extraHeaders: Map<String, String> = emptyMap()
    ): DropFileHttpResponse {
        val headers = LinkedHashMap<String, String>(extraHeaders)
        headers["Content-Type"] = contentType
        return DropFileHttpResponse(status = status, headers = headers, body = body.toByteArray(Charsets.UTF_8))
    }

    fun empty(status: Int, headers: Map<String, String> = emptyMap()): DropFileHttpResponse =
        DropFileHttpResponse(status = status, headers = LinkedHashMap(headers), body = ByteArray(0))
}
