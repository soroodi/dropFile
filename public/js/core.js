// Shared helpers, icons and small UI utilities for dropFile.

import { t, getLang, formatNum, localeTag, initI18n, setLang } from './i18n.js';

const ICONS = {
  send: '<path d="M21.5 2.5 10.8 13.2"/><path d="M21.5 2.5 14.8 21.5l-4-8.3-8.3-4Z"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  upload: '<path d="M12 21V9"/><path d="m7 14 5-5 5 5"/><path d="M5 3h14"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3z"/><path d="M20.5 14v.01"/><path d="M14 20.5v.01"/><path d="M17.5 17.5H21V21h-1.5"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  check: '<path d="m4 12.5 5 5L20 6.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41"/>',
  moon: '<path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8Z"/>',
  shield: '<path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  wifi: '<path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M2 9a15 15 0 0 1 20 0"/><circle cx="12" cy="19.5" r=".9" fill="currentColor" stroke="none"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="m6 7 1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  file: '<path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7Z"/><path d="M14 2v5h5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  video: '<rect x="2.5" y="5" width="14" height="14" rx="3"/><path d="m16.5 10 5-3v10l-5-3"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>',
  pdf: '<path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7Z"/><path d="M14 2v5h5"/><path d="M8.5 17c1.6-1 2.7-3.6 1.8-5.2-.5-.9-1.5-.2-1.2 1 .5 2.2 2.8 4 5.2 3.4"/>',
  text: '<path d="M4 6h16M4 11h16M4 16h10M4 21h7"/>',
  office: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  app: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><path d="M17 14v6M14 17h6"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.5v.01"/>',
  alert: '<path d="M10.3 3.7 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17v.01"/>',
  phone: '<rect x="6.5" y="2" width="11" height="20" rx="3"/><path d="M10.5 18.5h3"/>',
  tablet: '<rect x="4" y="2.5" width="16" height="19" rx="3"/><path d="M10 18.5h4"/>',
  laptop: '<rect x="4" y="4" width="16" height="11" rx="2"/><path d="M2 19h20l-1.5-4H3.5L2 19Z"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  camera: '<path d="M4 7h3l1.5-2.5h7L17 7h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3.5"/>',
  imagePlus: '<path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7"/><path d="M16 5h6M19 2v6"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-4.5-4.5L6 21"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6Z"/>',
  sparkles: '<path d="m12 3 1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/><path d="m5 15 .6 1.7 1.9.8-1.9.8L5 20l-.6-1.7-1.9-.8 1.9-.8Z"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14.5v2.5"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 13h.01M11 13h.01M15 13h.01M17 15.5h.01M7 15.5h6"/>',
  power: '<path d="M12 3v9"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.7 6.8-4M8.6 13.3l6.8 4"/>',
  play: '<path d="M7 4.5v15l12-7.5Z"/>'
};

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

export function iconSvg(name) {
  const body = ICONS[name] || ICONS.file;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" focusable="false">${body}</svg>`;
}

export function icon(name, className = '') {
  const span = document.createElement('span');
  span.className = `icon${className ? ` ${className}` : ''}`;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = iconSvg(name);
  return span;
}

export function hydrateIcons(root = document) {
  for (const placeholder of $$('[data-icon]', root)) {
    if (placeholder.dataset.iconReady === '1') continue;
    placeholder.innerHTML = iconSvg(placeholder.dataset.icon);
    placeholder.dataset.iconReady = '1';
  }
}

/**
 * Tiny DOM builder. Text children are always inserted as text nodes, never as
 * HTML, which keeps user-controlled values (names, texts, file names) safe.
 */
export function h(tag, props, ...children) {
  const node = document.createElement(tag);
  if (props && typeof props === 'object') {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') {
        node.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value);
      } else if (key === 'dataset') {
        for (const [dataKey, dataValue] of Object.entries(value)) {
          if (dataValue !== null && dataValue !== undefined) node.dataset[dataKey] = String(dataValue);
        }
      } else if (key === 'style' && typeof value === 'object') {
        for (const [styleKey, styleValue] of Object.entries(value)) {
          if (styleKey.startsWith('--')) node.style.setProperty(styleKey, String(styleValue));
          else node.style[styleKey] = String(styleValue);
        }
      } else if (/^on[A-Z]/.test(key) && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'html') {
        node.innerHTML = value;
      } else if (key === 'text') {
        node.textContent = value;
      } else if (value === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  appendChildren(node, children);
  return node;
}

