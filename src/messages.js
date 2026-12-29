'use strict';

// Server-side bilingual messages (Persian / English). API responses pick the
// language from `?lang=`, the `X-Lang` header, or `Accept-Language`; Persian is
// the default when none of them is present.

const MESSAGES = {
  fa: {
    roomNotFound: 'اتاق پیدا نشد یا بسته شده است.',
    unauthorized: 'دسترسی معتبر نیست. لطفاً دوباره به اتاق وصل شو.',
    forbiddenHostOnly: 'این کار فقط از دستگاه سازنده اتاق ممکن است.',
    notPaired: 'این اتاق هنوز به دستگاه دوم وصل نشده است؛ بعد از پیوستن دستگاه دیگر می‌توانی بفرستی و دریافت کنی.',
    emptyText: 'متنی برای ارسال وارد نشده است.',
    textTooLong: 'متن طولانی‌تر از حد مجاز است (حداکثر {max} نویسه).',
    roomFull: 'ظرفیت این اتاق برای موارد بیشتر تکمیل شده است. لطفاً اتاق جدیدی بساز.',
    roomFullShort: 'ظرفیت این اتاق برای موارد بیشتر تکمیل شده است. برای ادامه، اتاق جدیدی بساز.',
    roomBytesFull: 'حجم فایل‌های این اتاق به حد مجاز رسیده است. لطفاً اتاق جدیدی بساز.',
    noFile: 'هیچ فایلی دریافت نشد.',
    fileNotFound: 'فایل مورد نظر پیدا نشد یا حذف شده است.',
    notPreviewable: 'این فایل قابل پیش‌نمایش نیست؛ لطفاً آن را دانلود کن.',
    apiNotFound: 'مسیر مورد نظر پیدا نشد.',
    fileTooLarge: 'حجم فایل بیشتر از حد مجاز است (حداکثر {limit} برای هر فایل).',
    tooManyFiles: 'تعداد فایل‌های ارسالی در یک درخواست بیش از حد مجاز است.',
    uploadError: 'ارسال فایل ناموفق بود. لطفاً دوباره تلاش کن.',
    bodyTooLarge: 'حجم درخواست بیش از حد مجاز است.',
    badJson: 'ساختار درخواست معتبر نیست.',
    internalError: 'خطای داخلی سرور رخ داد. لطفاً دوباره تلاش کن.',
    serverBusy: 'ظرفیت اتاق‌های فعال تکمیل است. لطفاً کمی بعد دوباره تلاش کن.',
    tooManyRooms: 'تعداد اتاق‌های فعال این دستگاه زیاد است. ابتدا اتاق‌های قبلی را ببند.',
    alreadyPairedShort: 'این اتاق هم‌اکنون به یک دستگاه دیگر متصل است.',
    alreadyPairedLong: 'این اتاق هم‌اکنون به یک دستگاه دیگر متصل است. برای اتصال دستگاه جدید، اتاق فعلی را ببند و اتاق تازه‌ای بساز.',
    pairLocked: 'تلاش‌های نادرست زیاد بود. لطفاً {seconds} ثانیه دیگر دوباره تلاش کن یا از میزبان بخواه کد امنیتی را تازه کند.',
    pairLockedOut: 'کد امنیتی {max} بار نادرست وارد شد. برای جلوگیری از حدس زدن، ورود کد برای مدتی قفل شد. از میزبان بخواه کد را تازه کند یا بعداً دوباره تلاش کن.',
    invalidCode: 'کد امنیتی نادرست است. {left} تلاش دیگر باقی مانده است.',
    defaultHostName: 'میزبان',
    defaultGuestName: 'دستگاه دوم',
    defaultDeviceName: 'دستگاه',

    'console.portInUse': 'پورت {port} در حال استفاده است.',
    'console.portHint': 'یا برنامه دیگری را ببند، یا با PORT=3100 npm start برنامه را روی پورت دیگری اجرا کن.',
    'console.title': 'dropFile 2 — انتقال محلی فایل و متن',
    'console.localUrl': 'روی همین دستگاه:      http://localhost:{port}',
    'console.publicUrl': 'آدرس عمومی (PUBLIC_URL): {url}',
    'console.lanIntro': 'آدرس برای دستگاه‌های دیگر در همین شبکه:',
    'console.recommended': '← پیشنهادی',
    'console.virtual': '(آداپتور مجازی)',
    'console.noLan': '⚠ آدرس شبکه محلی پیدا نشد. کامپیوتر را به وای‌فای یا هات‌اسپات وصل کن.',
    'console.tip1': 'هر دو دستگاه باید روی یک شبکه (وای‌فای یا هات‌اسپات مشترک) باشند.',
    'console.tip2': 'در مرورگر، «ساخت اتاق مشترک» را بزن تا QR و کد امنیتی ساخته شود.',
    'console.tip3': 'این پنجره را تا پایان انتقال باز نگه دار. برای خروج Ctrl+C را بزن.',
    'console.stopping': 'در حال بستن dropFile ({signal})...',
    'console.shutdownError': 'خطا هنگام بستن برنامه:'
  },
  en: {
    roomNotFound: 'Room not found or already closed.',
    unauthorized: 'Invalid access. Please reconnect to the room.',
    forbiddenHostOnly: 'Only the device that created the room can do this.',
    notPaired: 'This room is not paired with a second device yet; you can send and receive once the other device joins.',
    emptyText: 'No text was entered to send.',
    textTooLong: 'The text is too long (maximum {max} characters).',
    roomFull: 'This room has reached its item limit. Please create a new room.',
    roomFullShort: 'This room has reached its item limit. Create a new room to continue.',
    roomBytesFull: 'This room has reached its storage limit. Please create a new room.',
    noFile: 'No file was received.',
    fileNotFound: 'The requested file was not found or has been deleted.',
    notPreviewable: 'This file cannot be previewed; please download it.',
    apiNotFound: 'The requested route was not found.',
    fileTooLarge: 'The file is larger than allowed (maximum {limit} per file).',
    tooManyFiles: 'Too many files in one request.',
    uploadError: 'File upload failed. Please try again.',
    bodyTooLarge: 'The request body is too large.',
    badJson: 'The request body is not valid JSON.',
    internalError: 'An internal server error occurred. Please try again.',
    serverBusy: 'All active room slots are in use. Please try again shortly.',
    tooManyRooms: 'This device has too many active rooms. Close the previous rooms first.',
    alreadyPairedShort: 'This room is already connected to another device.',
    alreadyPairedLong: 'This room is already connected to another device. To connect a new device, close the current room and create a new one.',
    pairLocked: 'Too many wrong attempts. Please try again in {seconds} seconds or ask the host to refresh the security code.',
    pairLockedOut: 'The security code was entered wrong {max} times. To prevent guessing, code entry is locked for a while. Ask the host to refresh the code or try again later.',
    invalidCode: 'The security code is incorrect. {left} attempts remaining.',
    defaultHostName: 'Host',
    defaultGuestName: 'Second device',
    defaultDeviceName: 'Device',

    'console.portInUse': 'Port {port} is already in use.',
    'console.portHint': 'Close the other app, or run dropFile on another port with PORT=3100 npm start.',
    'console.title': 'dropFile 2 — local file & text sharing',
    'console.localUrl': 'On this device:        http://localhost:{port}',
    'console.publicUrl': 'Public URL (PUBLIC_URL): {url}',
    'console.lanIntro': 'Address for other devices on this network:',
    'console.recommended': '← recommended',
    'console.virtual': '(virtual adapter)',
    'console.noLan': '⚠ No local network address found. Connect the computer to Wi-Fi or a hotspot.',
    'console.tip1': 'Both devices must be on the same network (shared Wi-Fi or hotspot).',
    'console.tip2': 'In the browser, choose “Create a shared room” to get a QR code and security code.',
    'console.tip3': 'Keep this window open until you are done. Press Ctrl+C to exit.',
    'console.stopping': 'Shutting down dropFile ({signal})...',
    'console.shutdownError': 'Error while shutting down:'
  }
};

