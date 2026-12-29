'use strict';

const crypto = require('crypto');
const path = require('path');

// Room codes are 8 characters from a 32-character alphabet without
// ambiguous characters (0/O, 1/I). 32^8 ≈ 1.1 × 10^12 combinations.
const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const ROOM_CODE_LENGTH = 8;
const ROOM_CODE_RE = /^[2-9A-HJ-NP-Z]{8}$/;

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function randomRoomCode() {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_ALPHABET[crypto.randomInt(ROOM_ALPHABET.length)];
  }
  return code;
}

function formatRoomCode(code) {
  const value = String(code || '').toUpperCase();
  if (value.length !== ROOM_CODE_LENGTH) return value;
  return `${value.slice(0, 4)}-${value.slice(4)}`;
}

function toLatinDigits(value) {
  return String(value ?? '').replace(/[۰-۹٠-٩]/g, (char) => {
    const persian = PERSIAN_DIGITS.indexOf(char);
    if (persian >= 0) return String(persian);
    return String(ARABIC_DIGITS.indexOf(char));
  });
}

function normalizeRoomCode(value) {
  return toLatinDigits(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function isValidRoomCode(code) {
  return ROOM_CODE_RE.test(String(code || ''));
}

function normalizePairingCode(value) {
  return toLatinDigits(value).replace(/\D/g, '').slice(0, 6);
}

function randomPairingCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest();
}

function tokenMatches(token, expectedHash) {
  if (typeof token !== 'string' || !token || !Buffer.isBuffer(expectedHash)) return false;
  const actual = hashToken(token);
  return actual.length === expectedHash.length && crypto.timingSafeEqual(actual, expectedHash);
}

function codeEquals(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function stripControlChars(value) {
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function sanitizeName(value, fallback = 'دستگاه', maxLength = 40) {
  const clean = stripControlChars(value).replace(/\s+/g, ' ').trim().slice(0, maxLength);
  return clean || fallback;
}

function sanitizeFileName(value) {
  let name = stripControlChars(value).replace(/\\/g, '/');
  name = name.split('/').pop() || '';
  name = name.replace(/[\r\n\t]/g, ' ').trim();
  // Windows does not allow file names ending with a dot or a space.
  name = name.replace(/[. ]+$/g, '');
  if (!name || name === '.' || name === '..') name = 'file';
  if (name.length > 180) {
    const ext = path.extname(name).slice(0, 24);
    name = `${name.slice(0, 180 - ext.length)}${ext}`;
  }
  return name;
}

/**
 * Busboy (used by multer) historically decodes the multipart filename as
 * latin1. Browsers send UTF-8 bytes, so Persian and other non-Latin names
 * arrive as mojibake. This converts them back when that is safe.
 */
function decodeMulterName(name) {
  const raw = String(name || '');
  if (!/[\u0080-\u00FF]/.test(raw)) return raw;
  const decoded = Buffer.from(raw, 'latin1').toString('utf8');
  if (decoded.includes('\uFFFD')) return raw;
  if (/[\u0600-\u06FF\u200C]/.test(decoded) || /[\u00C0-\u024F]/.test(decoded)) return decoded;
  // Typical UTF-8 mojibake always contains "Ã" or "Ø"/"Ù" sequences.
  if (/[ÃØÙ][\u0080-\u00BF]/.test(raw)) return decoded;
  return raw;
}

// Every previewable type is derived from the file extension, not from the
// client supplied MIME type. This prevents an uploaded HTML/SVG file from
// being served inline as an image.
const FILE_TYPES = {
  jpg: { mime: 'image/jpeg', category: 'image', previewKind: 'image' },
  jpeg: { mime: 'image/jpeg', category: 'image', previewKind: 'image' },
  png: { mime: 'image/png', category: 'image', previewKind: 'image' },
  gif: { mime: 'image/gif', category: 'image', previewKind: 'image' },
  webp: { mime: 'image/webp', category: 'image', previewKind: 'image' },
  avif: { mime: 'image/avif', category: 'image', previewKind: 'image' },
  bmp: { mime: 'image/bmp', category: 'image', previewKind: 'image' },
  svg: { mime: 'image/svg+xml', category: 'image', previewKind: null },
  heic: { mime: 'image/heic', category: 'image', previewKind: null },
  heif: { mime: 'image/heif', category: 'image', previewKind: null },
  mp4: { mime: 'video/mp4', category: 'video', previewKind: 'video' },
  m4v: { mime: 'video/mp4', category: 'video', previewKind: 'video' },
  webm: { mime: 'video/webm', category: 'video', previewKind: 'video' },
  ogv: { mime: 'video/ogg', category: 'video', previewKind: 'video' },
  mov: { mime: 'video/quicktime', category: 'video', previewKind: 'video' },
  mkv: { mime: 'video/x-matroska', category: 'video', previewKind: null },
  avi: { mime: 'video/x-msvideo', category: 'video', previewKind: null },
  mp3: { mime: 'audio/mpeg', category: 'audio', previewKind: 'audio' },
  wav: { mime: 'audio/wav', category: 'audio', previewKind: 'audio' },
  ogg: { mime: 'audio/ogg', category: 'audio', previewKind: 'audio' },
  oga: { mime: 'audio/ogg', category: 'audio', previewKind: 'audio' },
  m4a: { mime: 'audio/mp4', category: 'audio', previewKind: 'audio' },
  aac: { mime: 'audio/aac', category: 'audio', previewKind: 'audio' },
  flac: { mime: 'audio/flac', category: 'audio', previewKind: 'audio' },
  opus: { mime: 'audio/ogg', category: 'audio', previewKind: 'audio' },
  pdf: { mime: 'application/pdf', category: 'pdf', previewKind: 'pdf' },
  txt: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' },
  md: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' },
  log: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' },
  csv: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' },
  json: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' },
  zip: { mime: 'application/zip', category: 'archive', previewKind: null },
  rar: { mime: 'application/vnd.rar', category: 'archive', previewKind: null },
  '7z': { mime: 'application/x-7z-compressed', category: 'archive', previewKind: null },
  tar: { mime: 'application/x-tar', category: 'archive', previewKind: null },
  gz: { mime: 'application/gzip', category: 'archive', previewKind: null },
  bz2: { mime: 'application/x-bzip2', category: 'archive', previewKind: null },
  xz: { mime: 'application/x-xz', category: 'archive', previewKind: null },
  iso: { mime: 'application/x-iso9660-image', category: 'archive', previewKind: null },
  doc: { mime: 'application/msword', category: 'office', previewKind: null },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', category: 'office', previewKind: null },
  xls: { mime: 'application/vnd.ms-excel', category: 'office', previewKind: null },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', category: 'office', previewKind: null },
  ppt: { mime: 'application/vnd.ms-powerpoint', category: 'office', previewKind: null },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', category: 'office', previewKind: null },
  apk: { mime: 'application/vnd.android.package-archive', category: 'app', previewKind: null },
  apks: { mime: 'application/octet-stream', category: 'app', previewKind: null },
  exe: { mime: 'application/vnd.microsoft.portable-executable', category: 'app', previewKind: null },
  msi: { mime: 'application/x-msi', category: 'app', previewKind: null },
  dmg: { mime: 'application/x-apple-diskimage', category: 'app', previewKind: null },
  ipa: { mime: 'application/octet-stream', category: 'app', previewKind: null },
  deb: { mime: 'application/vnd.debian.binary-package', category: 'app', previewKind: null },
  appimage: { mime: 'application/octet-stream', category: 'app', previewKind: null },
  html: { mime: 'text/html; charset=utf-8', category: 'other', previewKind: null },
  htm: { mime: 'text/html; charset=utf-8', category: 'other', previewKind: null },
  css: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' },
  js: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' },
  xml: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' },
  yml: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' },
  yaml: { mime: 'text/plain; charset=utf-8', category: 'text', previewKind: 'text' }
};

const MAX_TEXT_PREVIEW_BYTES = 512 * 1024;

function inspectFile(name, size) {
  const ext = path.extname(String(name || '')).toLowerCase().replace('.', '');
  const known = FILE_TYPES[ext] || { mime: 'application/octet-stream', category: 'other', previewKind: null };
  let previewKind = known.previewKind;
  if (previewKind === 'text' && Number(size) > MAX_TEXT_PREVIEW_BYTES) previewKind = null;
  return {
    ext,
    mime: known.mime,
    category: known.category,
    previewKind,
    previewable: Boolean(previewKind)
  };
}

module.exports = {
  ROOM_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_CODE_RE,
  randomToken,
  randomRoomCode,
  formatRoomCode,
  normalizeRoomCode,
  isValidRoomCode,
  toLatinDigits,
  normalizePairingCode,
  randomPairingCode,
  hashToken,
  tokenMatches,
  codeEquals,
  sanitizeName,
  sanitizeFileName,
  decodeMulterName,
  inspectFile,
  MAX_TEXT_PREVIEW_BYTES
};