export function appendChildren(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

export function setChildren(node, ...children) {
  clear(node);
  appendChildren(node, children);
  return node;
}

// ---------------------------------------------------------------------------
// Storage helpers (Safari private mode can throw on storage access)
// ---------------------------------------------------------------------------
export function storageGet(key, fallback = null) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

export function storageSet(key, value) {
  try {
    localStorage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

export function storageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore.
  }
}

export function storageJson(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function storageSetJson(key, value) {
  return storageSet(key, JSON.stringify(value));
}

export function sessionGet(key, fallback = null) {
  try {
    const value = sessionStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

export function sessionSet(key, value) {
  try {
    sessionStorage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

export function sessionRemove(key) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore.
  }
}

export function sessionJson(key, fallback = null) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function sessionSetJson(key, value) {
  return sessionSet(key, JSON.stringify(value));
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------
export function toLatinDigitsClient(value) {
  return String(value ?? '').replace(/[۰-۹٠-٩]/g, (char) => {
    const code = char.charCodeAt(0);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    return char;
  });
}

/** Locale-aware number formatting (Persian digits in fa, Latin digits in en). */
export function faNum(value, options = {}) {
  return formatNum(value, options);
}

export function formatBytes(bytes) {
  let value = Number(bytes) || 0;
  const units = [
    t('common.unitByte'),
    t('common.unitKB'),
    t('common.unitMB'),
    t('common.unitGB'),
    t('common.unitTB')
  ];
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const maximumFractionDigits = index === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${formatNum(value, { maximumFractionDigits })} ${units[index]}`;
}

export function formatClock(timestamp) {
  try {
    return new Intl.DateTimeFormat(localeTag(), { hour: '2-digit', minute: '2-digit' }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function formatCountdown(totalSeconds) {
  const seconds = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${faNum(minutes)}:${String(rest).padStart(2, '0')}`;
}

export function formatLimitLabel(bytes) {
  const GB = 1024 * 1024 * 1024;
  if (bytes >= GB) {
    const value = bytes / GB;
    return `${formatNum(value, { maximumFractionDigits: 1 })} ${t('common.unitGB')}`;
  }
  return `${formatNum(bytes / (1024 * 1024), { maximumFractionDigits: 0 })} ${t('common.unitMB')}`;
}

export function formatTtl(minutes) {
  if (!Number.isFinite(minutes)) return '';
  if (minutes >= 60 && minutes % 60 === 0) return `${faNum(minutes / 60)} ${t('common.unitHour')}`;
  return `${faNum(minutes)} ${t('common.unitMinute')}`;
}

export function categoryLabel(category) {
  const key = `cat.${category || 'other'}`;
  const label = t(key);
  return label === key ? t('cat.other') : label;
}

export function categoryIcon(category) {
  const icons = {
    image: 'image',
    video: 'video',
    audio: 'music',
    pdf: 'pdf',
    text: 'text',
    archive: 'archive',
    office: 'office',
    app: 'app',
    other: 'file'
  };
  return icons[category] || 'file';
}

// ---------------------------------------------------------------------------
// Device helpers
// ---------------------------------------------------------------------------
export function guessDevice() {
  const ua = navigator.userAgent || '';
  const touchPoints = navigator.maxTouchPoints || 0;

  if (/iPhone/i.test(ua)) return { label: t('device.iphone'), icon: 'phone' };
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) return { label: t('device.ipad'), icon: 'tablet' };
  if (/Android/i.test(ua)) {
    const phone = /Mobile/i.test(ua);
    return { label: phone ? t('device.androidPhone') : t('device.androidTablet'), icon: phone ? 'phone' : 'tablet' };
  }
  if (/Windows/i.test(ua)) return { label: t('device.windows'), icon: 'monitor' };
  if (/Macintosh|Mac OS X/i.test(ua)) return { label: t('device.mac'), icon: 'laptop' };
  if (/Linux/i.test(ua)) return { label: t('device.linux'), icon: 'laptop' };
  return { label: t('device.generic'), icon: 'monitor' };
}

export function deviceIconForType(typeLabel) {
  const text = String(typeLabel || '');
  if (/آیفون|گوشی|iPhone|Android Phone/i.test(text)) return 'phone';
  if (/آیپد|تبلت|iPad|Tablet/i.test(text)) return 'tablet';
  if (/مک|لپ‌تاپ|Mac|Laptop/i.test(text)) return 'laptop';
  if (/ویندوز|کامپیوتر|لینوکس|Windows|Linux|PC/i.test(text)) return 'monitor';
  return guessDevice().icon;
}

export function getSavedDeviceName() {
  return storageGet('dropfile:deviceName', '') || guessDevice().label;
}

export function saveDeviceName(name) {
  const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (clean) storageSet('dropfile:deviceName', clean);
  return clean;
}

// ---------------------------------------------------------------------------
// Toasts, clipboard, sound & haptics
// ---------------------------------------------------------------------------
export function toast(message, type = 'info', duration = 3000) {
  const region = $('#toastRegion');
  if (!region) return;
  while (region.children.length >= 4) region.firstElementChild?.remove();

  const iconName = type === 'success' ? 'check' : type === 'error' ? 'alert' : type === 'warn' ? 'alert' : 'info';
  const node = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(iconName),
    h('span', { class: 'toast-text' }, String(message || ''))
  );
  region.appendChild(node);
  requestAnimationFrame(() => node.classList.add('show'));
  const timer = setTimeout(() => {
    node.classList.remove('show');
    setTimeout(() => node.remove(), 260);
  }, duration);
  node.addEventListener('click', () => {
    clearTimeout(timer);
    node.classList.remove('show');
    setTimeout(() => node.remove(), 260);
  });
}

export async function copyText(value) {
  const text = String(value ?? '');
  if (!text) return false;

  // Native host bridge (Android app, including the Android TV build): copy via
  // the system clipboard so it works inside the WebView even when the click comes
  // from a remote-control key instead of a touch/trusted browser gesture.
  try {
    if (window.DropFileHost && typeof window.DropFileHost.copyText === 'function') {
      if (window.DropFileHost.copyText(text)) return true;
    }
  } catch {
    // Ignore bridge errors and fall through to the web clipboard APIs.
  }

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy method (also used on plain HTTP LAN).
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus({ preventScroll: true });
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

let audioContext = null;
export function playChime() {
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    audioContext = audioContext || new AudioCtor();
    if (audioContext.state === 'suspended') void audioContext.resume();
    const now = audioContext.currentTime;
    const notes = [659.25, 880];
    notes.forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      const start = now + index * 0.11;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.055, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.2);
    });
  } catch {
    // Audio is a nice-to-have; never break a transfer because of it.
  }
}

