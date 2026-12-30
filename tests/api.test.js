'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { io: ioClient } = require('socket.io-client');

const { createServer } = require('../src/app');
const { normalizeRoomCode, formatRoomCode, inspectFile } = require('../src/util');

const ROOM_ALPHABET_RE = /^[2-9A-HJ-NP-Z]{8}$/;
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dropfile-test-'));

let app;
let baseUrl;

function makeUploadsDir(name) {
  const dir = path.join(tempRoot, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function api(pathname, { method = 'GET', token, body, headers = {}, raw = false } = {}) {
  const requestHeaders = { ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;

  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(`${baseUrl}${pathname}`, { method, headers: requestHeaders, body: payload, redirect: 'manual' });
  if (raw) return res;
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { res, status: res.status, data, text };
}

async function createRoom(overrides = {}) {
  const { status, data } = await api('/api/rooms', {
    method: 'POST',
    body: { name: overrides.name || 'لپ‌تاپ تست', type: overrides.type || 'کامپیوتر ویندوز' }
  });
  assert.equal(status, 201);
  return data;
}

/** Creates a room and pairs a guest, returning everything a test needs. */
async function pairedRoom(overrides = {}) {
  const host = await createRoom(overrides);
  const code = host.room.code;
  const pair = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    body: {
      code: host.pairingCode,
      name: overrides.guestName || 'گوشی مهمان',
      type: overrides.guestType || 'آیفون'
    }
  });
  assert.equal(pair.status, 200);
  return {
    code,
    hostToken: host.hostToken,
    guestToken: pair.data.guestToken,
    hostName: host.room.host.name,
    guestName: pair.data.room.guest.name,
    joinUrl: host.joinUrl,
    pair
  };
}

function wrongCodeFor(code) {
  return String((Number(code) + 1) % 1_000_000).padStart(6, '0');
}

function makeForm(files) {
  const form = new FormData();
  for (const file of files) {
    const blob = new Blob([file.content], { type: file.type || 'application/octet-stream' });
    form.append('files', blob, file.name);
  }
  return form;
}

function upload(code, token, files) {
  return api(`/api/rooms/${code}/files`, { method: 'POST', token, body: makeForm(files) });
}

function waitFor(socket, event, predicate = () => true, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for "${event}"`));
    }, timeout);
    function handler(payload) {
      let matches = false;
      try {
        matches = predicate(payload);
      } catch {
        matches = false;
      }
      if (!matches) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}

function openSocket(auth) {
  return ioClient(baseUrl, {
    auth,
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    timeout: 4000
  });
}

async function connectSocket(auth) {
  const socket = openSocket(auth);
  const snapshotPromise = waitFor(socket, 'room:snapshot');
  snapshotPromise.catch(() => {});
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 5000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once('connect_error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  const snapshot = await snapshotPromise;
  return { socket, snapshot };
}

async function expectSocketRejected(auth, expectedMessage) {
  const socket = openSocket(auth);
  try {
    const error = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Expected connect_error, socket connected instead')), 4000);
      socket.once('connect', () => {
        clearTimeout(timer);
        reject(new Error('Socket unexpectedly connected'));
      });
      socket.once('connect_error', (err) => {
        clearTimeout(timer);
        resolve(err);
      });
    });
    assert.equal(error.message, expectedMessage);
  } finally {
    socket.close();
  }
}

async function eventually(check, { timeout = 3000, interval = 40 } = {}) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeout) {
    try {
      const result = await check();
      if (result !== false) return result;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  if (lastError) throw lastError;
  throw new Error('Condition was not met in time');
}

test.before(async () => {
  app = await createServer({
    port: 0,
    host: '127.0.0.1',
    uploadsDir: makeUploadsDir('main'),
    cleanUploadsOnStart: false,
    roomTtlMs: 10 * 60 * 1000,
    janitorIntervalMs: 60 * 60 * 1000,
    maxFileSize: 1024 * 1024,
    maxRoomBytes: 4 * 1024 * 1024,
    maxFilesPerSend: 3,
    pairMaxAttempts: 5,
    pairLockMs: 2000,
    maxRooms: 200,
    maxActiveRoomsPerIp: 200
  });
  baseUrl = `http://127.0.0.1:${app.port}`;
});

