// dropFile Host (Android) — in-memory room store (port of src/store.js and the
// iOS Core/RoomStore.swift implementation).

package app.dropfile.host.core

import java.io.File
import kotlin.math.ceil
import kotlin.math.roundToInt

class RoomStore(val config: StoreConfig) {
    val rooms: LinkedHashMap<String, Room> = LinkedHashMap()

    init {
        try {
            config.uploadsDir.mkdirs()
        } catch (_: Exception) {
        }
    }

    fun countRoomsForIp(ip: String?): Int = rooms.values.count { it.host.ip == ip }

    class CreatedRoom(val room: Room, val hostToken: String)

    fun createRoom(
        hostName: String,
        hostType: String,
        hostIp: String?,
        joinUrl: String = "",
        qrDataUrl: String = "",
        localOnly: Boolean = false
    ): CreatedRoom {
        if (rooms.size >= config.maxRooms) {
            throw DropFileException(status = 503, code = "SERVER_BUSY", key = "serverBusy")
        }
        if (countRoomsForIp(hostIp) >= config.maxActiveRoomsPerIp) {
            throw DropFileException(status = 429, code = "TOO_MANY_ROOMS", key = "tooManyRooms")
        }

        var code = DropFileUtil.randomRoomCode()
        while (rooms.containsKey(code)) code = DropFileUtil.randomRoomCode()

        val now = nowMs()
        val hostToken = DropFileUtil.randomToken()
        val dir = File(config.uploadsDir, code)
        if (!dir.exists() && !dir.mkdirs()) {
            throw DropFileException(status = 500, code = "INTERNAL_ERROR", key = "internalError")
        }

        val host = Participant(
            name = hostName,
            type = hostType,
            ip = hostIp,
            tokenHash = DropFileUtil.sha256(hostToken.toByteArray(Charsets.UTF_8)),
            joinedAt = now
        )
        val pairing = Pairing(code = DropFileUtil.randomPairingCode(), windowStart = now)
        val room = Room(
            code = code,
            createdAt = now,
            lastActivity = now,
            dir = dir,
            joinUrl = joinUrl,
            qrDataUrl = qrDataUrl,
            localOnly = localOnly,
            host = host,
            guest = null,
            pairing = pairing
        )
        rooms[code] = room
        return CreatedRoom(room, hostToken)
    }

    fun getRoom(code: String): Room? = rooms[code]

    fun touch(room: Room) {
        room.lastActivity = nowMs()
    }

    fun isExpired(room: Room, now: Double = nowMs()): Boolean {
        val disconnected = room.hostSockets.isEmpty() && room.guestSockets.isEmpty()
        return disconnected && (now - room.lastActivity > config.roomTtlMs)
    }

    fun takeRoom(code: String): Room? = rooms.remove(code)

    fun removeRoomFiles(room: Room) {
        try {
            room.dir.deleteRecursively()
        } catch (_: Exception) {
        }
    }

    fun verifyHost(room: Room, token: String?): Boolean =
        DropFileUtil.tokenMatches(token, room.host.tokenHash)

    fun verifyGuest(room: Room, token: String?): Boolean {
        val guest = room.guest ?: return false
        return DropFileUtil.tokenMatches(token, guest.tokenHash)
    }

    /** Maps any valid participant token to its role (the token alone decides). */
    fun resolveRole(room: Room, token: String?): Role? {
        if (token.isNullOrEmpty()) return null
        if (verifyHost(room, token)) return Role.HOST
        if (room.guest != null && verifyGuest(room, token)) return Role.GUEST
        return null
    }

    fun peerOnline(room: Room, role: Role): Boolean = room.sockets(role.peer()).isNotEmpty()

    fun regeneratePairingCode(room: Room): String {
        if (room.guest != null) {
            throw DropFileException(status = 409, code = "ALREADY_PAIRED", key = "alreadyPairedShort")
        }
        val code = DropFileUtil.randomPairingCode()
        room.pairing.code = code
        room.pairing.attempts = 0
        room.pairing.windowStart = nowMs()
        room.pairing.lockedUntil = 0.0
        touch(room)
        return code
    }

    fun pairGuest(room: Room, code: String?, guestName: String, guestType: String): String {
        val now = nowMs()
        if (room.guest != null) {
            throw DropFileException(status = 409, code = "ALREADY_PAIRED", key = "alreadyPairedLong")
        }

        if (room.pairing.lockedUntil > now) {
            val retryAfter = ceil((room.pairing.lockedUntil - now) / 1000.0).toInt()
            throw DropFileException(
                status = 429,
                code = "PAIR_LOCKED",
                key = "pairLocked",
                params = mapOf("seconds" to retryAfter),
                extra = mapOf("retryAfter" to retryAfter)
            )
        }

        if (now - room.pairing.windowStart > config.pairWindowMs) {
            room.pairing.attempts = 0
            room.pairing.windowStart = now
        }

        val entered = DropFileUtil.normalizePairingCode(code)
        if (entered.length != 6 || !DropFileUtil.codeEquals(entered, room.pairing.code)) {
            room.pairing.attempts += 1
            if (room.pairing.attempts >= config.pairMaxAttempts) {
                room.pairing.attempts = 0
                room.pairing.windowStart = now
                room.pairing.lockedUntil = now + config.pairLockMs
                val retryAfter = ceil(config.pairLockMs / 1000.0).toInt()
                throw DropFileException(
                    status = 429,
                    code = "PAIR_LOCKED",
                    key = "pairLockedOut",
                    params = mapOf("max" to config.pairMaxAttempts),
                    extra = mapOf("retryAfter" to retryAfter)
                )
            }
            val attemptsLeft = config.pairMaxAttempts - room.pairing.attempts
            throw DropFileException(
                status = 400,
                code = "INVALID_CODE",
                key = "invalidCode",
                params = mapOf("left" to attemptsLeft),
                extra = mapOf("attemptsLeft" to attemptsLeft)
            )
        }

        val guestToken = DropFileUtil.randomToken()
        room.guest = Participant(
            name = guestName,
            type = guestType,
            ip = null,
            tokenHash = DropFileUtil.sha256(guestToken.toByteArray(Charsets.UTF_8)),
            joinedAt = now
        )
        room.pairing.code = null
        room.pairing.attempts = 0
        room.pairing.lockedUntil = 0.0
        touch(room)
        return guestToken
    }

