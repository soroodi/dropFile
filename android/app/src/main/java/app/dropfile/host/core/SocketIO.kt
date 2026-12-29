// dropFile Host (Android) — WebSocket frame codec + Engine.IO v4 / Socket.IO v5
// packet helpers. The web client connects with `transports: ['websocket']`, so
// only the WebSocket transport is implemented here (no long-polling).

package app.dropfile.host.core

import java.util.Base64

class WsFrame(val fin: Boolean, val opcode: Int, val payload: ByteArray)

class WsDecoder {
    private var buffer: ByteArray = ByteArray(0)
    private val maxFrameSize = 8 * 1024 * 1024

    fun append(data: ByteArray) {
        buffer += data
    }

    /** Returns the next complete frame, or null when more bytes are needed. */
    fun nextFrame(): WsFrame? {
        if (buffer.size < 2) return null
        val b0 = buffer[0].toInt() and 0xFF
        val b1 = buffer[1].toInt() and 0xFF
        val fin = (b0 and 0x80) != 0
        val opcode = b0 and 0x0F
        val masked = (b1 and 0x80) != 0
        var length = (b1 and 0x7F).toLong()
        var offset = 2
        if (length == 126L) {
            if (buffer.size < offset + 2) return null
            length = (((buffer[offset].toLong() and 0xFF) shl 8) or (buffer[offset + 1].toLong() and 0xFF))
            offset += 2
        } else if (length == 127L) {
            if (buffer.size < offset + 8) return null
            var value = 0L
            for (i in 0 until 8) {
                value = (value shl 8) or (buffer[offset + i].toLong() and 0xFF)
            }
            offset += 8
            if (value < 0 || value > maxFrameSize.toLong()) {
                buffer = ByteArray(0)
                return null
            }
            length = value
        }
        if (length > maxFrameSize) {
            buffer = ByteArray(0)
            return null
        }
        val len = length.toInt()
        val maskKey = ByteArray(4)
        if (masked) {
            if (buffer.size < offset + 4) return null
            System.arraycopy(buffer, offset, maskKey, 0, 4)
            offset += 4
        }
        if (buffer.size < offset + len) return null
        val payload = buffer.copyOfRange(offset, offset + len)
        if (masked) {
            for (i in payload.indices) {
                payload[i] = (payload[i].toInt() xor maskKey[i % 4].toInt()).toByte()
            }
        }
        buffer = buffer.copyOfRange(offset + len, buffer.size)
        return WsFrame(fin, opcode, payload)
    }
}

object Ws {
    const val OPCODE_CONTINUATION = 0x0
    const val OPCODE_TEXT = 0x1
    const val OPCODE_BINARY = 0x2
    const val OPCODE_CLOSE = 0x8
    const val OPCODE_PING = 0x9
    const val OPCODE_PONG = 0xA

    fun encodeFrame(opcode: Int, payload: ByteArray, fin: Boolean = true): ByteArray {
        val header = when {
            payload.size < 126 -> byteArrayOf(((if (fin) 0x80 else 0x00) or (opcode and 0x0F)).toByte(), payload.size.toByte())
            payload.size <= 0xFFFF -> byteArrayOf(
                ((if (fin) 0x80 else 0x00) or (opcode and 0x0F)).toByte(),
                126.toByte(),
                ((payload.size shr 8) and 0xFF).toByte(),
                (payload.size and 0xFF).toByte()
            )
            else -> {
                val out = ByteArray(10)
                out[0] = ((if (fin) 0x80 else 0x00) or (opcode and 0x0F)).toByte()
                out[1] = 127
                val value = payload.size.toLong()
                for (i in 0 until 8) {
                    out[2 + i] = ((value ushr (56 - 8 * i)) and 0xFF).toByte()
                }
                out
            }
        }
        return header + payload
    }

    fun textFrame(text: String): ByteArray = encodeFrame(OPCODE_TEXT, text.toByteArray(Charsets.UTF_8))

    fun pongFrame(payload: ByteArray): ByteArray = encodeFrame(OPCODE_PONG, payload)

    fun closeFrame(code: Int = 1000): ByteArray =
        encodeFrame(OPCODE_CLOSE, byteArrayOf(((code shr 8) and 0xFF).toByte(), (code and 0xFF).toByte()))

    /** Computes the `Sec-WebSocket-Accept` value for a handshake key. */
    fun acceptKey(key: String): String {
        val magic = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        val digest = DropFileUtil.sha1((key + magic).toByteArray(Charsets.UTF_8))
        return Base64.getEncoder().encodeToString(digest)
    }
}

sealed class SocketPacket {
    class Connect(val auth: Map<String, Any?>) : SocketPacket()
    object Disconnect : SocketPacket()
    class Event(val name: String, val args: List<Any?>) : SocketPacket()
    object Pong : SocketPacket()
    object Ping : SocketPacket()
    class Unknown(val text: String) : SocketPacket()
}

object SocketIO {
    const val PING_INTERVAL_MS = 25_000.0
    const val PING_TIMEOUT_MS = 20_000.0
    const val MAX_PAYLOAD = 1_000_000

    /** Engine.IO OPEN packet with the Socket.IO handshake details. */
    fun openPacket(engineSid: String): String {
        val payload = Json.obj(
            "sid" to engineSid,
            "upgrades" to emptyList<String>(),
            "pingInterval" to PING_INTERVAL_MS.toInt(),
            "pingTimeout" to PING_TIMEOUT_MS.toInt(),
            "maxPayload" to MAX_PAYLOAD
        )
        return "0" + Json.encode(payload)
    }

    fun connectAck(socketSid: String): String = "40" + Json.encode(Json.obj("sid" to socketSid))

    fun connectError(message: String): String = "44" + Json.encode(Json.obj("message" to message))

    fun eventPacket(name: String, args: List<Any?> = emptyList()): String {
        val array = ArrayList<Any?>(args.size + 1)
        array.add(name)
        array.addAll(args)
        return "42" + Json.encode(array)
    }

    const val DISCONNECT_PACKET = "41"
    const val PING_PACKET = "2"
    const val PONG_PACKET = "3"

    /** Parses one Engine.IO text packet coming from the browser. */
    fun parse(text: String): SocketPacket {
        if (text.isEmpty()) return SocketPacket.Unknown(text)
        return when (text[0]) {
            '3' -> SocketPacket.Pong
            '2' -> SocketPacket.Ping
            '1' -> SocketPacket.Disconnect
            '4' -> {
                if (text.length < 2) return SocketPacket.Unknown(text)
                val type = text[1]
                val payload = text.substring(2)
                when (type) {
                    '0' -> {
                        var auth: Map<String, Any?> = emptyMap()
                        if (payload.isNotEmpty()) {
                            val parsed = try {
                                Json.parse(payload)
                            } catch (e: Exception) {
                                null
                            }
                            @Suppress("UNCHECKED_CAST")
                            (parsed as? Map<String, Any?>)?.let { auth = it }
                        }
                        SocketPacket.Connect(auth)
                    }
                    '1' -> SocketPacket.Disconnect
                    '2' -> {
                        val parsed = try {
                            Json.parse(payload)
                        } catch (e: Exception) {
                            null
                        }
                        if (parsed is List<*> && parsed.firstOrNull() is String) {
                            SocketPacket.Event(parsed.first() as String, parsed.drop(1))
                        } else {
                            SocketPacket.Unknown(text)
                        }
                    }
                    else -> SocketPacket.Unknown(text)
                }
            }
            else -> SocketPacket.Unknown(text)
        }
    }
}