export function haptic(pattern = 18) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch {
    // Ignore unsupported vibration.
  }
}

// ---------------------------------------------------------------------------
// API & sockets
// ---------------------------------------------------------------------------
export class ApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', data = {} } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function api(url, { method = 'GET', body, token, headers = {}, signal } = {}) {
  const lang = getLang();
  const requestHeaders = { Accept: 'application/json', 'Accept-Language': lang, 'X-Lang': lang, ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;

  const options = { method, headers: requestHeaders, signal };
  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    if (error && error.name === 'AbortError') throw error;
    throw new ApiError(t('common.networkError'), {
      code: 'NETWORK_ERROR'
    });
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message = (data && data.error) || t('common.requestFailed', { status: response.status });
    throw new ApiError(message, {
      status: response.status,
      code: (data && data.code) || 'HTTP_ERROR',
      data: data || {}
    });
  }
  return data;
}

export function createRoomSocket({ roomCode, token }) {
  return window.io({
    auth: { roomCode, token },
    // WebSocket-only transport: works with both the Node server and the
    // embedded iOS host server (which does not implement HTTP long-polling).
    transports: ['websocket'],
    upgrade: false,
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 4000,
    randomizationFactor: 0.4,
    timeout: 12000
  });
}

// ---------------------------------------------------------------------------
// Modal system
// ---------------------------------------------------------------------------
let scrollLockCount = 0;

function lockPageScroll() {
  if (scrollLockCount === 0) document.documentElement.classList.add('modal-open');
  scrollLockCount += 1;
}

function unlockPageScroll() {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) document.documentElement.classList.remove('modal-open');
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Open modals in stacking order; the hardware back button closes the top one first.
const openModals = [];

/** Closes the top-most open modal (back button / Escape). Returns true if one was closed. */
export function closeTopModal(reason = 'back') {
  const entry = openModals[openModals.length - 1];
  if (!entry) return false;
  try {
    entry.close(reason);
  } catch {
    // A failing close handler must not block the back action.
  }
  return true;
}