test.after(async () => {
  if (app) await app.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------
test('util: room codes exclude ambiguous characters and normalize Persian digits', () => {
  assert.match(normalizeRoomCode('k7m2-p9qx'), ROOM_ALPHABET_RE);
  assert.equal(normalizeRoomCode('k7m2-p9qx'), 'K7M2P9QX');
  assert.equal(normalizeRoomCode('۲۳۴۵-۶۷۸۹'), '23456789');
  assert.equal(formatRoomCode('K7M2P9QX'), 'K7M2-P9QX');
  assert.equal(inspectFile('report.PDF', 100).previewKind, 'pdf');
  assert.equal(inspectFile('evil.svg', 100).previewKind, null);
  assert.equal(inspectFile('evil.html', 100).previewKind, null);
  assert.equal(inspectFile('notes.txt', 100).category, 'text');
  assert.equal(inspectFile('notes.txt', 600 * 1024).previewKind, null);
  assert.equal(inspectFile('clip.MP4', 100).category, 'video');
});

// ---------------------------------------------------------------------------
// Basics, headers, SPA
// ---------------------------------------------------------------------------
test('health, info, security headers and SPA fallbacks', async () => {
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.name, 'dropFile');

  const info = await api('/api/info');
  assert.equal(info.status, 200);
  assert.ok(info.data.limits.maxFileSize >= 1024 * 1024);
  assert.ok(Array.isArray(info.data.addresses));
  assert.equal(typeof info.data.recommendedBaseUrl, 'string');

  for (const route of ['/', '/send', '/receive', '/r/K7M2P9QX', '/some/unknown/path']) {
    const page = await api(route, { raw: true });
    assert.equal(page.status, 200, route);
    assert.match(page.headers.get('content-type') || '', /text\/html/);
    const html = await page.text();
    // English + dark theme are the defaults (Persian is opt-in).
    assert.match(html, /<html lang="en" dir="ltr" data-theme="dark"/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
    assert.match(page.headers.get('content-security-policy') || '', /default-src 'self'/);
    assert.match(page.headers.get('content-security-policy') || '', /script-src 'self'/);
  }

  const unknownApi = await api('/api/does-not-exist');
  assert.equal(unknownApi.status, 404);
  assert.equal(unknownApi.data.code, 'NOT_FOUND');

  const css = await api('/css/style.css', { raw: true });
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') || '', /text\/css/);

  const roomJs = await api('/js/room.js', { raw: true });
  assert.equal(roomJs.status, 200);
  assert.match(roomJs.headers.get('content-type') || '', /javascript/);

  const sw = await api('/sw.js', { raw: true });
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('cache-control') || '', /no-cache/);
  const swText = await sw.text();
  assert.match(swText, /'v10'/);
  assert.match(swText, /\/js\/i18n\.js/);
  assert.match(swText, /\/vendor\/socket\.io\.min\.js/);

  // Defaults: English UI and dark theme; manifest follows the English default.
  const manifest = await api('/manifest.webmanifest', { raw: true });
  const manifestData = JSON.parse(await manifest.text());
  assert.equal(manifestData.lang, 'en');
  assert.equal(manifestData.dir, 'ltr');
  assert.equal(manifestData.short_name, 'dropFile');
  assert.equal(manifestData.shortcuts.length, 2);
  const i18nSource = await (await api('/js/i18n.js', { raw: true })).text();
  assert.match(i18nSource, /return 'en';/);
  const themeInit = await (await api('/js/theme-init.js', { raw: true })).text();
  assert.match(themeInit, /var theme = stored === 'light' \|\| stored === 'dark' \? stored : 'dark';/);
  assert.match(themeInit, /var lang = 'en';/);

  // The Socket.IO browser client is served from our own static assets so the
  // embedded iOS server (which only implements the WebSocket transport) can
  // serve it too.
  const socketClient = await api('/vendor/socket.io.min.js', { raw: true });
  assert.equal(socketClient.status, 200);
  assert.match(await socketClient.text(), /socket\.io/);

  const i18nJs = await api('/js/i18n.js', { raw: true });
  assert.equal(i18nJs.status, 200);
  assert.match(await i18nJs.text(), /export function setLang/);

  // Phones must not be able to zoom (it breaks the responsive layout).
  const indexHtml = await api('/', { raw: true });
  const html = await indexHtml.text();
  assert.match(html, /name="viewport"[^>]*user-scalable=no/);
  assert.match(html, /name="viewport"[^>]*maximum-scale=1/);
});

// ---------------------------------------------------------------------------
// Room creation
// ---------------------------------------------------------------------------
test('creating a room returns host state, pairing code, QR and join URL', async () => {
  const room = await createRoom({ name: '  لپ‌تاپ   علی  ' });

  assert.match(room.room.code, ROOM_ALPHABET_RE);
  assert.equal(room.room.displayCode, formatRoomCode(room.room.code));
  assert.equal(room.room.status, 'waiting');
  assert.equal(room.room.host.name, 'لپ‌تاپ علی');
  assert.equal(room.room.guest, null);
  assert.equal(room.role, 'host');
  assert.equal(typeof room.hostToken, 'string');
  assert.ok(room.hostToken.length >= 24);
  assert.equal(room.guestToken, undefined);
  assert.match(String(room.pairingCode), /^\d{6}$/);
  assert.ok(room.joinUrl.endsWith(`/r/${room.room.code}`));
  assert.match(room.joinUrl, /^https?:\/\//);
  assert.match(room.qrDataUrl, /^data:image\/png;base64,/);
  assert.equal(typeof room.localOnly, 'boolean');
  assert.equal(room.limits.maxFileSize, 1024 * 1024);
  assert.deepEqual(room.items, []);
  assert.ok(fs.existsSync(path.join(app.config.uploadsDir, room.room.code)));

  // Legacy field names are also accepted when creating a room.
  const legacy = await api('/api/rooms', {
    method: 'POST',
    body: { hostName: 'مرورگر قدیمی', hostType: 'تبلت' }
  });
  assert.equal(legacy.status, 201);
  assert.equal(legacy.data.room.host.name, 'مرورگر قدیمی');
  assert.equal(legacy.data.room.host.type, 'تبلت');
});

test('public join info is minimal and room state requires a valid token', async () => {
  const room = await createRoom({ name: 'PC Office' });
  const code = room.room.code;

  const join = await api(`/api/rooms/${code}/public`);
  assert.equal(join.status, 200);
  assert.equal(join.data.status, 'waiting');
  assert.equal(join.data.displayCode, room.room.displayCode);
  assert.equal(join.data.host.name, 'PC Office');
  assert.equal(join.data.host.type, 'کامپیوتر ویندوز');
  assert.equal(join.data.pairingCode, undefined);
  assert.equal(join.data.hostToken, undefined);
  assert.equal(join.data.host.tokenHash, undefined);
  assert.equal(join.data.joinUrl, undefined);
  assert.equal(join.data.qrDataUrl, undefined);
  assert.equal(join.data.guest, undefined);

  // Also accepts lowercase / dashed codes.
  const joinLower = await api(`/api/rooms/${formatRoomCode(code).toLowerCase()}/public`);
  assert.equal(joinLower.status, 200);
  assert.equal(joinLower.data.code, code);

  assert.equal((await api(`/api/rooms/${code}`)).status, 401);
  assert.equal((await api(`/api/rooms/${code}`, { token: 'not-a-real-token' })).status, 401);
  // A token in the query string also authenticates (used by <img>/<a> URLs).
  assert.equal((await api(`/api/rooms/${code}?token=${room.hostToken}`)).status, 200);
  // The retired role-specific header must no longer authenticate.
  const legacyHeader = await api(`/api/rooms/${code}`, { headers: { 'x-receiver-token': room.hostToken } });
  assert.equal(legacyHeader.status, 401);

  const hostState = await api(`/api/rooms/${code}`, { token: room.hostToken });
  assert.equal(hostState.data.role, 'host');
  assert.equal(hostState.data.pairingCode, room.pairingCode);
  assert.equal(hostState.data.joinUrl, room.joinUrl);
  assert.equal(hostState.data.localOnly, room.localOnly);

  assert.equal((await api('/api/rooms/ZZZZZZZZ/public')).status, 404);
  assert.equal((await api('/api/rooms/AB/public')).status, 404);
});

// ---------------------------------------------------------------------------
// Pairing, lockout, regenerate
// ---------------------------------------------------------------------------
test('pairing: wrong codes, lockout after 5 attempts, regenerate resets lock', async () => {
  const room = await createRoom();
  const code = room.room.code;
  const wrong = wrongCodeFor(room.pairingCode);

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const res = await api(`/api/rooms/${code}/pair`, {
      method: 'POST',
      body: { code: wrong, name: 'گوشی', type: 'آیفون' }
    });
    assert.equal(res.status, 400);
    assert.equal(res.data.code, 'INVALID_CODE');
    assert.equal(res.data.attemptsLeft, 5 - attempt);
  }

  const fifth = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    body: { code: wrong, name: 'گوشی', type: 'آیفون' }
  });
  assert.equal(fifth.status, 429);
  assert.equal(fifth.data.code, 'PAIR_LOCKED');
  assert.ok(fifth.data.retryAfter >= 1 && fifth.data.retryAfter <= 2);

  // Even the right code is rejected while locked.
  const lockedCorrect = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    body: { code: room.pairingCode, name: 'گوشی', type: 'آیفون' }
  });
  assert.equal(lockedCorrect.status, 429);
  assert.equal(lockedCorrect.data.code, 'PAIR_LOCKED');

  // Regenerate requires the host token.
  assert.equal((await api(`/api/rooms/${code}/regenerate-code`, { method: 'POST' })).status, 401);
  assert.equal((await api(`/api/rooms/${code}/regenerate-code`, { method: 'POST', token: 'nope' })).status, 401);
  const regen = await api(`/api/rooms/${code}/regenerate-code`, { method: 'POST', token: room.hostToken });
  assert.equal(regen.status, 200);
  assert.match(regen.data.pairingCode, /^\d{6}$/);
  assert.notEqual(regen.data.pairingCode, room.pairingCode);

  // The old code is now invalid (counts as a fresh failed attempt).
  const oldCode = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    body: { code: wrongCodeFor(regen.data.pairingCode), name: 'گوشی' }
  });
  assert.equal(oldCode.status, 400);
  assert.equal(oldCode.data.attemptsLeft, 4);

  // The new code works, even with Persian digits and spaces.
  const persian = regen.data.pairingCode.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  const ok = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    body: { code: `${persian.slice(0, 3)} ${persian.slice(3)}`, name: 'گوشی سارا', type: 'آیفون' }
  });
  assert.equal(ok.status, 200);
  assert.equal(typeof ok.data.guestToken, 'string');
  assert.ok(ok.data.guestToken.length >= 24);
  assert.equal(ok.data.role, 'guest');
  assert.equal(ok.data.room.status, 'paired');
  assert.equal(ok.data.room.guest.name, 'گوشی سارا');
  assert.equal(ok.data.pairingCode, undefined);
  assert.equal(ok.data.joinUrl, undefined);
  assert.equal(ok.data.qrDataUrl, undefined);

  // A second guest cannot join a paired room.
  const again = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    body: { code: regen.data.pairingCode, name: 'مهاجم' }
  });
  assert.equal(again.status, 409);
  assert.equal(again.data.code, 'ALREADY_PAIRED');

  // Regenerating after pairing is rejected: ALREADY_PAIRED for the host, 403 for the guest.
  const regenPaired = await api(`/api/rooms/${code}/regenerate-code`, { method: 'POST', token: room.hostToken });
  assert.equal(regenPaired.status, 409);
  assert.equal(regenPaired.data.code, 'ALREADY_PAIRED');
  const regenByGuest = await api(`/api/rooms/${code}/regenerate-code`, { method: 'POST', token: ok.data.guestToken });
  assert.equal(regenByGuest.status, 403);
  assert.equal(regenByGuest.data.code, 'FORBIDDEN');

  // Public info now hides the pairing flow and never exposes the guest.
  const join = await api(`/api/rooms/${code}/public`);
  assert.equal(join.data.status, 'paired');
  assert.equal(join.data.guest, undefined);
  assert.equal(join.data.host.name, room.room.host.name);

  const hostState = await api(`/api/rooms/${code}`, { token: room.hostToken });
  assert.equal(hostState.data.role, 'host');
  assert.equal(hostState.data.room.status, 'paired');
  assert.equal(hostState.data.room.guest.name, 'گوشی سارا');
  assert.equal(hostState.data.pairingCode, null);

  const guestState = await api(`/api/rooms/${code}`, { token: ok.data.guestToken });
  assert.equal(guestState.status, 200);
  assert.equal(guestState.data.role, 'guest');
  assert.equal(guestState.data.room.host.name, room.room.host.name);
  assert.equal(guestState.data.pairingCode, undefined);
  assert.equal(guestState.data.qrDataUrl, undefined);

  // Tokens are scoped to their own room: one room's guest token is useless on another.
  const room2 = await createRoom();
  const foreignToken = await api(`/api/rooms/${room2.room.code}/regenerate-code`, {
    method: 'POST',
    token: ok.data.guestToken
  });
  assert.equal(foreignToken.status, 401);
  assert.equal(foreignToken.data.code, 'UNAUTHORIZED');
});