    fun assertCapacity(room: Room, incomingItems: Int = 1) {
        if (room.items.size + incomingItems > config.maxRoomItems) {
            throw DropFileException(status = 413, code = "ROOM_FULL", key = "roomFullShort")
        }
    }

    fun addText(room: Room, text: String, by: Role, name: String): RoomItem {
        assertCapacity(room, incomingItems = 1)
        val item = RoomItem(
            id = DropFileUtil.randomToken(bytes = 9),
            kind = "text",
            text = text,
            name = null,
            storedName = null,
            size = 0,
            mime = null,
            category = null,
            previewKind = null,
            at = nowMs(),
            fromRole = by.value,
            fromName = name
        )
        room.items.add(item)
        touch(room)
        return item
    }

    fun addUploadedFile(
        room: Room,
        originalName: String,
        storedName: String,
        size: Long,
        by: Role,
        name: String
    ): RoomItem {
        val cleanName = DropFileUtil.sanitizeFileName(originalName)
        val info = DropFileUtil.inspectFile(cleanName, size)
        val item = RoomItem(
            id = DropFileUtil.randomToken(bytes = 9),
            kind = "file",
            text = null,
            name = cleanName,
            storedName = File(storedName).name,
            size = size,
            mime = info.mime,
            category = info.category,
            previewKind = info.previewKind,
            at = nowMs(),
            fromRole = by.value,
            fromName = name
        )
        room.items.add(item)
        room.totalBytes += size
        touch(room)
        return item
    }

    fun findItem(room: Room, id: String): RoomItem? = room.items.firstOrNull { it.id == id }

    /** Resolves the on-disk file of a file item, refusing any path tricks. */
    fun fileFor(room: Room, item: RoomItem): File? {
        if (item.kind != "file") return null
        val stored = item.storedName ?: return null
        if (stored.isEmpty() || stored == "." || stored == "..") return null
        if (stored.contains('/') || stored.contains('\\')) return null
        return File(room.dir, stored)
    }

    // --- DTOs ---------------------------------------------------------------

    fun publicRoom(room: Room): Map<String, Any?> {
        val host = LinkedHashMap<String, Any?>()
        host["name"] = room.host.name
        host["type"] = room.host.type
        host["online"] = room.hostSockets.isNotEmpty()
        val ip = room.host.ip
        if (!ip.isNullOrEmpty()) host["ip"] = ip

        val guestValue: Any? = room.guest?.let { guest ->
            Json.obj(
                "name" to guest.name,
                "type" to guest.type,
                "online" to room.guestSockets.isNotEmpty()
            )
        }

        return Json.obj(
            "code" to room.code,
            "displayCode" to room.displayCode,
            "status" to if (room.guest != null) "paired" else "waiting",
            "host" to host,
            "guest" to guestValue,
            "createdAt" to room.createdAt,
            "ttlMinutes" to (config.roomTtlMs / 60_000.0).roundToInt()
        )
    }

    fun joinInfo(room: Room): Map<String, Any?> = Json.obj(
        "code" to room.code,
        "displayCode" to room.displayCode,
        "status" to if (room.guest != null) "paired" else "waiting",
        "host" to Json.obj("name" to room.host.name, "type" to room.host.type)
    )

    /** Item DTO for one participant: file URLs carry that participant's token. */
    fun itemFor(item: RoomItem, roomCode: String, token: String): Map<String, Any?> {
        val base = LinkedHashMap<String, Any?>()
        base["id"] = item.id
        base["kind"] = item.kind
        base["at"] = item.at
        base["from"] = Json.obj("role" to item.fromRole, "name" to item.fromName)
        if (item.kind == "text") {
            val text = item.text ?: ""
            base["text"] = text
            base["length"] = text.length
            return base
        }
        base["name"] = item.name ?: "file"
        base["size"] = item.size
        base["category"] = item.category ?: "other"
        base["previewKind"] = item.previewKind
        val query = "token=$token"
        base["downloadUrl"] = "/api/rooms/$roomCode/files/${item.id}/download?$query"
        val previewKind = item.previewKind
        if (!previewKind.isNullOrEmpty()) {
            base["previewUrl"] = "/api/rooms/$roomCode/files/${item.id}/preview?$query"
        }
        return base
    }

    fun buildState(room: Room, role: Role, token: String): MutableMap<String, Any?> {
        val state = LinkedHashMap<String, Any?>()
        state["role"] = role.value
        state["room"] = publicRoom(room)
        state["items"] = room.items.map { itemFor(it, room.code, token) }
        state["limits"] = Json.obj(
            "maxFileSize" to config.maxFileSize,
            "maxFilesPerSend" to config.maxFilesPerSend,
            "maxTextLength" to config.maxTextLength
        )
        if (role == Role.HOST) {
            state["pairingCode"] = if (room.guest == null) room.pairing.code else null
            state["joinUrl"] = room.joinUrl
            state["qrDataUrl"] = room.qrDataUrl
            state["localOnly"] = room.localOnly
        }
        return state
    }
}
