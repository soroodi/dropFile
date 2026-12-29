'use strict';

const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const multer = require('multer');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const pkg = require('../package.json');
const { loadConfig } = require('./config');
const network = require('./network');
const {
  ROOM_CODE_RE,
  normalizeRoomCode,
  isValidRoomCode,
  formatRoomCode,
  sanitizeName,
  sanitizeFileName,
  decodeMulterName
} = require('./util');
const { RoomStore, StoreError } = require('./store');
const { resolveLang, formatLimit, t: translate } = require('./messages');

/** Localized message for the language requested by this request. */
function T(req, key, params) {
  return translate(resolveLang(req), key, params);
}

const CSP = [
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
].join('; ');

function cleanOrphanRoomDirs(uploadsDir) {
  let entries = [];
  try {
    entries = fs.readdirSync(uploadsDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !ROOM_CODE_RE.test(entry.name)) continue;
    try {
      fs.rmSync(path.join(uploadsDir, entry.name), { recursive: true, force: true });
    } catch {
      // A leftover directory will simply be ignored.
    }
  }
}

function bearerToken(req) {
  const header = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : '';
}

function queryString(value) {
  return typeof value === 'string' ? value : '';
}

function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
}

function jsonError(res, status, code, error, extra = {}) {
  return res.status(status).json({ error, code, ...extra });
}