// ---------------------------------------------------------------------------
// Text messages
// ---------------------------------------------------------------------------
test('text messages: paired-only, validation, both sides can send, attribution DTOs', async () => {
  const host = await createRoom({ name: 'میز کار' });
  const code = host.room.code;

  // Before pairing the room is read-only: guests cannot join yet, hosts cannot send.
  const early = await api(`/api/rooms/${code}/text`, { method: 'POST', token: host.hostToken, body: { text: 'زودتر از موعد' } });
  assert.equal(early.status, 409);
  assert.equal(early.data.code, 'NOT_PAIRED');
  const earlyUpload = await upload(code, host.hostToken, [{ name: 'a.txt', content: 'nope' }]);
  assert.equal(earlyUpload.status, 409);
  assert.equal(earlyUpload.data.code, 'NOT_PAIRED');

  const pair = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    body: { code: host.pairingCode, name: 'گوشی سارا', type: 'آیفون' }
  });
  const { hostToken, guestToken } = { hostToken: host.hostToken, guestToken: pair.data.guestToken };

  const empty = await api(`/api/rooms/${code}/text`, { method: 'POST', token: hostToken, body: { text: '   \n  ' } });
  assert.equal(empty.status, 400);
  assert.equal(empty.data.code, 'EMPTY_TEXT');

  const missing = await api(`/api/rooms/${code}/text`, { method: 'POST', token: hostToken, body: {} });
  assert.equal(missing.status, 400);

  const wrongAuth = await api(`/api/rooms/${code}/text`, { method: 'POST', token: 'not-a-token', body: { text: 'hi' } });
  assert.equal(wrongAuth.status, 401);

  const noAuth = await api(`/api/rooms/${code}/text`, { method: 'POST', body: { text: 'hi' } });
  assert.equal(noAuth.status, 401);

  const tooLong = await api(`/api/rooms/${code}/text`, {
    method: 'POST',
    token: hostToken,
    body: { text: 'x'.repeat(50_001) }
  });
  assert.equal(tooLong.status, 413);
  assert.equal(tooLong.data.code, 'TEXT_TOO_LONG');

  const longButAllowed = await api(`/api/rooms/${code}/text`, {
    method: 'POST',
    token: hostToken,
    body: { text: 'a'.repeat(50_000) }
  });
  assert.equal(longButAllowed.status, 201);
  assert.equal(longButAllowed.data.item.from.role, 'host');

  const sent = await api(`/api/rooms/${code}/text`, {
    method: 'POST',
    token: hostToken,
    body: { text: 'سلام! این یک «متن تست» است.\r\nخط دوم 🎉' }
  });
  assert.equal(sent.status, 201);
  assert.equal(sent.data.item.kind, 'text');
  assert.equal(sent.data.item.text, 'سلام! این یک «متن تست» است.\nخط دوم 🎉');
  assert.equal(typeof sent.data.item.id, 'string');
  assert.equal(sent.data.item.length, sent.data.item.text.length);
  assert.equal(sent.data.item.downloadUrl, undefined);
  assert.deepEqual(sent.data.item.from, { role: 'host', name: 'میز کار' });

  // The guest can send text too, and it is attributed to the guest.
  const reply = await api(`/api/rooms/${code}/text`, {
    method: 'POST',
    token: guestToken,
    body: { text: 'جواب از گوشی' }
  });
  assert.equal(reply.status, 201);
  assert.deepEqual(reply.data.item.from, { role: 'guest', name: 'گوشی سارا' });

  // Both participants see the same room items in chronological order.
  for (const token of [hostToken, guestToken]) {
    const state = await api(`/api/rooms/${code}`, { token });
    assert.equal(state.data.items.length, 3);
    assert.equal(state.data.items[0].text.length, 50_000);
    assert.equal(state.data.items[1].text, sent.data.item.text);
    assert.equal(state.data.items[1].from.role, 'host');
    assert.equal(state.data.items[2].text, 'جواب از گوشی');
    assert.equal(state.data.items[2].from.role, 'guest');
    assert.equal(state.data.items[2].from.name, 'گوشی سارا');
  }

  // XSS payloads stay plain text.
  const xss = await api(`/api/rooms/${code}/text`, {
    method: 'POST',
    token: guestToken,
    body: { text: '<img src=x onerror=alert(1)>' }
  });
  assert.equal(xss.data.item.text, '<img src=x onerror=alert(1)>');
  assert.deepEqual(xss.data.item.from, { role: 'guest', name: 'گوشی سارا' });
});

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------
test('file upload: both participants upload, UTF-8 names, previews, downloads, auth headers', async () => {
  const { code, hostToken, guestToken } = await pairedRoom({ name: 'لپ‌تاپ علی', guestName: 'گوشی سارا' });

  const noAuth = await upload(code, '', [{ name: 'a.txt', content: 'nope' }]);
  assert.equal(noAuth.status, 401);

  const badAuth = await upload(code, 'not-a-real-token', [{ name: 'a.txt', content: 'nope' }]);
  assert.equal(badAuth.status, 401);

  const emptyForm = await api(`/api/rooms/${code}/files`, { method: 'POST', token: hostToken, body: new FormData() });
  assert.equal(emptyForm.status, 400);
  assert.equal(emptyForm.data.code, 'NO_FILE');

  const textContent = 'سلام دنیا\nline two\n<script>alert(1)</script>';
  const up = await upload(code, hostToken, [
    { name: 'یادداشت سفر.txt', content: textContent, type: 'text/plain' },
    { name: 'report.final.pdf', content: '%PDF-1.4 fake pdf body', type: 'application/pdf' }
  ]);
  assert.equal(up.status, 201);
  assert.equal(up.data.items.length, 2);
  assert.equal(up.data.peerOnline, false);

  const [txt, pdf] = up.data.items;
  assert.equal(txt.name, 'یادداشت سفر.txt');
  assert.equal(txt.kind, 'file');
  assert.equal(txt.category, 'text');
  assert.equal(txt.previewKind, 'text');
  assert.equal(txt.size, Buffer.byteLength(textContent));
  assert.deepEqual(txt.from, { role: 'host', name: 'لپ‌تاپ علی' });
  assert.equal(pdf.name, 'report.final.pdf');
  assert.equal(pdf.category, 'pdf');
  assert.equal(pdf.previewKind, 'pdf');

  // The uploader's own response carries working URLs with their own token.
  assert.match(txt.downloadUrl, new RegExp(`^/api/rooms/${code}/files/${txt.id}/download\\?token=${encodeURIComponent(hostToken)}$`));
  assert.match(txt.previewUrl, new RegExp(`^/api/rooms/${code}/files/${txt.id}/preview\\?token=${encodeURIComponent(hostToken)}$`));

  // The guest sees the same items with URLs carrying the guest token.
  const guestState = await api(`/api/rooms/${code}`, { token: guestToken });
  assert.equal(guestState.data.items.length, 2);
  const gTxt = guestState.data.items[0];
  const gPdf = guestState.data.items[1];
  assert.match(gTxt.downloadUrl, new RegExp(`/download\\?token=${encodeURIComponent(guestToken)}$`));
  assert.match(gTxt.previewUrl, new RegExp(`/preview\\?token=${encodeURIComponent(guestToken)}$`));
  assert.ok(gPdf.previewUrl);
  assert.deepEqual(gTxt.from, { role: 'host', name: 'لپ‌تاپ علی' });

  // The guest uploads a file too; attribution and URLs follow the uploader.
  const guestUp = await upload(code, guestToken, [{ name: 'عکس مهم.png', content: 'not-really-a-png', type: 'image/png' }]);
  assert.equal(guestUp.status, 201);
  const gPng = guestUp.data.items[0];
  assert.deepEqual(gPng.from, { role: 'guest', name: 'گوشی سارا' });
  assert.match(gPng.downloadUrl, new RegExp(`/download\\?token=${encodeURIComponent(guestToken)}$`));
  assert.ok(gPng.previewUrl);

  // The host sees the guest's file with host-token URLs.
  const hostState = await api(`/api/rooms/${code}`, { token: hostToken });
  assert.equal(hostState.data.items.length, 3);
  const hPng = hostState.data.items[2];
  assert.equal(hPng.name, 'عکس مهم.png');
  assert.deepEqual(hPng.from, { role: 'guest', name: 'گوشی سارا' });
  assert.match(hPng.downloadUrl, new RegExp(`/download\\?token=${encodeURIComponent(hostToken)}$`));

  // Download requires a valid token of THIS room.
  const noToken = await api(`/api/rooms/${code}/files/${txt.id}/download`);
  assert.equal(noToken.status, 401);
  const bogusToken = await api(`/api/rooms/${code}/files/${txt.id}/download?token=nope`);
  assert.equal(bogusToken.status, 401);
  const otherRoom = await createRoom();
  const foreign = await api(`/api/rooms/${code}/files/${txt.id}/download?token=${encodeURIComponent(otherRoom.hostToken)}`);
  assert.equal(foreign.status, 401);

  // Guest downloads the host's file: attachment + original UTF-8 name + exact bytes.
  const download = await api(gTxt.downloadUrl, { raw: true });
  assert.equal(download.status, 200);
  assert.equal(await download.text(), textContent);
  assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
  assert.match(download.headers.get('cache-control') || '', /no-store/);
  const disposition = download.headers.get('content-disposition') || '';
  assert.match(disposition, /^attachment;/i);
  assert.match(disposition, /filename\*=UTF-8''%DB%8C%D8%A7%D8%AF%D8%AF%D8%A7%D8%B4%D8%AA/i);

  // Host downloads the guest's file just as easily.
  const hostDownload = await api(hPng.downloadUrl, { raw: true });
  assert.equal(hostDownload.status, 200);
  assert.equal(await hostDownload.text(), 'not-really-a-png');

  // A query-string token (what the browser uses for <a download>) also works.
  const queryDownload = await api(`/api/rooms/${code}/files/${txt.id}/download?token=${hostToken}`, { raw: true });
  assert.equal(queryDownload.status, 200);
  assert.equal(await queryDownload.text(), textContent);

  // Preview serves inline with a safe type derived from the extension.
  const preview = await api(gTxt.previewUrl, { raw: true });
  assert.equal(preview.status, 200);
  assert.match(preview.headers.get('content-type') || '', /^text\/plain/);
  assert.equal(preview.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(await preview.text(), textContent);

  const pdfPreview = await api(gPdf.previewUrl, { raw: true });
  assert.equal(pdfPreview.status, 200);
  assert.match(pdfPreview.headers.get('content-type') || '', /^application\/pdf/);

  const pngPreview = await api(gPng.previewUrl, { raw: true });
  assert.equal(pngPreview.status, 200);
  assert.equal(pngPreview.headers.get('content-type'), 'image/png');
});

test('active content (HTML/SVG) is never offered inline; non-previewable files reject preview', async () => {
  const { code, hostToken, guestToken } = await pairedRoom();

  const html = '<!doctype html><script>alert(document.cookie)</script><h1>hi</h1>';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script></svg>';
  const up = await upload(code, hostToken, [
    { name: 'evil.html', content: html, type: 'text/html' },
    { name: 'evil.svg', content: svg, type: 'image/svg+xml' },
    { name: 'photo.png', content: 'not-really-a-png', type: 'image/png' }
  ]);
  assert.equal(up.status, 201);
  const [htmlItem, svgItem, pngItem] = up.data.items;

  assert.equal(htmlItem.previewKind, null);
  assert.equal(htmlItem.previewUrl, undefined);
  assert.equal(svgItem.previewKind, null);
  assert.equal(svgItem.previewUrl, undefined);
  assert.equal(svgItem.category, 'image');
  assert.equal(pngItem.previewKind, 'image');
  assert.equal(pngItem.category, 'image');
  assert.ok(pngItem.previewUrl);

  for (const token of [hostToken, guestToken]) {
    const state = await api(`/api/rooms/${code}`, { token });
    const h = state.data.items.find((item) => item.id === htmlItem.id);
    const s = state.data.items.find((item) => item.id === svgItem.id);
    const p = state.data.items.find((item) => item.id === pngItem.id);
    assert.equal(h.previewUrl, undefined);
    assert.equal(s.previewUrl, undefined);
    assert.ok(p.previewUrl);
  }

  const tokenQuery = `token=${encodeURIComponent(guestToken)}`;
  const htmlPreview = await api(`/api/rooms/${code}/files/${htmlItem.id}/preview?${tokenQuery}`);
  assert.equal(htmlPreview.status, 415);
  assert.equal(htmlPreview.data.code, 'NOT_PREVIEWABLE');

  const svgPreview = await api(`/api/rooms/${code}/files/${svgItem.id}/preview?${tokenQuery}`);
  assert.equal(svgPreview.status, 415);

  // The HTML file can still be downloaded as an attachment.
  const htmlDownload = await api(`/api/rooms/${code}/files/${htmlItem.id}/download?${tokenQuery}`, { raw: true });
  assert.equal(htmlDownload.status, 200);
  assert.match(htmlDownload.headers.get('content-disposition') || '', /^attachment;/i);
  assert.equal(htmlDownload.headers.get('x-content-type-options'), 'nosniff');

  // The guest can preview the image uploaded by the host.
  const pngPreview = await api(`/api/rooms/${code}/files/${pngItem.id}/preview?${tokenQuery}`, { raw: true });
  assert.equal(pngPreview.status, 200);
  assert.equal(pngPreview.headers.get('content-type'), 'image/png');
});

test('upload limits and filename sanitization', async () => {
  const { code, hostToken, guestToken } = await pairedRoom();

  const tooBig = await upload(code, hostToken, [{ name: 'big.bin', content: Buffer.alloc(1024 * 1024 + 10, 1) }]);
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.data.code, 'FILE_TOO_LARGE');

  const tooMany = await upload(
    code,
    guestToken,
    [1, 2, 3, 4].map((n) => ({ name: `f${n}.txt`, content: `file ${n}` }))
  );
  assert.equal(tooMany.status, 400);
  assert.equal(tooMany.data.code, 'TOO_MANY_FILES');

  const before = app.store.getRoom(code);
  assert.equal(before.items.length, 0, 'rejected uploads must not create items');
  assert.equal(before.totalBytes, 0);
  assert.deepEqual(fs.readdirSync(path.join(app.config.uploadsDir, code)), [], 'rejected uploads must not leave files behind');

  const tricky = await upload(code, guestToken, [
    { name: '../../etc/passwd', content: 'sanitized' },
    { name: 'C:\\Users\\me\\secret.txt', content: 'windows path' }
  ]);
  assert.equal(tricky.status, 201);
  assert.equal(tricky.data.items[0].name, 'passwd');
  assert.equal(tricky.data.items[1].name, 'secret.txt');
  assert.equal(tricky.data.items[0].from.role, 'guest');

  const stored = fs.readdirSync(path.join(app.config.uploadsDir, code));
  assert.equal(stored.length, 2);
  for (const name of stored) {
    assert.match(name, /^[0-9a-f-]{36}$/, 'stored files use random UUID names');
    assert.ok(fs.existsSync(path.join(app.config.uploadsDir, code, name)));
  }
  assert.ok(!fs.existsSync(path.join(app.config.uploadsDir, 'passwd')));
});