export function openModal(content, { className = '', labelledBy = '', onClose = null, closeOnBackdrop = true } = {}) {
  const root = $('#modalRoot');
  const previousFocus = document.activeElement;
  const titleId = labelledBy || `modal-title-${Date.now()}`;

  const dialog = h('div', {
    class: `modal ${className}`.trim(),
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': titleId
  }, content);

  const backdrop = h('div', { class: 'modal-backdrop' }, dialog);
  let closed = false;
  const modalEntry = { close: null };

  const close = (reason = 'dismiss') => {
    if (closed) return;
    closed = true;
    const index = openModals.indexOf(modalEntry);
    if (index !== -1) openModals.splice(index, 1);
    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.classList.remove('open');
    unlockPageScroll();
    setTimeout(() => backdrop.remove(), 190);
    if (previousFocus && typeof previousFocus.focus === 'function') {
      try {
        previousFocus.focus({ preventScroll: true });
      } catch {
        // Ignore focus restoration errors.
      }
    }
    if (typeof onClose === 'function') onClose(reason);
  };
  modalEntry.close = close;

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close('escape');
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = $$(FOCUSABLE, dialog).filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!focusable.length) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (closeOnBackdrop) {
    backdrop.addEventListener('mousedown', (event) => {
      if (event.target === backdrop) close('backdrop');
    });
  }

  root.appendChild(backdrop);
  openModals.push(modalEntry);
  lockPageScroll();
  requestAnimationFrame(() => backdrop.classList.add('open'));
  document.addEventListener('keydown', onKeyDown, true);
  dialog.setAttribute('tabindex', '-1');

  return { backdrop, dialog, close, labelledBy: titleId };
}

export function confirmDialog({
  title,
  message,
  confirmText = t('common.confirm'),
  cancelText = t('common.cancel'),
  danger = false
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value, modal) => {
      if (settled) return;
      settled = true;
      resolve(value);
      if (modal) modal.close(value ? 'confirm' : 'cancel');
    };

    const titleId = `confirm-title-${Date.now()}`;
    const cancelButton = h('button', {
      class: 'btn btn-ghost',
      type: 'button',
      onClick: () => finish(false, modal)
    }, cancelText);
    const confirmButton = h('button', {
      class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
      type: 'button',
      onClick: () => finish(true, modal)
    }, confirmText);

    const content = h('div', { class: 'confirm-content' },
      h('h2', { id: titleId, class: 'modal-title' }, title || t('common.confirm')),
      message ? h('p', { class: 'modal-text' }, message) : null,
      h('div', { class: 'modal-actions' }, cancelButton, confirmButton)
    );

    const modal = openModal(content, {
      className: 'modal-sm',
      labelledBy: titleId,
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }
    });

    setTimeout(() => (danger ? cancelButton : confirmButton).focus(), 30);
  });
}

// ---------------------------------------------------------------------------
// Theme, PWA install, network pill
// ---------------------------------------------------------------------------
export function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

export function applyTheme(theme, persist = true) {
  const next = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  if (persist) storageSet('dropfile:theme', next);
  const iconHost = $('#themeToggleIcon');
  if (iconHost) iconHost.innerHTML = iconSvg(next === 'dark' ? 'sun' : 'moon');
  const toggle = $('#themeToggle');
  if (toggle) {
    toggle.setAttribute('aria-label', next === 'dark' ? t('shell.themeToLight') : t('shell.themeToDark'));
    toggle.setAttribute('title', next === 'dark' ? t('shell.themeLightTitle') : t('shell.themeDarkTitle'));
  }
}

let installPromptEvent = null;

function setupInstallPrompt() {
  const button = $('#installBtn');
  if (!button) return;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPromptEvent = event;
    button.hidden = false;
  });

  button.addEventListener('click', async () => {
    if (!installPromptEvent) return;
    button.hidden = true;
    installPromptEvent.prompt();
    try {
      const choice = await installPromptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') toast(t('common.installAccepted'), 'success');
    } catch {
      // Ignore prompt errors.
    }
    installPromptEvent = null;
  });

  window.addEventListener('appinstalled', () => {
    installPromptEvent = null;
    button.hidden = true;
    toast(t('common.installed'), 'success');
  });
}

export async function refreshNetworkPill() {
  const pill = $('#netPill');
  const text = $('#netPillText');
  if (!pill || !text) return null;

  try {
    const info = await api('/api/info');
    const lan = (info.addresses || []).filter((item) => !item.virtual || (info.addresses || []).length === 1);
    if (info.recommendedBaseUrl && !/^https?:\/\/(localhost|127\.|\[::1\])/i.test(info.recommendedBaseUrl)) {
      pill.dataset.state = 'ok';
      text.textContent = t('net.ok');
      pill.title = t('net.okTitle', { url: info.recommendedBaseUrl });
    } else if (lan.length || (info.addresses || []).length) {
      pill.dataset.state = 'ok';
      text.textContent = t('net.ok');
      pill.title = t('net.okTitle', { url: info.recommendedBaseUrl });
    } else {
      pill.dataset.state = 'warn';
      text.textContent = t('net.none');
      pill.title = t('net.noneTitle');
    }
    return info;
  } catch {
    pill.dataset.state = 'bad';
    text.textContent = t('net.down');
    pill.title = t('net.downTitle');
    return null;
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // The app works perfectly without offline caching.
    });
  });
}

