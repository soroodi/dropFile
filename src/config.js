'use strict';

const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const MB = 1024 * 1024;
const GB = 1024 * MB;

function positiveNumber(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function parsePort(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return clamp(Math.floor(num), 0, 65535); // 0 asks the OS for a free port
}

/**
 * Loads runtime configuration from environment variables, with optional
 * overrides used by the tests.
 */
function loadConfig(overrides = {}) {
  const env = process.env;

  const config = {
    port: parsePort(overrides.port ?? env.PORT, 3000),
    host: overrides.host ?? env.HOST ?? '0.0.0.0',
    publicDir: overrides.publicDir ?? path.join(ROOT_DIR, 'public'),
    uploadsDir: overrides.uploadsDir ?? env.UPLOADS_DIR ?? path.join(ROOT_DIR, 'uploads'),
    publicUrl: String(overrides.publicUrl ?? env.PUBLIC_URL ?? '').trim().replace(/\/+$/, ''),
    roomTtlMs: overrides.roomTtlMs ?? Math.round(positiveNumber(env.ROOM_TTL_MINUTES, 30) * 60 * 1000),
    janitorIntervalMs: overrides.janitorIntervalMs ?? 60 * 1000,
    maxFileSize: overrides.maxFileSize ?? Math.round(positiveNumber(env.MAX_FILE_SIZE_MB, 2048) * MB),
    maxFilesPerSend: Math.floor(clamp(positiveNumber(overrides.maxFilesPerSend ?? env.MAX_FILES_PER_SEND, 10), 1, 20)),
    maxRoomBytes: overrides.maxRoomBytes ?? Math.round(positiveNumber(env.MAX_ROOM_SIZE_GB, 10) * GB),
    maxTextLength: overrides.maxTextLength ?? 50_000,
    maxNameLength: overrides.maxNameLength ?? 40,
    maxRoomItems: overrides.maxRoomItems ?? 1000,
    maxRooms: overrides.maxRooms ?? 300,
    maxActiveRoomsPerIp: overrides.maxActiveRoomsPerIp ?? 30,
    pairMaxAttempts: overrides.pairMaxAttempts ?? 5,
    pairLockMs: overrides.pairLockMs ?? 2 * 60 * 1000,
    pairWindowMs: overrides.pairWindowMs ?? 5 * 60 * 1000,
    logRequests: overrides.logRequests ?? false,
    cleanUploadsOnStart: overrides.cleanUploadsOnStart ?? true
  };

  return config;
}

module.exports = { loadConfig, ROOT_DIR, MB, GB };