test('missing files and wrong ids degrade gracefully', async () => {
  const { code, hostToken, guestToken } = await pairedRoom();
  const up = await upload(code, hostToken, [{ name: 'gone.txt', content: 'temporary' }]);
  const item = up.data.items[0];
  const storedName = app.store.getRoom(code).items[0].storedName;
  fs.unlinkSync(path.join(app.config.uploadsDir, code, storedName));

  const tokenQuery = `token=${encodeURIComponent(guestToken)}`;
  const download = await api(`/api/rooms/${code}/files/${item.id}/download?${tokenQuery}`);
  assert.equal(download.status, 404);
  assert.equal(download.data.code, 'FILE_NOT_FOUND');
  const preview = await api(`/api/rooms/${code}/files/${item.id}/preview?${tokenQuery}`);
  assert.equal(preview.status, 404);
  const bogus = await api(`/api/rooms/${code}/files/does-not-exist/download?${tokenQuery}`);
  assert.equal(bogus.status, 404);
});

// ---------------------------------------------------------------------------
// Realtime
// ---------------------------------------------------------------------------
test('socket.io: snapshots, pairing, presence, item:new and room:closed', async () => {
  const room = await createRoom({ name: 'میز کار' });
  const code = room.room.code;

  // Bad auth is rejected before any event arrives. Clients never pick a role:
  // an unknown token is rejected regardless of any role claim.
  await expectSocketRejected({ roomCode: code, token: 'nope' }, 'UNAUTHORIZED');
  await expectSocketRejected({ roomCode: code, token: 'nope', role: 'host' }, 'UNAUTHORIZED');
  await expectSocketRejected({ roomCode: 'ZZZZZZZZ', token: room.hostToken }, 'ROOM_NOT_FOUND');

  const { socket: hostSocket, snapshot: hostSnapshot } = await connectSocket({
    roomCode: code,
    token: room.hostToken,
    role: 'guest' // ignored: the token decides the role
  });
  assert.equal(hostSnapshot.role, 'host');
  assert.equal(hostSnapshot.room.status, 'waiting');
  assert.equal(hostSnapshot.pairingCode, room.pairingCode);
  assert.match(hostSnapshot.qrDataUrl, /^data:image\/png/);
  assert.ok(hostSnapshot.joinUrl.endsWith(`/r/${code}`));
  assert.equal(hostSnapshot.items.length, 0);

  // Pairing notifies every host socket with the new peer.
  const pairedEvent = waitFor(hostSocket, 'room:paired');
  const pair = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    body: { code: room.pairingCode, name: 'گوشی مریم', type: 'گوشی اندروید' }
  });
  assert.equal(pair.status, 200);
  const guestToken = pair.data.guestToken;
  const pairedPayload = await pairedEvent;
  assert.equal(pairedPayload.room.status, 'paired');
  assert.equal(pairedPayload.peer.name, 'گوشی مریم');
  assert.equal(pairedPayload.peer.type, 'گوشی اندروید');

  // When the guest's socket connects, the host learns the peer is online, and
  // the guest snapshot never includes the host-only waiting details.
  const guestOnline = waitFor(hostSocket, 'peer:presence', (payload) => payload.role === 'guest' && payload.online === true);
  const { socket: guestSocket, snapshot: guestSnapshot } = await connectSocket({
    roomCode: code,
    token: guestToken,
    role: 'host' // ignored
  });
  assert.equal(guestSnapshot.role, 'guest');
  assert.equal(guestSnapshot.room.status, 'paired');
  assert.equal(guestSnapshot.room.host.name, 'میز کار');
  assert.equal(guestSnapshot.room.guest.name, 'گوشی مریم');
  assert.equal(guestSnapshot.pairingCode, undefined);
  assert.equal(guestSnapshot.joinUrl, undefined);
  assert.equal(guestSnapshot.qrDataUrl, undefined);
  assert.equal(guestSnapshot.localOnly, undefined);
  assert.equal(guestSnapshot.limits.maxFileSize, 1024 * 1024);
  assert.deepEqual(await guestOnline, { role: 'guest', online: true });
  assert.equal(guestSnapshot.room.host.online, true);
  assert.equal(guestSnapshot.room.guest.online, true);

  const hostState = await api(`/api/rooms/${code}`, { token: room.hostToken });
  assert.equal(hostState.data.room.host.online, true);
  assert.equal(hostState.data.room.guest.online, true);

  // Host sends text: both sockets receive item:new with the author.
  const guestGetsText = waitFor(guestSocket, 'item:new', (item) => item.kind === 'text');
  const hostGetsText = waitFor(hostSocket, 'item:new', (item) => item.kind === 'text');
  const sent = await api(`/api/rooms/${code}/text`, {
    method: 'POST',
    token: room.hostToken,
    body: { text: 'پیام لحظه‌ای' }
  });
  assert.equal(sent.status, 201);
  const [gText, hText] = await Promise.all([guestGetsText, hostGetsText]);
  assert.equal(gText.text, 'پیام لحظه‌ای');
  assert.equal(hText.text, 'پیام لحظه‌ای');
  assert.equal(gText.id, hText.id);
  assert.deepEqual(gText.from, { role: 'host', name: 'میز کار' });

  // Guest replies: both sockets receive it, attributed to the guest.
  const hostGetsReply = waitFor(hostSocket, 'item:new', (item) => item.kind === 'text' && item.text === 'جواب مهمان');
  const guestGetsReply = waitFor(guestSocket, 'item:new', (item) => item.kind === 'text' && item.text === 'جواب مهمان');
  const reply = await api(`/api/rooms/${code}/text`, {
    method: 'POST',
    token: guestToken,
    body: { text: 'جواب مهمان' }
  });
  assert.equal(reply.status, 201);
  const [hReply, gReply] = await Promise.all([hostGetsReply, guestGetsReply]);
  assert.deepEqual(hReply.from, { role: 'guest', name: 'گوشی مریم' });
  assert.deepEqual(gReply.from, { role: 'guest', name: 'گوشی مریم' });

  // Host uploads a file: each side receives URLs built with its own token.
  const guestGetsFile = waitFor(guestSocket, 'item:new', (item) => item.kind === 'file');
  const hostGetsFile = waitFor(hostSocket, 'item:new', (item) => item.kind === 'file');
  const up = await upload(code, room.hostToken, [{ name: 'خاطرات.txt', content: 'realtime file' }]);
  assert.equal(up.status, 201);
  const [gFile, hFile] = await Promise.all([guestGetsFile, hostGetsFile]);
  assert.equal(gFile.name, 'خاطرات.txt');
  assert.equal(hFile.name, 'خاطرات.txt');
  assert.match(gFile.downloadUrl, new RegExp(`/download\\?token=${encodeURIComponent(guestToken)}$`));
  assert.match(gFile.previewUrl, new RegExp(`/preview\\?token=${encodeURIComponent(guestToken)}$`));
  assert.match(hFile.downloadUrl, new RegExp(`/download\\?token=${encodeURIComponent(room.hostToken)}$`));
  assert.match(hFile.previewUrl, new RegExp(`/preview\\?token=${encodeURIComponent(room.hostToken)}$`));
  assert.deepEqual(gFile.from, { role: 'host', name: 'میز کار' });

  // Both URLs actually work.
  const hostFetch = await api(hFile.downloadUrl, { raw: true });
  assert.equal(hostFetch.status, 200);
  assert.equal(await hostFetch.text(), 'realtime file');
  const guestFetch = await api(gFile.downloadUrl, { raw: true });
  assert.equal(guestFetch.status, 200);
  assert.equal(await guestFetch.text(), 'realtime file');

  // Guest uploads a file too.
  const hostGetsGuestFile = waitFor(hostSocket, 'item:new', (item) => item.kind === 'file' && item.name === 'از-گوشی.txt');
  const upGuest = await upload(code, guestToken, [{ name: 'از-گوشی.txt', content: 'from guest' }]);
  assert.equal(upGuest.status, 201);
  const hGuestFile = await hostGetsGuestFile;
  assert.deepEqual(hGuestFile.from, { role: 'guest', name: 'گوشی مریم' });
  assert.match(hGuestFile.downloadUrl, new RegExp(`/download\\?token=${encodeURIComponent(room.hostToken)}$`));

  // A second host socket gets the full snapshot in chronological order.
  const { socket: hostSocket2, snapshot: snap2 } = await connectSocket({ roomCode: code, token: room.hostToken });
  assert.deepEqual(
    snap2.items.map((item) => item.kind),
    ['text', 'text', 'file', 'file']
  );
  assert.equal(snap2.items[0].text, 'پیام لحظه‌ای');
  assert.equal(snap2.items[1].text, 'جواب مهمان');
  assert.equal(snap2.items[3].name, 'از-گوشی.txt');
  hostSocket2.close();

  // Guests cannot use host-only endpoints.
  const guestRegen = await api(`/api/rooms/${code}/regenerate-code`, { method: 'POST', token: guestToken });
  assert.equal(guestRegen.status, 403);
  assert.equal(guestRegen.data.code, 'FORBIDDEN');

  // Either participant can end the shared room: both sides are notified and files are removed.
  const guestClosed = waitFor(guestSocket, 'room:closed');
  const hostClosed = waitFor(hostSocket, 'room:closed');
  const delByGuest = await api(`/api/rooms/${code}`, { method: 'DELETE', token: guestToken });
  assert.equal(delByGuest.status, 200);
  assert.equal(delByGuest.data.ok, true);
  assert.deepEqual(await guestClosed, { reason: 'closed' });
  assert.deepEqual(await hostClosed, { reason: 'closed' });

  hostSocket.close();
  guestSocket.close();

  await eventually(() => !fs.existsSync(path.join(app.config.uploadsDir, code)));
  assert.equal((await api(`/api/rooms/${code}/public`)).status, 404);
  assert.equal((await api(`/api/rooms/${code}`, { token: room.hostToken })).status, 404);
  assert.equal((await api(`/api/rooms/${code}`, { token: guestToken })).status, 404);
  assert.equal((await api(`/api/rooms/${code}/text`, { method: 'POST', token: room.hostToken, body: { text: 'x' } })).status, 404);
  assert.equal((await api(`/api/rooms/${code}/files/${gFile.id}/download?token=${encodeURIComponent(guestToken)}`)).status, 404);
});