// ---------------------------------------------------------------------------
// Viewport zoom lock: pinching / double-tap zoom breaks the responsive layout
// on phones, so it is disabled on every screen (the viewport meta and CSS also
// request it; these listeners cover iOS Safari's gesture events as well).
// ---------------------------------------------------------------------------
let zoomLockInstalled = false;

export function installZoomLock() {
  if (zoomLockInstalled) return;
  zoomLockInstalled = true;
  const prevent = (event) => {
    if (event.cancelable) event.preventDefault();
  };
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(name, prevent, { passive: false });
  }
  document.addEventListener(
    'touchmove',
    (event) => {
      if (event.touches && event.touches.length > 1) prevent(event);
    },
    { passive: false }
  );
  document.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey) prevent(event);
    },
    { passive: false }
  );
  document.addEventListener('dblclick', prevent, { passive: false });
}

/** True when the page runs inside the native dropFile host app (Android/iOS WebView). */
export function isHostApp() {
  return /DropFileHostApp/i.test(navigator.userAgent || '');
}

/** Where "home" is: the app's first screen (/send) inside the host app, the web home otherwise. */
export function homePath() {
  return isHostApp() ? '/send' : '/';
}

export function initGlobalUI() {
  installZoomLock();
  initI18n();
  hydrateIcons();
  applyTheme(currentTheme(), false);

  const brand = $('.topbar-brand');
  if (brand && isHostApp()) brand.setAttribute('href', homePath());

  const themeToggle = $('#themeToggle');
  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
    });
  }

  const langToggle = $('#langToggle');
  if (langToggle) {
    langToggle.addEventListener('click', () => {
      setLang(getLang() === 'fa' ? 'en' : 'fa');
    });
  }

  window.addEventListener('dropfile:langchange', () => {
    applyTheme(currentTheme(), false);
    void refreshNetworkPill();
  });

  setupInstallPrompt();
  void refreshNetworkPill();
  registerServiceWorker();
}

// ---------------------------------------------------------------------------
// Misc UI builders shared by views
// ---------------------------------------------------------------------------
export function spinner(label = '') {
  return h('span', { class: 'inline-loading' },
    h('span', { class: 'spinner spinner-sm', 'aria-hidden': 'true' }),
    label ? h('span', null, label) : null
  );
}

export function loadingBlock(label = '') {
  return h('div', { class: 'route-loading', role: 'status' },
    h('span', { class: 'spinner', 'aria-hidden': 'true' }),
    h('span', null, label || t('common.loading'))
  );
}

export function errorState({ iconName = 'alert', title, message, actionLabel, onAction, href }) {
  return h('section', { class: 'center-stage' },
    h('div', { class: 'card message-card' },
      h('div', { class: 'message-icon message-icon-warn' }, icon(iconName)),
      h('h1', { class: 'message-title' }, title),
      message ? h('p', { class: 'message-text' }, message) : null,
      actionLabel
        ? href
          ? h('a', { class: 'btn btn-primary btn-lg', href, dataset: { link: '' } }, actionLabel)
          : h('button', { class: 'btn btn-primary btn-lg', type: 'button', onClick: onAction }, actionLabel)
        : null
    )
  );
}

export function brandMark(extraClass = '') {
  return h('img', { src: '/icons/logo.svg', width: 44, height: 44, alt: '', class: `brand-mark ${extraClass}`.trim() });
}

export function fileTile(item, { showThumb = true } = {}) {
  const tile = h('div', { class: `file-tile file-tile-${item.category || 'other'}` });
  if (showThumb && item.category === 'image' && item.previewUrl) {
    const img = h('img', {
      src: item.previewUrl,
      alt: '',
      loading: 'lazy',
      decoding: 'async',
      onError: () => {
        img.remove();
        tile.appendChild(icon(categoryIcon(item.category)));
      }
    });
    tile.appendChild(img);
  } else {
    tile.appendChild(icon(categoryIcon(item.category)));
  }
  return tile;
}