async function createServer(overrides = {}) {
  const config = loadConfig(overrides);
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  if (config.cleanUploadsOnStart) cleanOrphanRoomDirs(config.uploadsDir);

  const store = new RoomStore(config);
  const app = express();
  app.disable('x-powered-by');

  const server = http.createServer(app);
  const io = new Server(server, {
    serveClient: true,
    maxHttpBufferSize: 1_000_000,
    pingInterval: 20_000,
    pingTimeout: 20_000
  });

  const indexFile = path.join(config.publicDir, 'index.html');
  const roomUpload = multer({
    storage: multer.diskStorage({
      destination(req, _file, cb) {
        cb(null, req.room.dir);
      },
      filename(_req, _file, cb) {
        cb(null, randomUUID());
      }
    }),
    limits: {
      fileSize: config.maxFileSize,
      files: config.maxFilesPerSend,
      fields: 4,
      parts: config.maxFilesPerSend + 4
    }
  });

  // ---------------------------------------------------------------------------
  // Security headers
  // ---------------------------------------------------------------------------
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', CSP);
    next();
  });

  // ---------------------------------------------------------------------------
  // Realtime helpers
  // ---------------------------------------------------------------------------
  const ROLE_CHANNEL_PREFIX = { host: 'h', guest: 'g' };
  const roleChannel = (role, code) => `${ROLE_CHANNEL_PREFIX[role]}:${code}`;
  const peerRole = (role) => (role === 'host' ? 'guest' : 'host');

  /** Emits a room-wide event to every socket of one role. */
  function emitToRole(room, role, event, payload) {
    io.to(roleChannel(role, room.code)).emit(event, payload);
  }

  /** Emits to the other participant(s) of the socket's role. */
  function emitToPeer(room, role, event, payload) {
    if (!room.guest) return;
    emitToRole(room, peerRole(role), event, payload);
  }

  /**
   * `item:new` payloads carry download/preview URLs built with each socket's
   * own token, so every participant in the room gets a personalized copy.
   */
  function emitItem(room, item) {
    for (const role of ['host', 'guest']) {
      for (const socketId of store.socketsFor(room, role)) {
        const socket = io.sockets.sockets.get(socketId);
        if (!socket) continue;
        socket.emit('item:new', store.itemFor(item, room.code, socket.data.token));
      }
    }
  }

  function sendSnapshot(socket, room) {
    socket.emit('room:snapshot', store.buildState(room, socket.data.role, socket.data.token));
  }

  function closeRoom(room, reason = 'closed') {
    if (!room || store.getRoom(room.code) !== room) return;
    store.takeRoom(room.code);

    const socketIds = new Set([...room.hostSockets, ...room.guestSockets]);
    for (const socketId of socketIds) {
      const socket = io.sockets.sockets.get(socketId);
      if (!socket) continue;
      socket.emit('room:closed', { reason });
      socket.disconnect(true);
    }
    room.hostSockets.clear();
    room.guestSockets.clear();
    void store.removeRoomFiles(room);
  }

  function runJanitor() {
    const now = Date.now();
    for (const room of [...store.rooms.values()]) {
      if (store.isExpired(room, now)) closeRoom(room, 'expired');
    }
  }

  const janitorTimer = setInterval(runJanitor, Math.max(250, config.janitorIntervalMs));
  janitorTimer.unref?.();

  // ---------------------------------------------------------------------------
  // Socket.IO authentication and presence
  // ---------------------------------------------------------------------------
  io.use((socket, next) => {
    const auth = socket.handshake.auth || {};
    const code = normalizeRoomCode(auth.roomCode);
    const room = store.getRoom(code);
    if (!room) return next(new Error('ROOM_NOT_FOUND'));

    // The token alone decides the role; clients never claim one.
    const token = typeof auth.token === 'string' ? auth.token : '';
    const role = store.resolveRole(room, token);
    if (!role) return next(new Error('UNAUTHORIZED'));

    socket.data.roomCode = code;
    socket.data.role = role;
    socket.data.token = token;
    return next();
  });

  io.on('connection', (socket) => {
    const room = store.getRoom(socket.data.roomCode);
    if (!room) {
      socket.emit('room:closed', { reason: 'expired' });
      socket.disconnect(true);
      return;
    }

    const { role } = socket.data;
    store.touch(room);

    store.socketsFor(room, role).add(socket.id);
    socket.join(roleChannel(role, room.code));
    sendSnapshot(socket, room);
    emitToPeer(room, role, 'peer:presence', { role, online: true });

    socket.on('room:touch', () => {
      const current = store.getRoom(socket.data.roomCode);
      if (current) store.touch(current);
    });

    socket.on('disconnect', () => {
      const current = store.getRoom(socket.data.roomCode);
      if (!current) return;
      const sockets = store.socketsFor(current, role);
      sockets.delete(socket.id);
      if (sockets.size === 0) emitToPeer(current, role, 'peer:presence', { role, online: false });
      store.touch(current);
    });
  });

  // ---------------------------------------------------------------------------
  // API middleware
  // ---------------------------------------------------------------------------
  app.use('/api', express.json({ limit: '256kb' }));

  function findRoomOr404(req, res) {
    const code = normalizeRoomCode(req.params.code);
    if (!isValidRoomCode(code)) {
      jsonError(res, 404, 'ROOM_NOT_FOUND', T(req, 'roomNotFound'));
      return null;
    }
    const room = store.getRoom(code);
    if (!room) {
      jsonError(res, 404, 'ROOM_NOT_FOUND', T(req, 'roomNotFound'));
      return null;
    }
    return room;
  }

  function participantToken(req) {
    // Query tokens are needed for <img>/<video>/<a download> URLs in the browser.
    return bearerToken(req) || queryString(req.query.token);
  }

  /** Any participant of the room (host or guest) may call these routes. */
  function participantAuth(req, res, next) {
    const room = findRoomOr404(req, res);
    if (!room) return;
    const token = participantToken(req);
    const role = store.resolveRole(room, token);
    if (!role) {
      return jsonError(res, 401, 'UNAUTHORIZED', T(req, 'unauthorized'));
    }
    req.room = room;
    req.role = role;
    req.authToken = token;
    return next();
  }

  /** Only the participant who created the room (the host) may call these routes. */
  function hostOnly(req, res, next) {
    if (req.role !== 'host') {
      return jsonError(res, 403, 'FORBIDDEN', T(req, 'forbiddenHostOnly'));
    }
    return next();
  }

  /** `{ role, name }` of the participant performing an action. */
  function actorOf(room, role) {
    const person = store.participant(room, role) || {};
    return { role, name: person.name || '' };
  }

  /** Sharing only starts once the second device has joined the room. */
  function requirePaired(req, res, next) {
    if (!req.room.guest) {
      return jsonError(res, 409, 'NOT_PAIRED', T(req, 'notPaired'));
    }
    return next();
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, name: 'dropFile', version: pkg.version });
  });

  app.get('/api/info', async (req, res) => {
    const port = req.socket.localPort || config.port;
    const addresses = await network.getAddresses(port);
    const recommendedBaseUrl = config.publicUrl || addresses[0]?.url || `http://localhost:${port}`;
    res.json({
      name: 'dropFile',
      version: pkg.version,
      port,
      addresses: addresses.map(({ name, address, url, recommended, virtual }) => ({ name, address, url, recommended, virtual })),
      recommendedBaseUrl,
      publicUrlConfigured: Boolean(config.publicUrl),
      limits: {
        maxFileSize: config.maxFileSize,
        maxFilesPerSend: config.maxFilesPerSend,
        maxRoomBytes: config.maxRoomBytes,
        maxTextLength: config.maxTextLength
      },
      roomTtlMinutes: Math.round(config.roomTtlMs / 60_000)
    });
  });

  app.post('/api/rooms', async (req, res) => {
    const body = req.body || {};
    const hostName = sanitizeName(body.name ?? body.hostName, T(req, 'defaultHostName'), config.maxNameLength);
    const hostType = sanitizeName(body.type ?? body.hostType, T(req, 'defaultDeviceName'), 30);
    const port = req.socket.localPort || config.port;
    const baseUrl = await network.pickBaseUrl(req, config, port);
    const localOnly = network.isLocalOnlyUrl(baseUrl);

    const { room, hostToken } = store.createRoom({
      hostName,
      hostType,
      hostIp: clientIp(req),
      joinUrl: '',
      qrDataUrl: '',
      localOnly
    });

    try {
      const joinUrl = `${baseUrl}/r/${room.code}`;
      const qrDataUrl = await QRCode.toDataURL(joinUrl, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 720,
        color: { dark: '#0b1b33ff', light: '#ffffffff' }
      });
      room.joinUrl = joinUrl;
      room.qrDataUrl = qrDataUrl;
    } catch (error) {
      store.takeRoom(room.code);
      await store.removeRoomFiles(room);
      throw error;
    }

    const state = store.buildState(room, 'host', hostToken);
    res.status(201).json({ ...state, hostToken });
  });

  app.get('/api/rooms/:code/public', (req, res) => {
    const room = findRoomOr404(req, res);
    if (!room) return;
    res.json(store.joinInfo(room));
  });

  app.post('/api/rooms/:code/pair', (req, res) => {
    const room = findRoomOr404(req, res);
    if (!room) return;

    const body = req.body || {};
    const guestName = sanitizeName(body.name, T(req, 'defaultGuestName'), config.maxNameLength);
    const guestType = sanitizeName(body.type, T(req, 'defaultDeviceName'), 30);
    const { guestToken } = store.pairGuest(room, {
      code: body.code,
      guestName,
      guestType
    });

    emitToRole(room, 'host', 'room:paired', {
      room: store.publicRoom(room),
      peer: { name: room.guest.name, type: room.guest.type, online: false }
    });

    res.json({ guestToken, ...store.buildState(room, 'guest', guestToken) });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const room = findRoomOr404(req, res);
    if (!room) return;

    const token = participantToken(req);
    const role = store.resolveRole(room, token);
    if (!role) {
      return jsonError(res, 401, 'UNAUTHORIZED', T(req, 'unauthorized'));
    }
    return res.json(store.buildState(room, role, token));
  });

  // ---------------------------------------------------------------------------
  // Shared room API — both participants can use everything below
  // ---------------------------------------------------------------------------
  app.post('/api/rooms/:code/regenerate-code', participantAuth, hostOnly, (req, res) => {
    const pairingCode = store.regeneratePairingCode(req.room);
    res.json({ pairingCode });
  });

  app.post('/api/rooms/:code/text', participantAuth, requirePaired, (req, res) => {
    const room = req.room;
    const raw = req.body?.text;
    if (typeof raw !== 'string') {
      return jsonError(res, 400, 'EMPTY_TEXT', T(req, 'emptyText'));
    }
    const text = raw.replace(/\r\n/g, '\n').trim();
    if (!text) {
      return jsonError(res, 400, 'EMPTY_TEXT', T(req, 'emptyText'));
    }
    if (text.length > config.maxTextLength) {
      return jsonError(res, 413, 'TEXT_TOO_LONG', T(req, 'textTooLong', { max: config.maxTextLength }));
    }

    const item = store.addText(room, text, actorOf(room, req.role));
    emitItem(room, item);
    res.status(201).json({ item: store.itemFor(item, room.code, req.authToken) });
  });

  function uploadPrecheck(req, _res, next) {
    const room = req.room;
    if (room.items.length >= config.maxRoomItems) {
      throw new StoreError('ظرفیت این اتاق برای موارد بیشتر تکمیل شده است. لطفاً اتاق جدیدی بساز.', 413, 'ROOM_FULL', {
        key: 'roomFull'
      });
    }
    const remaining = config.maxRoomBytes - room.totalBytes;
    const contentLength = Number(req.get('content-length') || 0);
    if (remaining <= 0 || (Number.isFinite(contentLength) && contentLength > remaining + 1024 * 1024)) {
      throw new StoreError('حجم فایل‌های این اتاق به حد مجاز رسیده است. لطفاً اتاق جدیدی بساز.', 413, 'ROOM_BYTES_FULL', {
        key: 'roomBytesFull'
      });
    }
    next();
  }

  app.post(
    '/api/rooms/:code/files',
    participantAuth,
    requirePaired,
    uploadPrecheck,
    roomUpload.array('files', config.maxFilesPerSend),
    async (req, res) => {
      const room = req.room;
      const uploaded = Array.isArray(req.files) ? req.files : [];
      if (!uploaded.length) {
        throw new StoreError('هیچ فایلی دریافت نشد.', 400, 'NO_FILE', { key: 'noFile' });
      }

      const incomingBytes = uploaded.reduce((sum, file) => sum + file.size, 0);
      const overCapacity = room.items.length + uploaded.length > config.maxRoomItems;
      const overBytes = room.totalBytes + incomingBytes > config.maxRoomBytes;
      if (overCapacity || overBytes) {
        await store.discardUploads(room, uploaded);
        throw new StoreError(
          overBytes
            ? 'حجم فایل‌های این اتاق به حد مجاز رسیده است. لطفاً اتاق جدیدی بساز.'
            : 'ظرفیت این اتاق برای موارد بیشتر تکمیل شده است. لطفاً اتاق جدیدی بساز.',
          413,
          overBytes ? 'ROOM_BYTES_FULL' : 'ROOM_FULL',
          { key: overBytes ? 'roomBytesFull' : 'roomFull' }
        );
      }

      const actor = actorOf(room, req.role);
      const created = [];
      for (const file of uploaded) {
        const originalName = decodeMulterName(file.originalname);
        const item = store.addUploadedFile(
          room,
          {
            originalName,
            storedName: file.filename,
            size: file.size
          },
          actor
        );
        created.push(item);
        emitItem(room, item);
      }

      res.status(201).json({
        items: created.map((item) => store.itemFor(item, room.code, req.authToken)),
        peerOnline: store.peerOnline(room, req.role)
      });
    }
  );

  // Either participant can end the shared room; this deletes the room and its files.
  app.delete('/api/rooms/:code', participantAuth, (req, res) => {
    closeRoom(req.room, 'closed');
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // File download / preview routes (either participant token)
  // ---------------------------------------------------------------------------
  app.get('/api/rooms/:code/files/:itemId/download', participantAuth, (req, res, next) => {
    const room = req.room;
    const item = store.findItem(room, String(req.params.itemId || ''));
    const filePath = item && item.kind === 'file' ? store.filePath(room, item) : null;
    if (!filePath || !fs.existsSync(filePath)) {
      return jsonError(res, 404, 'FILE_NOT_FOUND', T(req, 'fileNotFound'));
    }

    res.setHeader('Content-Type', item.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.download(filePath, sanitizeFileName(item.name), { headers: { 'Cache-Control': 'private, no-store' } }, (error) => {
      if (!error) return;
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error.code === 'ENOENT') {
        jsonError(res, 404, 'FILE_NOT_FOUND', T(req, 'fileNotFound'));
        return;
      }
      next(error);
    });
  });

  app.get('/api/rooms/:code/files/:itemId/preview', participantAuth, (req, res, next) => {
    const room = req.room;
    const item = store.findItem(room, String(req.params.itemId || ''));
    const filePath = item && item.kind === 'file' ? store.filePath(room, item) : null;
    if (!filePath || !fs.existsSync(filePath)) {
      return jsonError(res, 404, 'FILE_NOT_FOUND', T(req, 'fileNotFound'));
    }
    if (!item.previewKind) {
      return jsonError(res, 415, 'NOT_PREVIEWABLE', T(req, 'notPreviewable'));
    }

    res.setHeader('Content-Type', item.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.sendFile(filePath, { dotfiles: 'deny' }, (error) => {
      if (!error) return;
      if (res.headersSent) return;
      if (error.code === 'ENOENT') {
        jsonError(res, 404, 'FILE_NOT_FOUND', T(req, 'fileNotFound'));
        return;
      }
      next(error);
    });
  });

  // Unknown API routes should always answer with JSON.
  app.use('/api', (req, res) => {
    jsonError(res, 404, 'NOT_FOUND', T(req, 'apiNotFound'));
  });

  // ---------------------------------------------------------------------------
  // Static files and SPA routes
  // ---------------------------------------------------------------------------
  app.use(
    express.static(config.publicDir, {
      index: false,
      etag: true,
      setHeaders(res, filePath) {
        const base = path.basename(filePath);
        if (base === 'sw.js' || base.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
        }
      }
    })
  );

  function sendIndex(_req, res) {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  }

  app.get(['/', '/send', '/receive', '/r/:code'], sendIndex);

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/socket.io')) return next();
    return sendIndex(req, res);
  });

  // Final 404.
  app.use((req, res) => {
    jsonError(res, 404, 'NOT_FOUND', T(req, 'apiNotFound'));
  });

  // ---------------------------------------------------------------------------
  // Error handler
  // ---------------------------------------------------------------------------
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, _next) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }

    if (error instanceof StoreError) {
      const extra = {};
      if (Number.isFinite(error.retryAfter)) extra.retryAfter = error.retryAfter;
      if (Number.isFinite(error.attemptsLeft)) extra.attemptsLeft = error.attemptsLeft;
      const message = error.key ? T(req, error.key, error.params) : error.message;
      res.status(error.status).json({ error: message, code: error.code, ...extra });
      return;
    }

    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        jsonError(
          res,
          413,
          'FILE_TOO_LARGE',
          T(req, 'fileTooLarge', { limit: formatLimit(config.maxFileSize, resolveLang(req)) })
        );
        return;
      }
      if (['LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE', 'LIMIT_PART_COUNT', 'LIMIT_FIELD_COUNT'].includes(error.code)) {
        jsonError(res, 400, 'TOO_MANY_FILES', T(req, 'tooManyFiles'));
        return;
      }
      jsonError(res, 400, 'UPLOAD_ERROR', T(req, 'uploadError'));
      return;
    }

    if (error.type === 'entity.too.large') {
      jsonError(res, 413, 'BODY_TOO_LARGE', T(req, 'bodyTooLarge'));
      return;
    }
    if (error.type === 'entity.parse.failed') {
      jsonError(res, 400, 'BAD_JSON', T(req, 'badJson'));
      return;
    }

    if (config.logRequests) console.error('[dropFile] Unhandled error:', error);
    jsonError(res, 500, 'INTERNAL_ERROR', T(req, 'internalError'));
  });

  // ---------------------------------------------------------------------------
  // Start and shutdown
  // ---------------------------------------------------------------------------
  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(config.port, config.host, () => {
      server.off('error', onError);
      resolve();
    });
  });

  const actualPort = server.address().port;
  let closed = false;

  async function close() {
    if (closed) return;
    closed = true;
    clearInterval(janitorTimer);
    const openRooms = [...store.rooms.values()];
    for (const room of openRooms) {
      store.takeRoom(room.code);
    }
    io.disconnectSockets(true);
    await new Promise((resolve) => {
      try {
        io.close(() => resolve());
      } catch {
        resolve();
      }
    });
    if (server.listening) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
    for (const room of openRooms) {
      await store.removeRoomFiles(room);
    }
  }

  return { app, server, io, store, config, port: actualPort, close };
}

module.exports = { createServer, CSP, formatLimit, formatRoomCode };
