'use strict';

const fs = require('fs');
const path = require('path');

const {
  randomToken,
  randomRoomCode,
  formatRoomCode,
  randomPairingCode,
  normalizePairingCode,
  hashToken,
  tokenMatches,
  codeEquals,
  inspectFile,
  sanitizeFileName,
  MAX_TEXT_PREVIEW_BYTES
} = require('./util');

class StoreError extends Error {
  constructor(message, status, code, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

const ROLE_LABELS = { host: 'میزبان', guest: 'دستگاه دوم' };

/**
 * A room is a shared session between exactly two participants: the `host`
 * (who creates the room and shows the QR + pairing code) and the `guest`
 * (who joins with the room code and the 6-digit pairing code). After pairing
 * both roles have identical powers: each can send text/files and each can
 * download/preview everything that was shared in the room.
 */
class RoomStore {
  constructor(config) {
    this.config = config;
    this.rooms = new Map();
  }

  countRoomsForIp(ip) {
    let count = 0;
    for (const room of this.rooms.values()) {
      if (room.host.ip === ip) count += 1;
    }
    return count;
  }

  createRoom({ hostName, hostType, hostIp, joinUrl = '', qrDataUrl = '', localOnly = false }) {
    if (this.rooms.size >= this.config.maxRooms) {
      throw new StoreError('ظرفیت اتاق‌های فعال تکمیل است. لطفاً کمی بعد دوباره تلاش کن.', 503, 'SERVER_BUSY', {
        key: 'serverBusy'
      });
    }
    if (this.countRoomsForIp(hostIp) >= this.config.maxActiveRoomsPerIp) {
      throw new StoreError('تعداد اتاق‌های فعال این دستگاه زیاد است. ابتدا اتاق‌های قبلی را ببند.', 429, 'TOO_MANY_ROOMS', {
        key: 'tooManyRooms'
      });
    }

    let code = randomRoomCode();
    while (this.rooms.has(code)) code = randomRoomCode();

    const now = Date.now();
    const hostToken = randomToken(24);
    const dir = path.join(this.config.uploadsDir, code);
    fs.mkdirSync(dir, { recursive: true });

    const room = {
      code,
      createdAt: now,
      lastActivity: now,
      dir,
      joinUrl,
      qrDataUrl,
      localOnly,
      host: {
        name: hostName,
        type: hostType,
        ip: hostIp,
        tokenHash: hashToken(hostToken),
        joinedAt: now
      },
      guest: null,
      pairing: {
        code: randomPairingCode(),
        attempts: 0,
        windowStart: now,
        lockedUntil: 0
      },
      items: [],
      totalBytes: 0,
      hostSockets: new Set(),
      guestSockets: new Set()
    };

    this.rooms.set(code, room);
    return { room, hostToken };
  }

  getRoom(code) {
    return this.rooms.get(code) || null;
  }

  touch(room) {
    room.lastActivity = Date.now();
  }

  isExpired(room, now = Date.now()) {
    const disconnected = room.hostSockets.size === 0 && room.guestSockets.size === 0;
    return disconnected && now - room.lastActivity > this.config.roomTtlMs;
  }

  takeRoom(code) {
    const room = this.rooms.get(code) || null;
    if (room) this.rooms.delete(code);
    return room;
  }

  async removeRoomFiles(room) {
    if (!room || !room.dir) return;
    try {
      await fs.promises.rm(room.dir, { recursive: true, force: true });
    } catch (error) {
      console.error(`[dropFile] Could not remove files for room ${room.code}:`, error.message);
    }
  }

  verifyHost(room, token) {
    return Boolean(room) && tokenMatches(token, room.host.tokenHash);
  }

  verifyGuest(room, token) {
    return Boolean(room && room.guest) && tokenMatches(token, room.guest.tokenHash);
  }

  /**
   * Maps any valid participant token to its role. Clients never claim a role:
   * the token alone decides who they are.
   */
  resolveRole(room, token) {
    if (!room || typeof token !== 'string' || !token) return null;
    if (this.verifyHost(room, token)) return 'host';
    if (room.guest && this.verifyGuest(room, token)) return 'guest';
    return null;
  }

  participant(room, role) {
    if (!room) return null;
    if (role === 'host') return room.host;
    if (role === 'guest') return room.guest;
    return null;
  }

  socketsFor(room, role) {
    if (role === 'host') return room.hostSockets;
    if (role === 'guest') return room.guestSockets;
    return null;
  }

  peerOnline(room, role) {
    const peer = role === 'host' ? 'guest' : 'host';
    const sockets = this.socketsFor(room, peer);
    return Boolean(sockets && sockets.size > 0);
  }

  regeneratePairingCode(room) {
    if (room.guest) {
      throw new StoreError('این اتاق هم‌اکنون به یک دستگاه دیگر متصل است.', 409, 'ALREADY_PAIRED', {
        key: 'alreadyPairedShort'
      });
    }
    room.pairing.code = randomPairingCode();
    room.pairing.attempts = 0;
    room.pairing.windowStart = Date.now();
    room.pairing.lockedUntil = 0;
    this.touch(room);
    return room.pairing.code;
  }

  pairGuest(room, { code, guestName, guestType }) {
    const now = Date.now();
    const { pairMaxAttempts, pairLockMs, pairWindowMs } = this.config;

    if (room.guest) {
      throw new StoreError(
        'این اتاق هم‌اکنون به یک دستگاه دیگر متصل است. برای اتصال دستگاه جدید، اتاق فعلی را ببند و اتاق تازه‌ای بساز.',
        409,
        'ALREADY_PAIRED',
        { key: 'alreadyPairedLong' }
      );
    }

    const pairing = room.pairing;

    if (pairing.lockedUntil > now) {
      const retryAfter = Math.ceil((pairing.lockedUntil - now) / 1000);
      throw new StoreError(
        `تلاش‌های نادرست زیاد بود. لطفاً ${retryAfter} ثانیه دیگر دوباره تلاش کن یا از میزبان بخواه کد امنیتی را تازه کند.`,
        429,
        'PAIR_LOCKED',
        { retryAfter, key: 'pairLocked', params: { seconds: retryAfter } }
      );
    }

    if (now - pairing.windowStart > pairWindowMs) {
      pairing.attempts = 0;
      pairing.windowStart = now;
    }

    const entered = normalizePairingCode(code);
    if (entered.length !== 6 || !codeEquals(entered, pairing.code)) {
      pairing.attempts += 1;
      if (pairing.attempts >= pairMaxAttempts) {
        pairing.attempts = 0;
        pairing.windowStart = now;
        pairing.lockedUntil = now + pairLockMs;
        throw new StoreError(
          `کد امنیتی ${pairMaxAttempts} بار نادرست وارد شد. برای جلوگیری از حدس زدن، ورود کد برای مدتی قفل شد. از میزبان بخواه کد را تازه کند یا بعداً دوباره تلاش کن.`,
          429,
          'PAIR_LOCKED',
          {
            retryAfter: Math.ceil(pairLockMs / 1000),
            key: 'pairLockedOut',
            params: { max: pairMaxAttempts }
          }
        );
      }
      const attemptsLeft = pairMaxAttempts - pairing.attempts;
      throw new StoreError(
        `کد امنیتی نادرست است. ${attemptsLeft} تلاش دیگر باقی مانده است.`,
        400,
        'INVALID_CODE',
        { attemptsLeft, key: 'invalidCode', params: { left: attemptsLeft } }
      );
    }

    const guestToken = randomToken(24);
    room.guest = {
      name: guestName,
      type: guestType,
      tokenHash: hashToken(guestToken),
      joinedAt: now
    };
    room.pairing.code = null;
    room.pairing.attempts = 0;
    room.pairing.lockedUntil = 0;
    this.touch(room);
    return { guestToken };
  }

  assertCapacity(room, incomingItems = 1) {
    if (room.items.length + incomingItems > this.config.maxRoomItems) {
      throw new StoreError('ظرفیت این اتاق برای موارد بیشتر تکمیل شده است. برای ادامه، اتاق جدیدی بساز.', 413, 'ROOM_FULL', {
        key: 'roomFullShort'
      });
    }
  }

  /** `by` is `{ role, name }` of the participant who shared the item. */
  addText(room, text, by) {
    this.assertCapacity(room, 1);
    const item = {
      id: randomToken(9),
      kind: 'text',
      text,
      at: Date.now(),
      from: { role: by.role, name: by.name }
    };
    room.items.push(item);
    this.touch(room);
    return item;
  }

  addUploadedFile(room, file, by) {
    const originalName = sanitizeFileName(file.originalName);
    const info = inspectFile(originalName, file.size);
    const item = {
      id: randomToken(9),
      kind: 'file',
      name: originalName,
      storedName: path.basename(file.storedName),
      size: file.size,
      mime: info.mime,
      category: info.category,
      previewKind: info.previewKind,
      at: Date.now(),
      from: { role: by.role, name: by.name }
    };
    room.items.push(item);
    room.totalBytes += file.size;
    this.touch(room);
    return item;
  }

  findItem(room, itemId) {
    return room.items.find((item) => item.id === itemId) || null;
  }

  filePath(room, item) {
    if (!item || item.kind !== 'file') return null;
    const stored = path.basename(item.storedName);
    if (!stored || stored !== item.storedName) return null;
    return path.join(room.dir, stored);
  }

  async discardUploads(room, uploadedFiles = []) {
    await Promise.all(
      uploadedFiles.map(async (file) => {
        if (!file || !file.filename) return;
        try {
          await fs.promises.unlink(path.join(room.dir, path.basename(file.filename)));
        } catch {
          // The file may already have been removed by multer.
        }
      })
    );
  }

  publicRoom(room) {
    return {
      code: room.code,
      displayCode: formatRoomCode(room.code),
      status: room.guest ? 'paired' : 'waiting',
      host: {
        name: room.host.name,
        type: room.host.type,
        online: room.hostSockets.size > 0
      },
      guest: room.guest
        ? {
            name: room.guest.name,
            type: room.guest.type,
            online: room.guestSockets.size > 0
          }
        : null,
      createdAt: room.createdAt,
      ttlMinutes: Math.round(this.config.roomTtlMs / 60_000)
    };
  }

  joinInfo(room) {
    return {
      code: room.code,
      displayCode: formatRoomCode(room.code),
      status: room.guest ? 'paired' : 'waiting',
      host: {
        name: room.host.name,
        type: room.host.type
      }
    };
  }

  /**
   * Item DTO for one participant. Every participant receives working download
   * and preview URLs carrying their own token, so both sides can fetch files.
   */
  itemFor(item, roomCode, token) {
    const base = {
      id: item.id,
      kind: item.kind,
      at: item.at,
      from: item.from ? { role: item.from.role, name: item.from.name } : null
    };
    if (item.kind === 'text') {
      return { ...base, text: item.text, length: item.text.length };
    }

    const dto = {
      ...base,
      name: item.name,
      size: item.size,
      category: item.category,
      previewKind: item.previewKind
    };

    const query = `token=${encodeURIComponent(token || '')}`;
    dto.downloadUrl = `/api/rooms/${roomCode}/files/${item.id}/download?${query}`;
    if (item.previewKind) {
      dto.previewUrl = `/api/rooms/${roomCode}/files/${item.id}/preview?${query}`;
    }
    return dto;
  }

  buildState(room, role, token) {
    const state = {
      role,
      room: this.publicRoom(room),
      items: room.items.map((item) => this.itemFor(item, room.code, token)),
      limits: {
        maxFileSize: this.config.maxFileSize,
        maxFilesPerSend: this.config.maxFilesPerSend,
        maxTextLength: this.config.maxTextLength
      }
    };

    // Only the host (the device that shows the QR) needs the join details.
    if (role === 'host') {
      state.pairingCode = room.guest ? null : room.pairing.code;
      state.joinUrl = room.joinUrl;
      state.qrDataUrl = room.qrDataUrl;
      state.localOnly = room.localOnly;
    }

    return state;
  }
}

module.exports = { RoomStore, StoreError, MAX_TEXT_PREVIEW_BYTES, ROLE_LABELS };
