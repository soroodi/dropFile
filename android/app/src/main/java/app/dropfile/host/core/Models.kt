// dropFile Host (Android) — room/participant/item models (mirrors src/store.js
// and the iOS Core/Models.swift implementation).

package app.dropfile.host.core

import java.io.File

enum class Role(val value: String) {
    HOST("host"),
    GUEST("guest");

    fun peer(): Role = if (this == HOST) GUEST else HOST

    companion object {
        fun from(value: String?): Role? = entries.firstOrNull { it.value == value }
    }
}

class Participant(
    var name: String,
    var type: String,
    var ip: String?,
    var tokenHash: ByteArray,
    var joinedAt: Double
)

class RoomItem(
    val id: String,
    val kind: String, // "text" | "file"
    val text: String?,
    val name: String?,
    val storedName: String?,
    val size: Long,
    val mime: String?,
    val category: String?,
    val previewKind: String?,
    val at: Double,
    val fromRole: String,
    val fromName: String
)

class Pairing(
    var code: String?,
    var attempts: Int = 0,
    var windowStart: Double,
    var lockedUntil: Double = 0.0
)

class Room(
    val code: String,
    val createdAt: Double,
    var lastActivity: Double,
    val dir: File,
    var joinUrl: String,
    var qrDataUrl: String,
    var localOnly: Boolean,
    val host: Participant,
    var guest: Participant?,
    val pairing: Pairing
) {
    val displayCode: String
        get() = DropFileUtil.formatRoomCode(code)

    val items: MutableList<RoomItem> = mutableListOf()
    var totalBytes: Long = 0

    val hostSockets: MutableSet<String> = mutableSetOf()
    val guestSockets: MutableSet<String> = mutableSetOf()

    fun participant(role: Role): Participant? = if (role == Role.HOST) host else guest

    fun sockets(role: Role): MutableSet<String> = if (role == Role.HOST) hostSockets else guestSockets

    fun addSocket(sid: String, role: Role) {
        sockets(role).add(sid)
    }

    fun removeSocket(sid: String, role: Role) {
        sockets(role).remove(sid)
    }

    val allSocketIds: Set<String>
        get() = hostSockets + guestSockets
}

class StoreConfig(
    var uploadsDir: File,
    var tempDir: File = File(System.getProperty("java.io.tmpdir") ?: "."),
    var maxRooms: Int = 300,
    var maxActiveRoomsPerIp: Int = 30,
    var maxRoomItems: Int = 1000,
    var maxRoomBytes: Long = 10L * 1024 * 1024 * 1024,
    var maxFileSize: Long = 2048L * 1024 * 1024,
    var maxFilesPerSend: Int = 10,
    var maxTextLength: Int = 50_000,
    var roomTtlMs: Double = 30 * 60 * 1000.0,
    var pairMaxAttempts: Int = 5,
    var pairLockMs: Double = 2 * 60 * 1000.0,
    var pairWindowMs: Double = 5 * 60 * 1000.0,
    var maxNameLength: Int = 40,
    var version: String = "2.0.0"
)

/** Error thrown by store/engine operations. Carries an HTTP status, a stable
 *  error code, and an optional localised message key + parameters. */
class DropFileException(
    val status: Int,
    val code: String,
    val key: String? = null,
    val params: Map<String, Any?> = emptyMap(),
    val extra: Map<String, Any?> = emptyMap(),
    val fallbackMessage: String = ""
) : Exception(code) {
    fun messageFor(lang: String): String {
        key?.let { return DropFileMessages.t(lang, it, params) }
        return fallbackMessage.ifEmpty { code }
    }
}

fun nowMs(): Double = System.currentTimeMillis().toDouble()