test('socket.io: peer presence updates on connect and disconnect for both sides', async () => {
  const { code, hostToken, guestToken } = await pairedRoom({ name: 'میز کار', guestName: 'تبلت' });

  const { socket: hostSocket, snapshot: hostSnapshot } = await connectSocket({ roomCode: code, token: hostToken });
  assert.equal(hostSnapshot.role, 'host');
  assert.equal(hostSnapshot.room.guest.online, false);

  const guestOnline = waitFor(hostSocket, 'peer:presence', (payload) => payload.role === 'guest' && payload.online === true);
  const { socket: guestSocket, snapshot: guestSnapshot } = await connectSocket({ roomCode: code, token: guestToken });
  assert.equal(guestSnapshot.role, 'guest');
  assert.equal(guestSnapshot.room.host.online, true);
  assert.deepEqual(await guestOnline, { role: 'guest', online: true });

  const guestOffline = waitFor(hostSocket, 'peer:presence', (payload) => payload.role === 'guest' && payload.online === false);
  guestSocket.close();
  assert.deepEqual(await guestOffline, { role: 'guest', online: false });

  // The guest reconnects; now the host disconnects and the guest is told.
  const { socket: guestSocket2 } = await connectSocket({ roomCode: code, token: guestToken });
  const hostOffline = waitFor(guestSocket2, 'peer:presence', (payload) => payload.role === 'host' && payload.online === false);
  hostSocket.close();
  assert.deepEqual(await hostOffline, { role: 'host', online: false });
  guestSocket2.close();
});

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------
test('inactive rooms expire through the janitor and their files are removed', async () => {
  const uploadsDir = makeUploadsDir('expiry');
  const shortApp = await createServer({
    port: 0,
    host: '127.0.0.1',
    uploadsDir,
    cleanUploadsOnStart: false,
    roomTtlMs: 700,
    janitorIntervalMs: 40,
    logRequests: false,
    maxActiveRoomsPerIp: 50
  });
  const shortBase = `http://127.0.0.1:${shortApp.port}`;

  try {
    const created = await fetch(`${shortBase}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'کوتاه' })
    }).then((r) => r.json());
    const { hostToken, pairingCode } = created;
    const code = created.room.code;

    const paired = await fetch(`${shortBase}/api/rooms/${code}/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: pairingCode, name: 'مهمان' })
    }).then((r) => r.json());
    assert.equal(typeof paired.guestToken, 'string');

    const form = new FormData();
    form.append('files', new Blob(['expiring content']), 'expire.txt');
    const upRes = await fetch(`${shortBase}/api/rooms/${code}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostToken}` },
      body: form
    });
    assert.equal(upRes.status, 201);
    assert.ok(fs.existsSync(path.join(uploadsDir, code)));

    // Still alive immediately.
    assert.equal((await fetch(`${shortBase}/api/rooms/${code}/public`)).status, 200);

    // Socket connection keeps the room alive while connected.
    const socket = ioClient(shortBase, {
      auth: { roomCode: code, token: hostToken },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true
    });
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal((await fetch(`${shortBase}/api/rooms/${code}/public`)).status, 200, 'active socket keeps room alive');

    socket.close();
    // Once every socket is gone, the janitor expires the room after the TTL.
    await eventually(async () => (await fetch(`${shortBase}/api/rooms/${code}/public`)).status === 404, { timeout: 4000 });
    await eventually(() => fs.readdirSync(uploadsDir).length === 0, { timeout: 4000 });
    assert.equal(shortApp.store.rooms.size, 0);
  } finally {
    await shortApp.close();
  }
});