function normalizeLang(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'fa' || raw.startsWith('fa-') || raw === 'per' || raw === 'pes') return 'fa';
  if (raw === 'en' || raw.startsWith('en-')) return 'en';
  return null;
}

function langFromAcceptLanguage(header) {
  const parts = String(header || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  for (const part of parts) {
    const [tag, ...params] = part.split(';').map((piece) => piece.trim());
    let quality = 1;
    for (const param of params) {
      const match = /^q=([0-9.]+)$/i.exec(param);
      if (match) quality = Number(match[1]);
    }
    if (!Number.isFinite(quality) || quality <= 0) continue;
    const lang = normalizeLang(tag);
    if (lang) return lang;
  }
  return null;
}

/** Picks the response language for an Express request (defaults to Persian). */
function resolveLang(req) {
  if (!req) return 'fa';
  const queryLang = req.query ? normalizeLang(req.query.lang) : null;
  if (queryLang) return queryLang;
  if (typeof req.get === 'function') {
    const headerLang = normalizeLang(req.get('x-lang'));
    if (headerLang) return headerLang;
    const accept = langFromAcceptLanguage(req.get('accept-language'));
    if (accept) return accept;
  }
  return 'fa';
}

function formatNum(lang, value) {
  try {
    return new Intl.NumberFormat(lang === 'fa' ? 'fa-IR' : 'en-US').format(Number(value) || 0);
  } catch {
    return String(value);
  }
}

/** Formats a byte limit for messages ("2048 مگابایت" / "2048 MB"). */
function formatLimit(bytes, lang = 'fa') {
  const GB = 1024 * 1024 * 1024;
  const MB = 1024 * 1024;
  if (bytes >= GB) {
    const value = bytes / GB;
    const shown = Number.isInteger(value) ? value : value.toFixed(1);
    return lang === 'fa' ? `${shown} گیگابایت` : `${shown} GB`;
  }
  const shown = Math.round(bytes / MB);
  return lang === 'fa' ? `${shown} مگابایت` : `${shown} MB`;
}

/** Translates a server message key, replacing `{name}` placeholders. */
function t(lang, key, params = {}) {
  const table = MESSAGES[lang] || MESSAGES.fa;
  let template = table[key];
  if (template === undefined) template = MESSAGES.fa[key];
  if (template === undefined) return key;
  if (!params || typeof params !== 'object') return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => {
    const value = params[name];
    if (value === undefined || value === null) return '';
    return typeof value === 'number' ? formatNum(lang, value) : String(value);
  });
}

/** Language for terminal output: DROPFILE_LANG / LANG / LC_ALL, else Persian. */
function consoleLang(env = process.env) {
  return normalizeLang(env.DROPFILE_LANG) || normalizeLang(env.LC_ALL) || normalizeLang(env.LANG) || 'fa';
}

module.exports = { MESSAGES, normalizeLang, langFromAcceptLanguage, resolveLang, formatNum, formatLimit, t, consoleLang };