test('per-IP room cap and request size limits are enforced', async () => {
  const limitedApp = await createServer({
    port: 0,
    host: '127.0.0.1',
    uploadsDir: makeUploadsDir('limited'),
    cleanUploadsOnStart: false,
    maxActiveRoomsPerIp: 2,
    logRequests: false
  });
  const limitedBase = `http://127.0.0.1:${limitedApp.port}`;
  try {
    const create = () =>
      fetch(`${limitedBase}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 't' })
      });
    assert.equal((await create()).status, 201);
    assert.equal((await create()).status, 201);
    const third = await create();
    assert.equal(third.status, 429);
    assert.equal((await third.json()).code, 'TOO_MANY_ROOMS');

    const first = await limitedApp.store.rooms.values().next().value;
    const badJson = await fetch(`${limitedBase}/api/rooms/${first.code}/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer nope' },
      body: '{"text": '
    });
    assert.equal(badJson.status, 400);
  } finally {
    await limitedApp.close();
  }
});

test('API messages and default device names are bilingual (en default, fa on request)', async () => {
  // English is the default when no language hint is sent.
  const missingDefault = await api('/api/rooms/ZZZZZZZZ/public');
  assert.equal(missingDefault.status, 404);
  assert.equal(missingDefault.data.code, 'ROOM_NOT_FOUND');
  assert.match(missingDefault.data.error, /Room not found/);

  // Accept-Language: fa-IR,fa;q=0.9 → Persian.
  const missingFa = await api('/api/rooms/ZZZZZZZZ/public', {
    headers: { 'Accept-Language': 'fa-IR,fa;q=0.9' }
  });
  assert.equal(missingFa.status, 404);
  assert.equal(missingFa.data.code, 'ROOM_NOT_FOUND');
  assert.match(missingFa.data.error, /اتاق پیدا نشد/);

  // ?lang=fa also works.
  const missingQuery = await api('/api/rooms/ZZZZZZZZ/public?lang=fa');
  assert.equal(missingQuery.status, 404);
  assert.match(missingQuery.data.error, /اتاق پیدا نشد/);

  // English default names when the client sends no name or language.
  const created = await api('/api/rooms', { method: 'POST', body: {} });
  assert.equal(created.status, 201);
  assert.equal(created.data.room.host.name, 'Host');
  assert.equal(created.data.room.host.type, 'Device');

  const code = created.data.room.code;
  const wrongCode = String((Number(created.data.pairingCode) + 1) % 1_000_000).padStart(6, '0');
  const wrongEn = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    body: { code: wrongCode, name: 'Phone' }
  });
  assert.equal(wrongEn.status, 400);
  assert.equal(wrongEn.data.code, 'INVALID_CODE');
  assert.match(wrongEn.data.error, /incorrect/i);
  assert.match(wrongEn.data.error, /attempts remaining/i);
  assert.equal(wrongEn.data.attemptsLeft, 4);

  // Persian on request, including localized counters and default names.
  const wrongFa = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    headers: { 'X-Lang': 'fa' },
    body: { code: wrongCode, name: 'Phone' }
  });
  assert.equal(wrongFa.status, 400);
  assert.match(wrongFa.data.error, /نادرست/);
  assert.equal(wrongFa.data.attemptsLeft, 3);

  const paired = await api(`/api/rooms/${code}/pair`, {
    method: 'POST',
    headers: { 'X-Lang': 'fa' },
    body: { code: created.data.pairingCode, name: '' }
  });
  assert.equal(paired.status, 200);
  assert.equal(paired.data.room.guest.name, 'دستگاه دوم');
  assert.equal(paired.data.room.guest.type, 'دستگاه');

  // Persian host default names for Persian requests.
  const createdFa = await api('/api/rooms', { method: 'POST', headers: { 'X-Lang': 'fa' }, body: {} });
  assert.equal(createdFa.status, 201);
  assert.equal(createdFa.data.room.host.name, 'میزبان');
  assert.equal(createdFa.data.room.host.type, 'دستگاه');
});

