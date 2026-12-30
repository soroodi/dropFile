'use strict';

/**
 * End-to-end browser test for dropFile.
 * Runs headless Chrome (via playwright-core) against an in-process server:
 * desktop room creator + mobile joiner, full pairing → two-way text/file
 * exchange → preview → download → reload/resume → close flow, where BOTH
 * devices send and receive. Screenshots can be saved by setting SHOTS_DIR.
 * Usage: npm run test:e2e
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const QRCode = require('qrcode');
const { createServer } = require('../src/app');

const ROOT = path.join(__dirname, '..');
const SHOTS_DIR = process.env.SHOTS_DIR || '';
// A realistic iPhone Safari user agent so device detection picks "iPhone" and
// the mobile layouts are exercised the same way a real phone would see them.
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dropfile-e2e-'));
const downloadsDir = path.join(tempRoot, 'downloads');
const uploadsDir = path.join(tempRoot, 'uploads');
fs.mkdirSync(downloadsDir, { recursive: true });
if (SHOTS_DIR) fs.mkdirSync(SHOTS_DIR, { recursive: true });

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('No Chrome/Edge/Chromium binary found. Set CHROME_PATH to run the E2E test.');
}

function step(message) {
  console.log(`\n• ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Seeds saved language/theme preferences before any page script runs. */
async function seedPrefs(context, { lang, theme } = {}) {
  await context.addInitScript(
    ({ lang, theme }) => {
      try {
        if (lang) localStorage.setItem('dropfile:lang', lang);
        if (theme) localStorage.setItem('dropfile:theme', theme);
      } catch {
        // Ignore storage errors on non-origin documents.
      }
    },
    { lang: lang || null, theme: theme || null }
  );
}

async function waitForToastsGone(page, timeout = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if ((await page.locator('.toast').count()) === 0) return;
    await sleep(120);
  }
}

async function screenshot(page, name, { fullPage = true, clean = false } = {}) {
  if (!SHOTS_DIR) return;
  if (clean) await waitForToastsGone(page);
  if (fullPage) {
    // Fixed/sticky elements (header, skip link) are painted at the current
    // scroll offset in full-page captures, so always start from the top.
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(80);
  }
  await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`), fullPage, animations: 'disabled' });
}

function watchPage(page, label) {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(`[${label}] pageerror: ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Expected HTTP failures from deliberate negative tests are logged by Chrome
    // as "Failed to load resource"; everything else is a real problem.
    if (/Failed to load resource/i.test(text)) return;
    pageErrors.push(`[${label}] console.error: ${text}`);
  });
  return pageErrors;
}

async function assertNoOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 1,
    `${label}: horizontal overflow (${metrics.scrollWidth} > ${metrics.innerWidth})`
  );
}

async function waitForCount(locator, expected, timeout = 10000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if ((await locator.count()) === expected) return;
    await sleep(80);
  }
  assert.equal(await locator.count(), expected, `expected ${expected} elements for ${locator}`);
}

/** Waits until a success toast whose text matches `pattern` is on screen. */
async function waitForToast(page, pattern, timeout = 8000) {
  try {
    await page.waitForFunction(
      (source) => {
        const re = new RegExp(source);
        return Array.from(document.querySelectorAll('.toast-success')).some((el) => re.test(el.textContent || ''));
      },
      pattern.source,
      { timeout }
    );
  } catch (error) {
    const seen = await page.locator('.toast').allInnerTexts().catch(() => []);
    throw new Error(`Toast ${pattern} not seen on "${await page.title()}". Toasts on screen: ${JSON.stringify(seen)}`);
  }
}

/** Checks the text/shape of a file card identified by its file name. */
function fileCard(page, name) {
  return page.locator('.received-file-item', { hasText: name });
}

// Chrome refuses to open pages on a handful of "unsafe" ports (6697 among
// them), so ask the OS for an ephemeral port only inside a safe high range.
const BLOCKED_PORTS = new Set([6697]);
async function startTestServer(options) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const port = 20000 + Math.floor(Math.random() * 30000);
    if (BLOCKED_PORTS.has(port)) continue;
    try {
      return await createServer({ ...options, port });
    } catch (error) {
      if (error && error.code === 'EADDRINUSE') continue;
      throw error;
    }
  }
  throw new Error('Could not find a free, browser-safe port for the E2E server');
}

async function main() {
  const server = await startTestServer({
    host: '127.0.0.1',
    uploadsDir,
    cleanUploadsOnStart: false,
    roomTtlMs: 15 * 60 * 1000,
    janitorIntervalMs: 60 * 60 * 1000,
    logRequests: false
  });
  const baseUrl = `http://127.0.0.1:${server.port}`;
  console.log(`dropFile E2E server: ${baseUrl}`);

  const browser = await chromium.launch({
    executablePath: findChrome(),
    headless: true,
    // A synthetic camera lets the E2E test exercise the live QR scanner modal.
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
  });
  let failure = null;

  try {
    // -----------------------------------------------------------------------
    // Contexts
    // -----------------------------------------------------------------------
    const desktopContext = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      locale: 'fa-IR',
      acceptDownloads: true
    });
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_UA,
      locale: 'fa-IR',
      acceptDownloads: true
    });
    await mobileContext.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseUrl }).catch(() => {});
    await desktopContext.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseUrl }).catch(() => {});
    // The Persian end-to-end flow opts into Persian + light theme explicitly;
    // the defaults (English + dark) are verified separately below.
    await seedPrefs(desktopContext, { lang: 'fa', theme: 'light' });
    await seedPrefs(mobileContext, { lang: 'fa', theme: 'light' });

    const host = await desktopContext.newPage();
    const guest = await mobileContext.newPage();
    const errors = [...watchPage(host, 'host'), ...watchPage(guest, 'guest')];
    host.on('dialog', (dialog) => dialog.dismiss());
    guest.on('dialog', (dialog) => dialog.dismiss());

    // -----------------------------------------------------------------------
    // 0. Defaults: English UI + dark theme for fresh visitors
    // -----------------------------------------------------------------------
    step('Defaults: a fresh visitor gets English UI and dark theme regardless of browser language/theme');
    const defaultsCtx = await browser.newContext({
      viewport: { width: 1024, height: 720 },
      locale: 'fa-IR',
      colorScheme: 'light'
    });
    const defaultsPage = await defaultsCtx.newPage();
    const defaultsErrors = watchPage(defaultsPage, 'defaults');
    await defaultsPage.goto(baseUrl, { waitUntil: 'networkidle' });
    await defaultsPage.waitForSelector('.hero-title');
    assert.equal(await defaultsPage.getAttribute('html', 'lang'), 'en', 'default language is English');
    assert.equal(await defaultsPage.getAttribute('html', 'dir'), 'ltr', 'default direction is LTR');
    assert.equal(await defaultsPage.getAttribute('html', 'data-theme'), 'dark', 'default theme is dark');
    assert.equal(await defaultsPage.title(), 'dropFile | Fast local file & text transfer');
    assert.match(await defaultsPage.locator('.hero-title').innerText(), /Share files and text/i);
    assert.equal(await defaultsPage.locator('#langToggleText').innerText(), 'فا');
    assert.equal(await defaultsPage.locator('.site-footer').count(), 0, 'footer is removed');
    await assertNoOverflow(defaultsPage, 'defaults page');
    await defaultsCtx.close();
    errors.push(...defaultsErrors);

    // -----------------------------------------------------------------------
    // 1. Home page (desktop)
    // -----------------------------------------------------------------------
    step('Home page renders (desktop, light) with symmetric room copy');
    await host.goto(baseUrl, { waitUntil: 'networkidle' });
    await host.waitForSelector('.hero-title');
    assert.match(await host.title(), /dropFile/);
    assert.equal(await host.locator('.role-card').count(), 2);
    assert.equal(await host.locator('.role-card.role-send').count(), 1);
    assert.equal(await host.locator('.role-card.role-receive').count(), 1);
    assert.equal(await host.locator('.step-card').count(), 3);
    assert.equal(await host.locator('.feature-card').count(), 4);
    const homeText = await host.locator('.home-page').innerText();
    assert.ok(!/فرستنده|گیرنده|ارسال‌کننده|دریافت‌کننده/.test(homeText), 'home copy must not use sender/receiver roles');
    assert.match(homeText, /اتاق مشترک/);
    await assertNoOverflow(host, 'home desktop');
    assert.equal(await host.locator('#netPill').getAttribute('data-state'), 'ok');
    await screenshot(host, '01-home-desktop-light');

    // -----------------------------------------------------------------------
    // 2. Host creates the shared room
    // -----------------------------------------------------------------------
    step('Host opens /send, names the device and creates a shared room');
    await host.click('.role-send');
    await host.waitForSelector('.setup-card');
    assert.equal(new URL(host.url()).pathname, '/send');
    const setupBar = await host.locator('.setup-card').evaluate((el) => {
      const style = getComputedStyle(el, '::before');
      return { content: style.content, display: style.display };
    });
    assert.ok(
      setupBar.content === 'none' || setupBar.content === 'normal' || setupBar.display === 'none',
      `setup card must not draw a top accent bar (${JSON.stringify(setupBar)})`
    );
    assert.equal(await host.title(), 'ساخت اتاق | dropFile');
    await screenshot(host, '02-host-setup-desktop');
    await host.fill('#hostName', 'لپ‌تاپ علی');
    await host.click('.setup-form button[type=submit]');
    await host.waitForSelector('.waiting-page');
    await host.waitForSelector('.qr-image');
    await host.waitForFunction(() => document.querySelectorAll('.pair-digit').length === 6);
    const roomCode = (await host.locator('.qr-room-code-value').innerText()).trim();
    const pairingCode = (await host.locator('.pair-digit').allInnerTexts()).join('').trim();
    assert.match(roomCode, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    assert.match(pairingCode, /^\d{6}$/);
    const joinUrl = (await host.locator('.link-text').innerText()).trim();
    assert.ok(joinUrl.endsWith(`/r/${roomCode.replace('-', '')}`), `unexpected join URL: ${joinUrl}`);
    assert.equal(await host.locator('.shared-room').count(), 0, 'sharing UI stays hidden while waiting for the other device');
    assert.equal(await host.locator('#textInput').count(), 0, 'host cannot send before the room is paired');
    const qrDataUrl = await host.locator('.qr-image').getAttribute('src');
    assert.match(qrDataUrl, /^data:image\/png;base64,/);
    const qrNatural = await host.locator('.qr-image').evaluate((img) => img.naturalWidth);
    assert.ok(qrNatural >= 300, 'QR image should be a real decoded bitmap');
    // Decode the rendered QR with the same jsQR library the in-app scanner uses.
    const qrDecoded = await host.evaluate(async (dataUrl) => {
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const context2d = canvas.getContext('2d', { willReadFrequently: true });
      context2d.drawImage(img, 0, 0);
      const pixels = context2d.getImageData(0, 0, canvas.width, canvas.height);
      const result = window.jsQR(pixels.data, pixels.width, pixels.height);
      return result ? result.data : null;
    }, qrDataUrl);
    assert.equal(qrDecoded, joinUrl, 'QR must encode the room join URL');
    assert.equal(await host.locator('.qr-status-pill').isVisible(), true);
    // The room code lives directly under the QR, the URL stays complete on one line,
    // and the extra explanation blocks were replaced by a short security-code hint.
    const desktopWaitingLayout = await host.evaluate(() => {
      const qr = document.querySelector('.qr-image').getBoundingClientRect();
      const code = document.querySelector('.qr-room-code-value');
      const codeBox = code.getBoundingClientRect();
      const linkEl = document.querySelector('.link-text');
      const link = linkEl.getBoundingClientRect();
      const linkStyle = getComputedStyle(linkEl);
      const lineHeight = parseFloat(linkStyle.lineHeight) || parseFloat(linkStyle.fontSize) * 1.2;
      const copy = document.querySelector('.copy-link-btn').getBoundingClientRect();
      return {
        codeBelowQr: codeBox.top >= qr.bottom - 1,
        codeInQrCard: Boolean(code.closest('.qr-card')),
        codeText: code.textContent.trim(),
        codeFont: parseFloat(getComputedStyle(code).fontSize),
        linkFont: parseFloat(linkStyle.fontSize),
        linkLines: Math.round(link.height / lineHeight),
        linkWhiteSpace: linkStyle.whiteSpace,
        linkClipped: linkEl.scrollWidth > linkEl.clientWidth + 1,
        overlap:
          Math.min(link.right, copy.right) - Math.max(link.left, copy.left) > 1 &&
          Math.min(link.bottom, copy.bottom) - Math.max(link.top, copy.top) > 1,
        altSections: document.querySelectorAll('.alt-details, .alt-links').length,
        codeExtras: document.querySelectorAll('.code-note, .how-list, .code-card .step-head p').length,
        pageHead: document.querySelectorAll('.page-head').length,
        footnote: (document.querySelector('.qr-footnote')?.textContent || '').trim()
      };
    });
    assert.equal(desktopWaitingLayout.codeBelowQr, true, 'room code must be under the QR code');
    assert.equal(desktopWaitingLayout.codeInQrCard, true, 'room code must be in the QR card');
    assert.equal(desktopWaitingLayout.codeText, roomCode);
    assert.ok(desktopWaitingLayout.codeFont >= 24, `room code font too small: ${desktopWaitingLayout.codeFont}`);
    assert.equal(desktopWaitingLayout.linkLines, 1, 'room URL must fit on one line on desktop');
    assert.equal(desktopWaitingLayout.linkWhiteSpace, 'nowrap');
    assert.ok(desktopWaitingLayout.linkFont >= 10, `room URL font too small on desktop: ${desktopWaitingLayout.linkFont}`);
    assert.equal(desktopWaitingLayout.linkClipped, false, 'room URL must not be truncated on desktop');
    assert.equal(desktopWaitingLayout.overlap, false, 'copy button must not overlap the room URL');
    assert.equal(desktopWaitingLayout.altSections, 0, '"Other network links" section must be removed');
    assert.equal(desktopWaitingLayout.codeExtras, 0, 'security code card must stay concise');
    assert.equal(desktopWaitingLayout.pageHead, 0, 'no "Room is ready" / "Back to home" row under the header');
    assert.match(desktopWaitingLayout.footnote, /کد امنیتی/);
    await assertNoOverflow(host, 'host waiting desktop');
    await screenshot(host, '03-host-waiting-desktop-light');

    // Copy the join link from the waiting page.
    await host.click('.waiting-page .copy-link-btn');
    await host.waitForFunction(() => navigator.clipboard.readText().then((text) => text.trim() === document.querySelector('.link-text').textContent.trim()).catch(() => false));

    // Regenerate pairing code
    step('Host regenerates the pairing code');
    await host.click('.regen-code-btn');
    await host.waitForFunction((oldCode) => {
      const digits = Array.from(document.querySelectorAll('.pair-digit')).map((el) => el.textContent).join('').trim();
      return digits.length === 6 && digits !== oldCode;
    }, pairingCode);
    const pairingCode2 = (await host.locator('.pair-digit').allInnerTexts()).join('').trim();
    assert.notEqual(pairingCode2, pairingCode);
    console.log(`  room ${roomCode} · pairing code ${pairingCode} → ${pairingCode2}`);

    // -----------------------------------------------------------------------
    // 3. Joiner landing (mobile)
    // -----------------------------------------------------------------------
    step('Guest opens /receive on mobile, sees the join landing page');
    await guest.goto(`${baseUrl}/receive`, { waitUntil: 'networkidle' });
    await guest.waitForSelector('.scan-card');
    assert.equal(await guest.title(), 'پیوستن به اتاق | dropFile');
    assert.equal(await guest.locator('.room-code-card').isVisible(), true);
    // 127.0.0.1 counts as a secure context, so the live scanner is offered here.
    // On a plain-HTTP LAN address it is hidden and the photo/native path is shown instead.
    assert.equal(await guest.evaluate(() => window.isSecureContext), true);
    assert.equal(await guest.locator('.scan-live-btn').isVisible(), true, 'live scanning button shows on secure origins (HTTPS / localhost)');
    assert.equal(await guest.locator('.scan-card .inline-note.info').count(), 0, 'no insecure-origin notice on secure origins');
    assert.equal(await guest.locator('.capture-btn').isVisible(), true);
    const landingText = await guest.locator('.receive-page').innerText();
    assert.ok(!/فرستنده|گیرنده/.test(landingText), 'join copy must not use sender/receiver roles');
    await assertNoOverflow(guest, 'receive landing mobile');
    await screenshot(guest, '04-receive-mobile-light');

    // Live scanner modal (uses the synthetic camera provided to headless Chrome).
    step('Guest opens the live camera scanner modal and closes it cleanly');
    await guest.click('.scan-live-btn');
    await guest.waitForSelector('.modal-scanner .scanner-video');
    await guest.waitForFunction(() => {
      const status = document.querySelector('.scanner-status');
      const overlay = document.querySelector('.scanner-overlay');
      if (!status) return false;
      const started = status.dataset.kind === 'info' && (document.querySelector('.scanner-video')?.readyState || 0) >= 2;
      const failed = Boolean(overlay && !overlay.hidden);
      return started || failed;
    }, null, { timeout: 12000 });
    const scannerStarted = await guest.evaluate(() => document.querySelector('.scanner-status')?.dataset.kind === 'info');
    assert.equal(scannerStarted, true, 'live scanner should start reading frames from the camera stream');
    assert.match(await guest.locator('.scanner-status').innerText(), /QR اتاق/);
    await screenshot(guest, '04b-live-scanner-mobile', { fullPage: false });
    await guest.click('.modal-scanner .modal-head .icon-btn');
    await guest.waitForSelector('.modal-scanner', { state: 'detached' });
    assert.equal(await guest.locator('.scan-card').isVisible(), true);

    // Invalid manual code → inline error
    await guest.fill('#roomCodeInput', 'AB');
    await guest.click('.room-code-form button[type=submit]');
    await guest.waitForSelector('#roomCodeError.show');
    assert.ok((await guest.locator('#roomCodeError').innerText()).length > 5);

    // Valid code → navigates to /r/<code>
    await guest.fill('#roomCodeInput', roomCode.toLowerCase().replace('-', ''));
    assert.equal(await guest.inputValue('#roomCodeInput'), roomCode, 'input auto-formats as XXXX-XXXX');
    await guest.click('.room-code-form button[type=submit]');
    await guest.waitForSelector('.pair-card');
    assert.equal(new URL(guest.url()).pathname, `/r/${roomCode.replace('-', '')}`);
    assert.equal(await guest.title(), 'اتاق مشترک | dropFile');
    await guest.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('otp-input'));
    assert.match(await guest.locator('.pair-sender-name').innerText(), /لپ‌تاپ علی/);
    assert.equal(await guest.inputValue('#guestName'), 'آیفون', 'device detection pre-fills the iPhone label');
    await assertNoOverflow(guest, 'pair page mobile');
    await screenshot(guest, '05-pair-mobile-light');

    // -----------------------------------------------------------------------
    // 3b. Photo-of-QR path (works on plain HTTP LAN): feed a real QR PNG into
    //     the capture input and expect the app to decode it and open /r/<code>.
    // -----------------------------------------------------------------------
    step('Guest scans a photo of the QR from /receive (capture input → jsQR)');
    await guest.goto(`${baseUrl}/receive`, { waitUntil: 'networkidle' });
    await guest.waitForSelector('.capture-btn');
    const qrPngPath = path.join(tempRoot, 'qr-photo.png');
    fs.writeFileSync(
      qrPngPath,
      await QRCode.toBuffer(joinUrl, { type: 'png', width: 720, margin: 3, errorCorrectionLevel: 'M' })
    );
    await guest.setInputFiles('.capture-btn input[type=file]', qrPngPath);
    await guest.waitForSelector('.pair-card', { timeout: 10000 });
    assert.equal(new URL(guest.url()).pathname, `/r/${roomCode.replace('-', '')}`, 'decoded QR navigates to the room page');
    await guest.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('otp-input'));

    // A non-dropFile QR / unreadable image shows a friendly inline error instead.
    const junkPngPath = path.join(tempRoot, 'not-a-qr.png');
    fs.writeFileSync(
      junkPngPath,
      await QRCode.toBuffer('https://example.com/not-dropfile', { type: 'png', width: 320, margin: 4 })
    );
    await guest.goto(`${baseUrl}/receive`, { waitUntil: 'networkidle' });
    await guest.waitForSelector('.capture-btn');
    await guest.setInputFiles('.capture-btn input[type=file]', junkPngPath);
    await guest.waitForSelector('.scan-card .form-error.show');
    assert.match(await guest.locator('.scan-card .form-error').innerText(), /مربوط به dropFile نیست/);
    assert.equal(new URL(guest.url()).pathname, '/receive', 'foreign QR keeps the user on the landing page');
    await guest.goto(`${baseUrl}/r/${roomCode.replace('-', '')}`, { waitUntil: 'networkidle' });
    await guest.waitForSelector('.pair-card');
    await guest.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('otp-input'));

    // -----------------------------------------------------------------------
    // 4. Pairing: wrong code then correct code
    // -----------------------------------------------------------------------
    step('Guest enters a wrong security code → error with remaining attempts');
    const wrongCode = String((Number(pairingCode2) + 1) % 1_000_000).padStart(6, '0');
    await guest.keyboard.type(wrongCode, { delay: 35 });
    await guest.waitForSelector('#pairError.show');
    const wrongMessage = await guest.locator('#pairError').innerText();
    assert.match(wrongMessage, /نادرست/);
    assert.match(wrongMessage, /تلاش/);
    await screenshot(guest, '06-pair-wrong-mobile');
    // OTP boxes are cleared and refocused after a wrong attempt.
    await guest.waitForFunction(() => {
      const inputs = Array.from(document.querySelectorAll('.otp-input'));
      return inputs.every((input) => input.value === '') && document.activeElement === inputs[0];
    });

    step('Guest enters the correct security code → both devices enter the shared room');
    await guest.keyboard.type(pairingCode2, { delay: 35 });
    await guest.waitForSelector('.shared-room', { timeout: 8000 });
    await host.waitForSelector('.shared-room', { timeout: 8000 });
    await guest.waitForSelector('.presence-pill[data-state="online"]');
    await host.waitForSelector('.presence-pill[data-state="online"]');
    assert.equal(await host.locator('.waiting-page').count(), 0, 'waiting view (QR + code) is replaced by the shared room');
    assert.equal(await guest.locator('.pair-card').count(), 0);
    assert.equal(await guest.title(), 'اتاق مشترک | dropFile');
    assert.equal(await host.title(), 'اتاق مشترک | dropFile');
    assert.equal((await host.locator('.conn-name').innerText()).trim(), 'آیفون', 'host sees the detected guest device name');
    assert.equal((await guest.locator('.conn-name').innerText()).trim(), 'لپ‌تاپ علی', 'guest sees the host name');
    // Both sides get the very same composer + room list.
    for (const page of [host, guest]) {
      assert.equal(await page.locator('.shared-room #textInput').count(), 1);
      assert.equal(await page.locator('.shared-room #fileInput').count(), 1);
      assert.equal(await page.locator('.shared-room .received-item').count(), 0);
      assert.equal(await page.locator('.shared-room .empty-state').isVisible(), true);
      assert.equal(await page.locator('.shared-room .end-room-btn').isVisible(), true);
    }
    await assertNoOverflow(host, 'host room desktop (empty)');
    await assertNoOverflow(guest, 'guest room mobile (empty)');
    await screenshot(host, '07-host-room-desktop-light', { clean: true });
    await screenshot(guest, '08-guest-room-empty-mobile-light', { clean: true });

    // -----------------------------------------------------------------------
    // 4b. Layout order + zoom lock
    // -----------------------------------------------------------------------
    step('Shared room layout: items first, then file sending, then text sending (desktop and mobile)');
    for (const [label, page] of [['host desktop', host], ['guest mobile', guest]]) {
      const order = await page.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            '.shared-room .room-items-card, .shared-room .compose-file-card, .shared-room .compose-text-card'
          )
        ).map((el) =>
          el.classList.contains('room-items-card') ? 'items' : el.classList.contains('compose-file-card') ? 'file' : 'text'
        )
      );
      assert.deepEqual(order, ['items', 'file', 'text'], `${label}: DOM order must be items → file → text`);
    }
    const mobileLayout = await guest.evaluate(() => {
      const rect = (sel) => document.querySelector(sel).getBoundingClientRect();
      const items = rect('.shared-room .room-items-card');
      const file = rect('.shared-room .compose-file-card');
      const text = rect('.shared-room .compose-text-card');
      return { itemsTop: items.top, fileTop: file.top, fileBottom: file.bottom, textTop: text.top };
    });
    assert.ok(mobileLayout.itemsTop < mobileLayout.fileTop, 'mobile: items appear above file sending');
    assert.ok(mobileLayout.fileTop < mobileLayout.fileBottom, 'mobile: file card has height');
    assert.ok(mobileLayout.fileBottom <= mobileLayout.textTop + 1, 'mobile: file sending appears above text sending');
    const desktopLayout = await host.evaluate(() => {
      const rect = (sel) => document.querySelector(sel).getBoundingClientRect();
      const items = rect('.shared-room .room-items-card');
      const file = rect('.shared-room .compose-file-card');
      const text = rect('.shared-room .compose-text-card');
      return {
        itemsBottom: items.bottom,
        fileTop: file.top,
        fileRight: file.right,
        fileLeft: file.left,
        textLeft: text.left,
        textRight: text.right
      };
    });
    assert.ok(desktopLayout.itemsBottom <= desktopLayout.fileTop + 1, 'desktop: items appear above the compose cards');
    assert.ok(
      desktopLayout.fileLeft >= desktopLayout.textRight - 1 && desktopLayout.fileRight > desktopLayout.textLeft,
      'desktop (RTL): the file card sits to the right of the text card (first in reading order)'
    );

    step('Frosted-glass header: theme left, dropFile + network pill center, language right, no logo');
    assert.equal(await host.locator('.site-footer').count(), 0, 'the site footer is removed');
    assert.equal(await guest.locator('.site-footer').count(), 0, 'the site footer is removed on mobile too');
    for (const [label, page] of [['host', host], ['guest', guest]]) {
      const layout = await page.evaluate(() => {
        const rect = (el) => el.getBoundingClientRect();
        const theme = rect(document.querySelector('#themeToggle'));
        const pill = rect(document.querySelector('.topbar-pill'));
        const lang = rect(document.querySelector('#langToggle'));
        const brand = rect(document.querySelector('.topbar-brand'));
        const net = rect(document.querySelector('#netPill'));
        const pillStyle = getComputedStyle(document.querySelector('.topbar-pill'));
        const barStyle = getComputedStyle(document.querySelector('.topbar'));
        const avatar = rect(document.querySelector('.conn-who .avatar'));
        const name = document.querySelector('.conn-name');
        const nameRange = document.createRange();
        nameRange.selectNodeContents(name);
        const nameText = nameRange.getBoundingClientRect();
        return {
          themeLeft: theme.right <= pill.left + 1,
          langRight: lang.left >= pill.right - 1,
          brandAboveNet: brand.bottom <= net.top + 1,
          pillCentered: Math.abs((pill.left + pill.right) / 2 - window.innerWidth / 2) < 24,
          brandText: document.querySelector('.topbar-brand').textContent.trim(),
          brandHref: document.querySelector('.topbar-brand').getAttribute('href'),
          netInsidePill: document.querySelector('.topbar-pill').contains(document.querySelector('#netPill')),
          logoCount: document.querySelectorAll('.topbar img, .brand-logo').length,
          blur: pillStyle.backdropFilter || pillStyle.webkitBackdropFilter || '',
          pillBg: pillStyle.backgroundColor,
          barBg: barStyle.backgroundColor,
          barBlur: barStyle.backdropFilter || barStyle.webkitBackdropFilter || '',
          barBorder: parseFloat(barStyle.borderBottomWidth) || 0,
          pageHeads: document.querySelectorAll('.page-head').length,
          nameGap: avatar.left - nameText.right
        };
      });
      assert.equal(layout.brandText, 'dropFile', `${label}: brand name in the center capsule`);
      assert.equal(layout.brandHref, '/', `${label}: brand name links home`);
      assert.equal(layout.themeLeft, true, `${label}: theme toggle sits on the physical left`);
      assert.equal(layout.langRight, true, `${label}: language toggle sits on the physical right`);
      assert.equal(layout.brandAboveNet, true, `${label}: network status sits under the brand name`);
      assert.equal(layout.netInsidePill, true, `${label}: network pill lives inside the center capsule`);
      assert.equal(layout.pillCentered, true, `${label}: center capsule is horizontally centered`);
      assert.equal(layout.logoCount, 0, `${label}: the header has no logo image`);
      assert.match(layout.blur, /blur\(/, `${label}: header capsules use frosted-glass blur`);
      assert.notEqual(layout.pillBg, 'rgba(0, 0, 0, 0)', `${label}: capsule has a translucent glass fill`);
      // Only the capsules are glass: the header strip behind them blends into the page.
      assert.equal(layout.barBg, 'rgba(0, 0, 0, 0)', `${label}: header strip has no background of its own`);
      assert.equal(layout.barBlur, 'none', `${label}: header strip has no backdrop blur of its own`);
      assert.equal(layout.barBorder, 0, `${label}: header strip has no separator line`);
      assert.equal(layout.pageHeads, 0, `${label}: "Room is ready" / "Back to home" row is removed`);
      assert.ok(
        layout.nameGap >= 6 && layout.nameGap <= 20,
        `${label}: peer name sits next to the device icon in RTL (gap ${layout.nameGap}px)`
      );
    }

    step('Phones cannot zoom: viewport meta, touch-action and gesture handlers are locked');
    for (const [label, page] of [['host', host], ['guest', guest]]) {
      const zoom = await page.evaluate(() => {
        const meta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '';
        const gesture = new Event('gesturestart', { cancelable: true });
        document.dispatchEvent(gesture);
        const wheel = new WheelEvent('wheel', { cancelable: true, ctrlKey: true });
        document.dispatchEvent(wheel);
        return {
          meta,
          htmlTouch: getComputedStyle(document.documentElement).touchAction,
          bodyTouch: getComputedStyle(document.body).touchAction,
          gesturePrevented: gesture.defaultPrevented,
          wheelPrevented: wheel.defaultPrevented
        };
      });
      assert.match(zoom.meta, /user-scalable=no/, `${label}: viewport disables user scaling`);
      assert.match(zoom.meta, /maximum-scale=1/, `${label}: viewport caps scale at 1`);
      assert.equal(zoom.htmlTouch, 'pan-x pan-y', `${label}: html touch-action blocks pinch zoom`);
      assert.equal(zoom.bodyTouch, 'pan-x pan-y', `${label}: body touch-action blocks pinch zoom`);
      assert.equal(zoom.gesturePrevented, true, `${label}: iOS pinch gesture is prevented`);
      assert.equal(zoom.wheelPrevented, true, `${label}: ctrl+wheel zoom is prevented`);
    }

    // -----------------------------------------------------------------------
    // 5. Text: host → guest
    // -----------------------------------------------------------------------
    step('Host sends a Persian text message; guest sees it live and gets a toast');
    const messageText = 'سلام سارا! 👋\nاین اولین پیام از dropFile است.\nلینک تست: https://example.local/notes';
    await host.fill('#textInput', messageText);
    assert.match(await host.locator('.char-count').innerText(), /از/);
    await host.click('.btn-send-text');
    await guest.waitForSelector('.received-text-item', { timeout: 8000 });
    assert.equal(await guest.locator('.received-text').innerText(), messageText);
    await waitForToast(guest, /متن جدیدی از دستگاه دیگر رسید/);
    await waitForCount(host.locator('.received-text-item'), 1);
    assert.equal(await host.locator('.received-text').innerText(), messageText);
    assert.equal(await host.inputValue('#textInput'), '', 'composer is cleared after sending');
    // Attribution chips: the sender sees "mine", the other side sees the author name.
    assert.equal((await host.locator('.received-text-item .from-chip').innerText()).trim(), 'ارسال تو');
    assert.equal(await host.locator('.received-text-item .from-chip').evaluate((el) => el.classList.contains('is-mine')), true);
    assert.equal((await guest.locator('.received-text-item .from-chip').innerText()).trim(), 'از طرف لپ‌تاپ علی');
    assert.equal(await guest.locator('.received-text-item .from-chip').evaluate((el) => el.classList.contains('is-mine')), false);
    assert.match(await guest.locator('.received-stats').innerText(), /۱ مورد/);

    // Copy button on the guest side
    step('Guest copies the received text to clipboard');
    await guest.click('.received-text-item .copy-btn');
    await guest.waitForFunction(() => document.querySelector('.received-text-item .copy-btn')?.textContent.includes('کپی شد'));
    const clipboardText = await guest.evaluate(() => navigator.clipboard.readText());
    // Windows normalizes clipboard line endings to CRLF; compare logically.
    assert.equal(clipboardText.replace(/\r\n/g, '\n'), messageText);

    // -----------------------------------------------------------------------
    // 6. Text: guest → host (the other direction)
    // -----------------------------------------------------------------------
    step('Guest replies with text; host sees it live with the guest as author');
    const replyText = 'سلام علی! 👋 این جواب از گوشی است.\nخط دوم پاسخ';
    await guest.fill('#textInput', replyText);
    await guest.click('.btn-send-text');
    await waitForCount(host.locator('.received-text-item'), 2);
    await waitForCount(guest.locator('.received-text-item'), 2);
    await waitForToast(host, /متن جدیدی از دستگاه دیگر رسید/);
    const hostTexts = await host.locator('.received-text').allInnerTexts();
    assert.equal(hostTexts[0], replyText, 'newest item first on the host side');
    assert.equal(hostTexts[1], messageText);
    assert.equal((await host.locator('.received-text-item').first().locator('.from-chip').innerText()).trim(), 'از طرف آیفون');
    assert.equal(await guest.inputValue('#textInput'), '');
    const guestChips = (await guest.locator('.received-text-item .from-chip').allInnerTexts()).map((text) => text.trim());
    assert.deepEqual(guestChips, ['ارسال تو', 'از طرف لپ‌تاپ علی']);

    // -----------------------------------------------------------------------
    // 7. Files: host uploads several files
    // -----------------------------------------------------------------------
    step('Host uploads several files (image, Persian text file, HTML); both sides see them');
    const pngBuffer = fs.readFileSync(path.join(ROOT, 'public', 'icons', 'icon-192.png'));
    const noteContent = 'صورت‌جلسه تیم محصول\n----------------\n۱. تست انتقال فایل\n۲. بررسی پیش‌نمایش متن\n۳. پایان';
    const htmlContent = '<!doctype html><h1>hello</h1><script>window.__dropfileXss = true;</script>';
    await host.setInputFiles('#fileInput', [
      { name: 'تصویر تست.png', mimeType: 'image/png', buffer: pngBuffer },
      { name: 'یادداشت-جلسه.txt', mimeType: 'text/plain', buffer: Buffer.from(noteContent, 'utf8') },
      { name: 'page.html', mimeType: 'text/html', buffer: Buffer.from(htmlContent, 'utf8') }
    ]);
    await waitForToast(host, /۳ فایل با موفقیت ارسال شد/);
    await waitForCount(host.locator('.received-item'), 5);
    await waitForCount(guest.locator('.received-item'), 5);
    assert.equal(await host.locator('.upload-queue').isVisible(), false, 'upload queue hides when finished');
    await waitForToast(guest, /از دستگاه دیگر رسید/);

    // Newest first on both sides.
    const guestFileNames = await guest.locator('.received-file-name').allInnerTexts();
    assert.deepEqual(guestFileNames.slice(0, 3), ['page.html', 'یادداشت-جلسه.txt', 'تصویر تست.png']);
    const hostFileNames = await host.locator('.received-file-name').allInnerTexts();
    assert.deepEqual(hostFileNames.slice(0, 3), ['page.html', 'یادداشت-جلسه.txt', 'تصویر تست.png']);
    // Attribution: host sees its own files as "mine", guest sees the host's name.
    assert.equal((await host.locator('.received-file-item').first().locator('.from-chip').innerText()).trim(), 'ارسال تو');
    assert.equal((await guest.locator('.received-file-item').first().locator('.from-chip').innerText()).trim(), 'از طرف لپ‌تاپ علی');

    // HTML/SVG must never get an inline preview button; text/image/png must.
    const htmlCard = fileCard(guest, 'page.html');
    assert.equal(await htmlCard.locator('button', { hasText: 'پیش‌نمایش' }).count(), 0, 'HTML files have no inline preview');
    const txtCard = fileCard(guest, 'یادداشت-جلسه.txt');
    assert.equal(await txtCard.locator('button', { hasText: 'پیش‌نمایش' }).count(), 1);
    const imgCard = fileCard(guest, 'تصویر تست.png');
    assert.equal(await imgCard.locator('button', { hasText: 'پیش‌نمایش' }).count(), 1);
    assert.equal(await imgCard.locator('.file-tile img').count(), 1, 'image thumbnail is shown');
    await assertNoOverflow(host, 'host room desktop with items');
    await assertNoOverflow(guest, 'guest room mobile with items');
    await screenshot(host, '09-host-room-items-desktop-light', { clean: true });
    await screenshot(guest, '10-guest-room-items-mobile-light', { clean: true });

    // -----------------------------------------------------------------------
    // 8. Files: guest uploads files (the other direction)
    // -----------------------------------------------------------------------
    step('Guest uploads files; host receives them live and sees the guest as author');
    const guestNoteContent = 'یادداشت مهمان\nاین فایل از گوشی فرستاده شد.';
    const guestMdName = 'checklist.md';
    await guest.setInputFiles('#fileInput', [
      { name: 'از-گوشی.txt', mimeType: 'text/plain', buffer: Buffer.from(guestNoteContent, 'utf8') },
      { name: guestMdName, mimeType: 'text/markdown', buffer: Buffer.from('# عنوان\n- مورد اول\n- مورد دوم\n', 'utf8') }
    ]);
    await waitForToast(guest, /۲ فایل با موفقیت ارسال شد/);
    await waitForCount(host.locator('.received-item'), 7);
    await waitForCount(guest.locator('.received-item'), 7);
    await waitForToast(host, /از دستگاه دیگر رسید/);
    assert.equal(await guest.locator('.upload-queue').isVisible(), false, 'upload queue hides when finished');

    const hostFilesAfterGuest = await host.locator('.received-file-name').allInnerTexts();
    assert.deepEqual(hostFilesAfterGuest.slice(0, 2), [guestMdName, 'از-گوشی.txt'], 'guest files arrive newest-first on the host');
    assert.equal((await host.locator('.received-file-item').first().locator('.from-chip').innerText()).trim(), 'از طرف آیفون');
    assert.equal((await guest.locator('.received-file-item').first().locator('.from-chip').innerText()).trim(), 'ارسال تو');
    assert.equal(await guest.locator('.received-item').count(), 7);
    assert.equal(await guest.locator('.received-text-item').count(), 2);
    assert.equal(await guest.locator('.received-file-item').count(), 5);
    await assertNoOverflow(host, 'host room desktop with both directions');
    await assertNoOverflow(guest, 'guest room mobile with both directions');

    // -----------------------------------------------------------------------
    // 9. Previews (host's files on the guest, and the guest's file on the host)
    // -----------------------------------------------------------------------
    step('Guest opens the text preview of the host file');
    await txtCard.locator('button', { hasText: 'پیش‌نمایش' }).click();
    await guest.waitForSelector('.modal-preview .preview-text');
    await guest.waitForFunction((expected) => document.querySelector('.modal-preview .preview-text')?.textContent === expected, noteContent);
    await screenshot(guest, '11-preview-text-mobile-light');
    await guest.click('.preview-head .icon-btn');
    await guest.waitForSelector('.modal-backdrop', { state: 'detached' });

    step('Guest opens the image preview modal');
    await imgCard.locator('button', { hasText: 'پیش‌نمایش' }).click();
    await guest.waitForSelector('.modal-preview .preview-image');
    await guest.waitForFunction(() => {
      const img = document.querySelector('.preview-image');
      return img && img.complete && img.naturalWidth > 0;
    });
    await screenshot(guest, '12-preview-image-mobile-light');
    // Escape closes the modal.
    await guest.keyboard.press('Escape');
    await guest.waitForSelector('.modal-backdrop', { state: 'detached' });

    step('Host previews the text file uploaded by the guest');
    const hostGuestTxtCard = fileCard(host, 'از-گوشی.txt');
    assert.equal(await hostGuestTxtCard.locator('.preview-btn').count(), 1);
    await hostGuestTxtCard.locator('.preview-btn').click();
    await host.waitForSelector('.modal-preview .preview-text');
    await host.waitForFunction((expected) => document.querySelector('.modal-preview .preview-text')?.textContent === expected, guestNoteContent);
    await host.click('.preview-head .icon-btn');
    await host.waitForSelector('.modal-backdrop', { state: 'detached' });

    // -----------------------------------------------------------------------
    // 10. Downloads in both directions
    // -----------------------------------------------------------------------
    step('Guest downloads the host files end-to-end');
    const downloadPromise = guest.waitForEvent('download');
    await txtCard.locator('.download-btn').click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), 'یادداشت-جلسه.txt');
    const savedPath = path.join(downloadsDir, 'downloaded-note.txt');
    await download.saveAs(savedPath);
    assert.equal(fs.readFileSync(savedPath, 'utf8'), noteContent);
    await txtCard.locator('.downloaded-chip').waitFor({ state: 'visible' });
    assert.equal((await txtCard.locator('.downloaded-chip').innerText()).trim(), 'دانلود شد');

    const imageDownloadPromise = guest.waitForEvent('download');
    await imgCard.locator('.download-btn').click();
    const imageDownload = await imageDownloadPromise;
    assert.equal(imageDownload.suggestedFilename(), 'تصویر تست.png');
    const savedImagePath = path.join(downloadsDir, 'downloaded-image.png');
    await imageDownload.saveAs(savedImagePath);
    assert.deepEqual(fs.readFileSync(savedImagePath), pngBuffer);

    step('Host downloads the guest file end-to-end');
    const guestFilePromise = host.waitForEvent('download');
    await hostGuestTxtCard.locator('.download-btn').click();
    const guestFileDownload = await guestFilePromise;
    assert.equal(guestFileDownload.suggestedFilename(), 'از-گوشی.txt');
    const savedGuestPath = path.join(downloadsDir, 'downloaded-guest-note.txt');
    await guestFileDownload.saveAs(savedGuestPath);
    assert.equal(fs.readFileSync(savedGuestPath, 'utf8'), guestNoteContent);
    await hostGuestTxtCard.locator('.downloaded-chip').waitFor({ state: 'visible' });
    assert.equal((await hostGuestTxtCard.locator('.downloaded-chip').innerText()).trim(), 'دانلود شد');

    // -----------------------------------------------------------------------
    // 11. Filters (guest side)
    // -----------------------------------------------------------------------
    step('Guest filters room items (texts / files / all)');
    await guest.click('.filter-tab[data-filter="text"]');
    assert.equal(await guest.locator('.received-item').count(), 2);
    assert.equal(await guest.locator('.received-text-item').count(), 2);
    assert.equal(await guest.locator('.received-file-item').count(), 0);
    await guest.click('.filter-tab[data-filter="file"]');
    assert.equal(await guest.locator('.received-item').count(), 5);
    assert.equal(await guest.locator('.received-file-item').count(), 5);
    await guest.click('.filter-tab[data-filter="all"]');
    assert.equal(await guest.locator('.received-item').count(), 7);
    assert.equal((await guest.locator('.filter-tab[data-filter="file"] .tab-count').innerText()).trim(), '۵');
    assert.equal((await guest.locator('.filter-tab[data-filter="text"] .tab-count').innerText()).trim(), '۲');

    // -----------------------------------------------------------------------
    // 12. Reload & resume (both sides)
    // -----------------------------------------------------------------------
    step('Guest reloads the page and resumes the shared room via localStorage token');
    await guest.reload({ waitUntil: 'networkidle' });
    await guest.waitForSelector('.shared-room');
    await waitForCount(guest.locator('.received-item'), 7);
    await guest.waitForSelector('.presence-pill[data-state="online"]');
    assert.equal(await guest.locator('.pair-card').count(), 0, 'paired guest is not asked for the code again');
    const guestStoredToken = await guest.evaluate((code) => localStorage.getItem(`dropfile:guest:${code}:token`), roomCode.replace('-', ''));
    assert.ok(guestStoredToken && guestStoredToken.length >= 24, 'guest token is stored under dropfile:guest:<code>:token');
    assert.equal((await guest.locator('.received-text-item').first().locator('.from-chip').innerText()).trim(), 'ارسال تو');

    step('Host reloads the page and resumes the shared room via sessionStorage');
    await host.reload({ waitUntil: 'networkidle' });
    await host.waitForSelector('.shared-room');
    await waitForCount(host.locator('.received-item'), 7);
    await host.waitForSelector('.presence-pill[data-state="online"]');
    assert.equal(await host.locator('.waiting-page').count(), 0);
    const hostSession = await host.evaluate(() => {
      try {
        return JSON.parse(sessionStorage.getItem('dropfile:host-session') || 'null');
      } catch {
        return null;
      }
    });
    assert.equal(hostSession && hostSession.roomCode, roomCode.replace('-', ''), 'host session is stored under dropfile:host-session');
    const hostChipsAfterReload = (await host.locator('.received-text-item .from-chip').allInnerTexts()).map((text) => text.trim());
    assert.deepEqual(hostChipsAfterReload, ['از طرف آیفون', 'ارسال تو']);

    // Fresh visitor on the same room sees "already paired".
    step('A different device opening the same room sees the already-paired notice');
    const strangerContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_UA,
      locale: 'fa-IR'
    });
    await seedPrefs(strangerContext, { lang: 'fa' });
    const stranger = await strangerContext.newPage();
    const strangerErrors = watchPage(stranger, 'stranger');
    await stranger.goto(`${baseUrl}/r/${roomCode.replace('-', '')}`, { waitUntil: 'networkidle' });
    await stranger.waitForSelector('.message-card');
    assert.match(await stranger.locator('.message-title').innerText(), /دو دستگاه/);
    assert.equal(await stranger.locator('.otp-input').count(), 0);
    await strangerContext.close();
    errors.push(...strangerErrors);

    // Also verify the deep link renders on a direct load (SPA fallback).
    step('Unknown route shows the Persian not-found view');
    const notFoundContext = await browser.newContext({ viewport: { width: 1024, height: 720 }, locale: 'fa-IR' });
    await seedPrefs(notFoundContext, { lang: 'fa' });
    const notFoundPage = await notFoundContext.newPage();
    const notFoundErrors = watchPage(notFoundPage, 'notfound');
    await notFoundPage.goto(`${baseUrl}/no/such/page`, { waitUntil: 'networkidle' });
    await notFoundPage.waitForSelector('.message-title');
    assert.match(await notFoundPage.locator('.message-title').innerText(), /پیدا نشد/);
    await notFoundPage.click('.message-actions a.btn-primary');
    await notFoundPage.waitForSelector('.hero-title');
    await notFoundContext.close();
    errors.push(...notFoundErrors);

    // -----------------------------------------------------------------------
    // 13. Guest ends the shared room (either participant can close it)
    // -----------------------------------------------------------------------
    step('Guest ends the room via the confirm dialog; both sides see the room closed');
    await guest.click('.end-room-btn');
    await guest.waitForSelector('.modal-sm');
    assert.match(await guest.locator('.modal-sm .modal-title').innerText(), /بسته شود/);
    await screenshot(guest, '13-guest-confirm-mobile-light', { fullPage: false });
    await guest.click('.modal-sm .btn-danger');
    await guest.waitForSelector('.message-card');
    assert.match(await guest.locator('.message-title').innerText(), /بسته شد/);
    assert.match(await guest.locator('.message-text').innerText(), /اتاق را بستی/);
    await host.waitForSelector('.message-card', { timeout: 8000 });
    assert.match(await host.locator('.message-title').innerText(), /بسته شد/);
    assert.match(await host.locator('.message-text').innerText(), /دستگاه دیگر/, 'host is told the other device closed the room');
    assert.equal(await host.locator('.received-item').count(), 0);
    assert.equal(await guest.locator('.received-item').count(), 0);
    // In a normal browser the host's "Back to home" still points at the web home page.
    assert.equal(await host.locator('.message-actions a.btn-ghost').getAttribute('href'), '/');
    const hostSessionAfterClose = await host.evaluate(() => sessionStorage.getItem('dropfile:host-session'));
    assert.equal(hostSessionAfterClose, null, 'host session is cleared after the room is closed');
    await assertNoOverflow(host, 'host ended desktop');
    await assertNoOverflow(guest, 'guest ended mobile');
    await screenshot(host, '14-host-ended-desktop-light');
    await screenshot(guest, '14b-guest-ended-mobile-light');
    // Shared files are gone from the server.
    for (let i = 0; i < 40 && fs.existsSync(path.join(uploadsDir, roomCode.replace('-', ''))); i += 1) await sleep(100);
    assert.equal(fs.existsSync(path.join(uploadsDir, roomCode.replace('-', ''))), false, 'room files are removed on close');
    // Guest reloading after close goes back to the missing-room state (guest token is gone too).
    const guestTokenAfterClose = await guest.evaluate((code) => localStorage.getItem(`dropfile:guest:${code}:token`), roomCode.replace('-', ''));
    assert.equal(guestTokenAfterClose, null, 'guest token is removed from localStorage when the room closes');
    await guest.reload({ waitUntil: 'networkidle' });
    await guest.waitForSelector('.message-card');
    assert.match(await guest.locator('.message-title').innerText(), /پیدا نشد/);
    // The closed link on a fresh device is also "not found".
    await guest.goto(`${baseUrl}/r/${roomCode.replace('-', '')}`, { waitUntil: 'networkidle' });
    await guest.waitForSelector('.message-card');
    assert.match(await guest.locator('.message-title').innerText(), /پیدا نشد/);

    // -----------------------------------------------------------------------
    // 14. Dark theme & landing screenshots on fresh contexts
    // -----------------------------------------------------------------------
    step('Visual pass: dark theme home');
    const darkDesktop = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      locale: 'fa-IR',
      colorScheme: 'dark'
    });
    await seedPrefs(darkDesktop, { lang: 'fa', theme: 'dark' });
    const darkPage = await darkDesktop.newPage();
    errors.push(...watchPage(darkPage, 'dark-desktop'));
    await darkPage.goto(baseUrl, { waitUntil: 'networkidle' });
    await darkPage.waitForSelector('.hero-title');
    assert.equal(await darkPage.getAttribute('html', 'data-theme'), 'dark');
    await screenshot(darkPage, '15-home-desktop-dark');
    await assertNoOverflow(darkPage, 'home dark desktop');
    await darkDesktop.close();

    // Simulate a plain-HTTP LAN origin (not a secure context): live camera
    // scanning must be hidden, and the photo / native-camera path promoted.
    step('Visual pass: /receive on a simulated insecure LAN origin');
    const insecureCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_UA,
      locale: 'fa-IR'
    });
    await insecureCtx.addInitScript(() => {
      try {
        Object.defineProperty(window, 'isSecureContext', { get: () => false, configurable: true });
      } catch {
        // Ignore: the assertion below will flag it.
      }
    });
    await seedPrefs(insecureCtx, { lang: 'fa', theme: 'light' });
    const insecurePage = await insecureCtx.newPage();
    errors.push(...watchPage(insecurePage, 'insecure-lan'));
    await insecurePage.goto(`${baseUrl}/receive`, { waitUntil: 'networkidle' });
    await insecurePage.waitForSelector('.scan-card');
    assert.equal(await insecurePage.evaluate(() => window.isSecureContext), false, 'init script must override isSecureContext');
    assert.equal(await insecurePage.locator('.scan-live-btn').count(), 0, 'live scanner hidden without a secure context');
    assert.equal(await insecurePage.locator('.scan-card .inline-note.info').isVisible(), true, 'HTTP explanation is shown');
    assert.equal(await insecurePage.locator('.capture-btn.btn-primary').count(), 1, 'photo capture becomes the primary action');
    assert.match(await insecurePage.locator('.capture-btn').innerText(), /با دوربین/);
    await assertNoOverflow(insecurePage, 'receive insecure LAN');
    await screenshot(insecurePage, '24-receive-insecure-lan-mobile-light');
    await insecureCtx.close();

    const mobileLight = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_UA,
      locale: 'fa-IR'
    });
    await seedPrefs(mobileLight, { lang: 'fa', theme: 'light' });
    const mobilePage = await mobileLight.newPage();
    errors.push(...watchPage(mobilePage, 'mobile-light'));
    await mobilePage.goto(baseUrl, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('.hero-title');
    await assertNoOverflow(mobilePage, 'home mobile light');
    await screenshot(mobilePage, '16-home-mobile-light');
    await mobileLight.close();

    const mobileDark = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_UA,
      locale: 'fa-IR',
      colorScheme: 'dark'
    });
    await seedPrefs(mobileDark, { lang: 'fa', theme: 'dark' });
    const mobileDarkPage = await mobileDark.newPage();
    errors.push(...watchPage(mobileDarkPage, 'mobile-dark'));
    await mobileDarkPage.goto(baseUrl, { waitUntil: 'networkidle' });
    await mobileDarkPage.waitForSelector('.hero-title');
    assert.equal(await mobileDarkPage.getAttribute('html', 'data-theme'), 'dark');
    await assertNoOverflow(mobileDarkPage, 'home mobile dark');
    await screenshot(mobileDarkPage, '17-home-mobile-dark');
    await mobileDarkPage.goto(`${baseUrl}/receive`, { waitUntil: 'networkidle' });
    await mobileDarkPage.waitForSelector('.scan-card');
    await assertNoOverflow(mobileDarkPage, 'receive mobile dark');
    await screenshot(mobileDarkPage, '18-receive-mobile-dark');
    await mobileDark.close();

    // A dark paired room for visual QA (with a custom guest name).
    step('Visual pass: dark waiting room + dark shared rooms in both directions');
    const darkHostCtx = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      locale: 'fa-IR',
      colorScheme: 'dark'
    });
    await seedPrefs(darkHostCtx, { lang: 'fa', theme: 'dark' });
    const darkHost = await darkHostCtx.newPage();
    const darkGuestCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_UA,
      locale: 'fa-IR',
      colorScheme: 'dark'
    });
    await seedPrefs(darkGuestCtx, { lang: 'fa', theme: 'dark' });
    const darkGuest = await darkGuestCtx.newPage();
    errors.push(...watchPage(darkHost, 'dark-host'), ...watchPage(darkGuest, 'dark-guest'));
    await darkHost.goto(`${baseUrl}/send`, { waitUntil: 'networkidle' });
    await darkHost.waitForSelector('.setup-card');
    await darkHost.fill('#hostName', 'مک‌بوک سارا');
    await darkHost.click('.setup-form button[type=submit]');
    await darkHost.waitForSelector('.waiting-page');
    await darkHost.waitForSelector('.qr-image');
    await darkHost.waitForFunction(() => document.querySelectorAll('.pair-digit').length === 6);
    const darkRoomCode = (await darkHost.locator('.qr-room-code-value').innerText()).trim();
    const darkPairing = (await darkHost.locator('.pair-digit').allInnerTexts()).join('').trim();
    await screenshot(darkHost, '19-host-waiting-desktop-dark');

    await darkGuest.goto(`${baseUrl}/r/${darkRoomCode.replace('-', '')}`, { waitUntil: 'networkidle' });
    await darkGuest.waitForSelector('.pair-card');
    await darkGuest.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('otp-input'));
    await screenshot(darkGuest, '20-pair-mobile-dark');
    await darkGuest.fill('#guestName', 'گوشی سارا');
    await darkGuest.locator('.otp-input').first().click();
    await darkGuest.keyboard.type(darkPairing, { delay: 30 });
    await darkHost.waitForSelector('.shared-room', { timeout: 8000 });
    await darkGuest.waitForSelector('.shared-room', { timeout: 8000 });
    await darkHost.waitForSelector('.presence-pill[data-state="online"]');
    await darkGuest.waitForSelector('.presence-pill[data-state="online"]');
    assert.equal((await darkHost.locator('.conn-name').innerText()).trim(), 'گوشی سارا', 'custom guest name is shown on the host');
    assert.equal((await darkGuest.locator('.conn-name').innerText()).trim(), 'مک‌بوک سارا', 'custom host name is shown on the guest');

    await darkHost.fill('#textInput', 'یک پیام آزمایشی در حالت تاریک برای بررسی ظاهر برنامه');
    await darkHost.click('.btn-send-text');
    await darkGuest.waitForSelector('.received-text-item', { timeout: 8000 });
    await darkHost.setInputFiles('#fileInput', [
      { name: 'گزارش-نهایی.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% test\n') },
      { name: 'آهنگ-کوتاه.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('ID3fake-mp3') }
    ]);
    await waitForCount(darkHost.locator('.received-item'), 3);
    await waitForCount(darkGuest.locator('.received-item'), 3);
    await screenshot(darkHost, '21-host-room-desktop-dark', { clean: true });
    await screenshot(darkGuest, '22-guest-room-mobile-dark', { clean: true });

    // Host opens the confirm dialog, then cancels: the room stays open for both.
    await darkHost.click('.end-room-btn');
    await darkHost.waitForSelector('.modal-sm');
    await screenshot(darkHost, '23-confirm-desktop-dark', { fullPage: false });
    await darkHost.click('.modal-sm .btn-ghost');
    await darkHost.waitForSelector('.modal-backdrop', { state: 'detached' });
    assert.equal(await darkHost.locator('.shared-room').isVisible(), true, 'cancelling keeps the room open');
    assert.equal(await darkGuest.locator('.shared-room').isVisible(), true, 'cancelling keeps the room open for the guest too');
    await darkHostCtx.close();
    await darkGuestCtx.close();

    // -----------------------------------------------------------------------
    // 14b. Bilingual (English / LTR) flow + live language switch
    // -----------------------------------------------------------------------
    step('English UI: home renders LTR with English copy and English title');
    const enHostCtx = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
    const enGuestCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_UA,
      locale: 'en-US'
    });
    const enHost = await enHostCtx.newPage();
    const enGuest = await enGuestCtx.newPage();
    errors.push(...watchPage(enHost, 'en-host'), ...watchPage(enGuest, 'en-guest'));
    await enHost.goto(baseUrl, { waitUntil: 'networkidle' });
    await enHost.waitForSelector('.hero-title');
    assert.equal(await enHost.getAttribute('html', 'lang'), 'en');
    assert.equal(await enHost.getAttribute('html', 'dir'), 'ltr');
    assert.equal(await enHost.title(), 'dropFile | Fast local file & text transfer');
    assert.match(await enHost.locator('.hero-title').innerText(), /Share files and text/i);
    assert.equal(await enHost.locator('.role-card.role-send h2').innerText(), 'Create a shared room');
    assert.equal(await enHost.locator('#langToggleText').innerText(), 'فا');
    await assertNoOverflow(enHost, 'home desktop English');
    await screenshot(enHost, '25-home-desktop-en');

    step('Language toggle switches direction/copy and persists across reloads');
    await enHost.click('#langToggle');
    await enHost.waitForFunction(() => document.documentElement.lang === 'fa' && document.documentElement.dir === 'rtl');
    assert.match(await enHost.locator('.hero-title').innerText(), /بی‌سیم/);
    assert.equal(await enHost.title(), 'dropFile | انتقال سریع فایل و متن در شبکه محلی');
    await enHost.reload({ waitUntil: 'networkidle' });
    await enHost.waitForSelector('.hero-title');
    assert.equal(await enHost.getAttribute('html', 'lang'), 'fa', 'Persian choice persists in localStorage');
    await enHost.click('#langToggle');
    await enHost.waitForFunction(() => document.documentElement.lang === 'en' && document.documentElement.dir === 'ltr');
    assert.match(await enHost.locator('.hero-title').innerText(), /Share files and text/i);

    step('English flow: create room, join, exchange text + files and switch language mid-room');
    await enHost.click('.role-send');
    await enHost.waitForSelector('.setup-card');
    assert.equal(new URL(enHost.url()).pathname, '/send');
    assert.equal(await enHost.title(), 'Create room | dropFile');
    await enHost.fill('#hostName', 'Ali’s laptop');
    await enHost.click('.setup-form button[type=submit]');
    await enHost.waitForSelector('.waiting-page');
    await enHost.waitForFunction(() => document.querySelectorAll('.pair-digit').length === 6);
    assert.equal((await enHost.locator('.qr-status-pill').innerText()).trim(), 'Waiting for the other device to join');
    const enRoomCode = (await enHost.locator('.qr-room-code-value').innerText()).trim();
    const enPairing = (await enHost.locator('.pair-digit').allInnerTexts()).join('').trim();
    await assertNoOverflow(enHost, 'english host waiting');
    await screenshot(enHost, '26-host-waiting-desktop-en');

    await enGuest.goto(`${baseUrl}/receive`, { waitUntil: 'networkidle' });
    await enGuest.waitForSelector('.scan-card');
    assert.equal(await enGuest.title(), 'Join room | dropFile');
    assert.equal(await enGuest.locator('.scan-card h2').innerText(), 'Scan the room QR');
    assert.equal(await enGuest.locator('.room-code-card h2').innerText(), 'Or enter the room code');
    await enGuest.fill('#roomCodeInput', enRoomCode);
    await enGuest.click('.room-code-form button[type=submit]');
    await enGuest.waitForSelector('.pair-card');
    assert.equal(await enGuest.locator('#guestName').inputValue(), 'iPhone');
    assert.match(await enGuest.locator('.pair-body h2').innerText(), /Enter the 6-digit security code/);
    await assertNoOverflow(enGuest, 'english pair mobile');
    await screenshot(enGuest, '27-pair-mobile-en');
    await enGuest.locator('.otp-input').first().click();
    await enGuest.keyboard.type(enPairing, { delay: 25 });
    await enHost.waitForSelector('.shared-room', { timeout: 8000 });
    await enGuest.waitForSelector('.shared-room', { timeout: 8000 });
    await enHost.waitForSelector('.presence-pill[data-state="online"]');
    await enGuest.waitForSelector('.presence-pill[data-state="online"]');
    assert.equal((await enHost.locator('.conn-name').innerText()).trim(), 'iPhone');
    assert.equal((await enGuest.locator('.conn-name').innerText()).trim(), 'Ali’s laptop');
    assert.equal(await enHost.title(), 'Shared room | dropFile');
    assert.equal(await enHost.locator('.room-items-card h2').innerText(), 'Room items');
    assert.equal(await enHost.locator('.compose-file-card h2').innerText(), 'Send files');
    assert.equal(await enHost.locator('.compose-text-card h2').innerText(), 'Send text');
    assert.equal((await enHost.locator('.filter-tab[data-filter="all"] span').innerText()).trim(), 'All');
    assert.equal((await enHost.locator('.filter-tab[data-filter="all"] .tab-count').innerText()).trim(), '0');
    assert.equal(await enGuest.locator('.empty-state h3').innerText(), 'No items in the room yet');
    assert.equal((await enGuest.locator('.presence-label').innerText()).trim(), 'Online');

    await enGuest.fill('#textInput', 'Hello from the phone 👋');
    await enGuest.click('.btn-send-text');
    await enHost.waitForSelector('.received-text-item', { timeout: 8000 });
    assert.equal(await enHost.locator('.received-text').innerText(), 'Hello from the phone 👋');
    assert.equal((await enHost.locator('.received-text-item .from-chip').innerText()).trim(), 'From iPhone');
    assert.equal((await enGuest.locator('.received-text-item .from-chip').innerText()).trim(), 'Sent by you');
    await waitForToast(enHost, /A new text arrived from the other device/);
    assert.match(await enHost.locator('.received-stats').innerText(), /1 item in this room/);

    await enHost.setInputFiles('#fileInput', [
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello english', 'utf8') }
    ]);
    await waitForToast(enHost, /“notes\.txt” sent\./);
    await waitForCount(enGuest.locator('.received-item'), 2);
    assert.equal(await enGuest.locator('.received-file-name').first().innerText(), 'notes.txt');
    assert.equal((await enGuest.locator('.received-file-item .from-chip').innerText()).trim(), 'From Ali’s laptop');
    assert.equal(
      await enGuest.locator('.received-file-item .downloaded-chip').first().isVisible(),
      false,
      'downloaded chip is hidden before downloading'
    );
    await assertNoOverflow(enHost, 'english host room');
    await assertNoOverflow(enGuest, 'english guest room');
    await screenshot(enHost, '28-host-room-desktop-en', { clean: true });
    await screenshot(enGuest, '29-guest-room-mobile-en', { clean: true });

    // Live language switch inside an active room: the session and items survive.
    step('Switching language inside the shared room keeps the session and items');
    await enHost.click('#langToggle');
    await enHost.waitForFunction(() => document.documentElement.lang === 'fa' && document.documentElement.dir === 'rtl');
    await enHost.waitForSelector('.shared-room');
    await waitForCount(enHost.locator('.received-item'), 2);
    await enHost.waitForSelector('.presence-pill[data-state="online"]');
    assert.equal(await enHost.locator('.room-items-card h2').innerText(), 'موارد اتاق');
    assert.equal((await enHost.locator('.compose-file-card h2').innerText()).trim(), 'ارسال فایل');
    assert.equal(await enHost.locator('.compose-text-card h2').innerText(), 'ارسال متن');
    assert.equal((await enHost.locator('.received-file-item .from-chip').innerText()).trim(), 'ارسال تو');
    assert.equal(await enHost.title(), 'اتاق مشترک | dropFile');
    await assertNoOverflow(enHost, 'persian host room after live switch');

    // End the English room from the guest side.
    await enGuest.click('.end-room-btn');
    await enGuest.waitForSelector('.modal-sm');
    assert.match(await enGuest.locator('.modal-sm .modal-title').innerText(), /Close the shared room/);
    await enGuest.click('.modal-sm .btn-danger');
    await enGuest.waitForSelector('.message-card');
    assert.match(await enGuest.locator('.message-title').innerText(), /Room closed/);
    await enHost.waitForSelector('.message-card', { timeout: 8000 });
    assert.match(await enHost.locator('.message-text').innerText(), /دستگاه دیگر/);
    await enHostCtx.close();
    await enGuestCtx.close();

    // -----------------------------------------------------------------------
    // 14b. Mobile waiting layout + hardware back bridge (Android host WebView)
    // -----------------------------------------------------------------------
    step('Mobile waiting page: full URL on one line, copy button below it, big room code under the QR');
    const ANDROID_HOST_UA =
      'Mozilla/5.0 (Linux; Android 12; POCO X3 NFC) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 DropFileHostApp/Android';
    const androidCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: ANDROID_HOST_UA,
      locale: 'fa-IR'
    });
    await seedPrefs(androidCtx, { lang: 'en', theme: 'dark' });
    await androidCtx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseUrl }).catch(() => {});
    const androidHost = await androidCtx.newPage();
    const androidErrors = watchPage(androidHost, 'android-host');
    await androidHost.goto(`${baseUrl}/send`, { waitUntil: 'networkidle' });
    await androidHost.waitForSelector('.setup-card');
    // Inside the host app, the header brand also targets the app's first screen.
    assert.equal(await androidHost.locator('.topbar-brand').getAttribute('href'), '/send');
    // On the main setup screen back means "close the app".
    assert.equal(await androidHost.evaluate(() => window.__dropfileBack()), 'exit');
    await androidHost.fill('#hostName', 'Android phone');
    await androidHost.click('.setup-form button[type=submit]');
    await androidHost.waitForSelector('.waiting-page');
    await androidHost.waitForFunction(() => document.querySelectorAll('.pair-digit').length === 6);
    await assertNoOverflow(androidHost, 'mobile host waiting');

    const androidWaitingLayout = await androidHost.evaluate(() => {
      const qr = document.querySelector('.qr-image').getBoundingClientRect();
      const codeEl = document.querySelector('.qr-room-code-value');
      const code = codeEl.getBoundingClientRect();
      const linkEl = document.querySelector('.link-text');
      const link = linkEl.getBoundingClientRect();
      const linkStyle = getComputedStyle(linkEl);
      const lineHeight = parseFloat(linkStyle.lineHeight) || parseFloat(linkStyle.fontSize) * 1.2;
      const copy = document.querySelector('.copy-link-btn').getBoundingClientRect();
      return {
        codeBelowQr: code.top >= qr.bottom - 1,
        codeInQrCard: Boolean(codeEl.closest('.qr-card')),
        codeFont: parseFloat(getComputedStyle(codeEl).fontSize),
        linkFont: parseFloat(linkStyle.fontSize),
        linkText: linkEl.textContent.trim(),
        linkLines: Math.round(link.height / lineHeight),
        linkWhiteSpace: linkStyle.whiteSpace,
        linkClipped: linkEl.scrollWidth > linkEl.clientWidth + 1,
        copyBelowLink: copy.top >= link.bottom - 1,
        overlap:
          Math.min(link.right, copy.right) - Math.max(link.left, copy.left) > 1 &&
          Math.min(link.bottom, copy.bottom) - Math.max(link.top, copy.top) > 1,
        altSections: document.querySelectorAll('.alt-details, .alt-links').length,
        codeExtras: document.querySelectorAll('.code-note, .how-list, .code-card .step-head p').length,
        footnote: (document.querySelector('.qr-footnote')?.textContent || '').trim()
      };
    });
    assert.equal(androidWaitingLayout.codeBelowQr, true, 'room code must sit directly below the QR code on mobile');
    assert.equal(androidWaitingLayout.codeInQrCard, true, 'room code must be inside the QR card on mobile');
    assert.ok(androidWaitingLayout.codeFont >= 26, `room code font too small on mobile: ${androidWaitingLayout.codeFont}`);
    assert.equal(androidWaitingLayout.linkLines, 1, 'the room URL must fit on a single line on mobile');
    assert.equal(androidWaitingLayout.linkWhiteSpace, 'nowrap');
    assert.ok(
      androidWaitingLayout.linkFont >= 11,
      `room URL font too small on mobile: ${androidWaitingLayout.linkFont} (text ${androidWaitingLayout.linkText})`
    );
    assert.equal(androidWaitingLayout.linkClipped, false, 'the room URL must be complete (not truncated) on mobile');
    assert.equal(androidWaitingLayout.copyBelowLink, true, 'the copy button must sit below the URL on mobile');
    assert.equal(androidWaitingLayout.overlap, false, 'the copy button must not overlap the URL on mobile');
    assert.equal(androidWaitingLayout.altSections, 0, '"Other network links" section must be removed on mobile');
    assert.equal(androidWaitingLayout.codeExtras, 0, 'security code card must stay concise on mobile');
    assert.match(androidWaitingLayout.footnote, /security code/i);
    await screenshot(androidHost, '30-host-waiting-mobile-en-dark');

    step('Android back bridge: confirm closes the waiting room and returns to the main setup screen');
    const roomCodeMobile = (await androidHost.locator('.qr-room-code-value').innerText()).trim().replace('-', '');
    // First back press opens the confirmation dialog; a second back press just cancels it.
    assert.equal(await androidHost.evaluate(() => window.__dropfileBack()), 'handled');
    await androidHost.waitForSelector('.modal-sm');
    assert.match(await androidHost.locator('.modal-sm .modal-title').innerText(), /Close the room\?/);
    assert.equal(await androidHost.evaluate(() => window.__dropfileBack()), 'handled');
    await androidHost.waitForSelector('.modal-backdrop', { state: 'detached' });
    assert.equal(await androidHost.locator('.waiting-page').count(), 1, 'cancelling keeps the waiting room open');
    // Confirm: the room is deleted on the server and the main setup screen returns (no "ended" card).
    assert.equal(await androidHost.evaluate(() => window.__dropfileBack()), 'handled');
    await androidHost.waitForSelector('.modal-sm');
    await androidHost.locator('.modal-sm .btn-danger').click();
    await androidHost.waitForSelector('.setup-card');
    await androidHost.waitForFunction(() => document.querySelectorAll('.waiting-page').length === 0);
    assert.equal(await androidHost.locator('.message-card').count(), 0, 'back close returns straight to the setup screen');
    const afterWaitingClose = await fetch(`${baseUrl}/api/rooms/${roomCodeMobile}/public`);
    assert.equal(afterWaitingClose.status, 404, 'the waiting room must be deleted on the server');
    assert.equal(await androidHost.evaluate(() => window.__dropfileBack()), 'exit');
    assert.equal(
      await androidHost.evaluate(() => Object.keys(sessionStorage).filter((key) => key.includes('dropfile')).length),
      0,
      'host session must be cleared after closing'
    );

    step('Android back bridge: back inside a paired room asks before ending it');
    await androidHost.click('.setup-form button[type=submit]');
    await androidHost.waitForSelector('.waiting-page');
    await androidHost.waitForFunction(() => document.querySelectorAll('.pair-digit').length === 6);
    const pairedCode = (await androidHost.locator('.qr-room-code-value').innerText()).trim().replace('-', '');
    const pairedSecurity = (await androidHost.locator('.pair-digit').allInnerTexts()).join('').trim();
    const pairResponse = await fetch(`${baseUrl}/api/rooms/${pairedCode}/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: pairedSecurity, name: 'Guest phone', type: 'Android' })
    });
    assert.equal(pairResponse.status, 200, 'guest pairing should succeed');
    await androidHost.waitForSelector('.shared-room', { timeout: 8000 });
    assert.equal(await androidHost.evaluate(() => window.__dropfileBack()), 'handled');
    await androidHost.waitForSelector('.modal-sm');
    assert.match(await androidHost.locator('.modal-sm .modal-title').innerText(), /Close the shared room\?/);
    await androidHost.locator('.modal-sm .btn-danger').click();
    await androidHost.waitForSelector('.setup-card');
    assert.equal(await androidHost.locator('.message-card').count(), 0, 'back close of a paired room returns to setup');
    const afterPairedClose = await fetch(`${baseUrl}/api/rooms/${pairedCode}/public`);
    assert.equal(afterPairedClose.status, 404, 'the paired room must be deleted on the server');
    assert.equal(await androidHost.evaluate(() => window.__dropfileBack()), 'exit');

    step('Android host app: ended view "Back to home" returns to the app first screen (/send)');
    await androidHost.click('.setup-form button[type=submit]');
    await androidHost.waitForSelector('.waiting-page');
    await androidHost.waitForFunction(() => document.querySelectorAll('.pair-digit').length === 6);
    const endCode = (await androidHost.locator('.qr-room-code-value').innerText()).trim().replace('-', '');
    const endSecurity = (await androidHost.locator('.pair-digit').allInnerTexts()).join('').trim();
    const endPair = await fetch(`${baseUrl}/api/rooms/${endCode}/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: endSecurity, name: 'Guest phone', type: 'Android' })
    });
    assert.equal(endPair.status, 200);
    await androidHost.waitForSelector('.shared-room', { timeout: 8000 });
    await androidHost.click('.end-room-btn');
    await androidHost.waitForSelector('.modal-sm');
    await androidHost.locator('.modal-sm .btn-danger').click();
    await androidHost.waitForSelector('.message-card');
    assert.match(await androidHost.locator('.message-title').innerText(), /Room closed/);
    const backHome = androidHost.locator('.message-actions a.btn-ghost');
    assert.equal(
      await backHome.getAttribute('href'),
      '/send',
      'inside the host app "Back to home" points at the app first screen instead of the web home'
    );
    await backHome.click();
    await androidHost.waitForSelector('.setup-card');
    assert.equal(new URL(androidHost.url()).pathname, '/send');
    assert.equal(await androidHost.locator('.message-card').count(), 0);
    assert.equal(await androidHost.locator('.hero-title').count(), 0, 'the web home page is not shown inside the host app');
    assert.equal(await androidHost.evaluate(() => window.__dropfileBack()), 'exit');
    errors.push(...androidErrors);
    await androidCtx.close();

    // -----------------------------------------------------------------------
    // 14c. Android TV build: 10-foot layout + remote (D-pad) navigation
    // -----------------------------------------------------------------------
    step('Android TV: one-screen layout and D-pad focus navigation (no mouse)');
    const ANDROID_TV_UA =
      'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K GB) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 DropFileHostApp/Android DropFileHostTV';
    const tvCtx = await browser.newContext({
      viewport: { width: 960, height: 540 },
      deviceScaleFactor: 1,
      hasTouch: false,
      userAgent: ANDROID_TV_UA,
      locale: 'en-US'
    });
    // Simulate the native Android clipboard bridge (core.js copyText uses it on the
    // real app; returning false here lets the browser clipboard check run as well).
    await tvCtx.addInitScript(() => {
      window.DropFileHost = {
        copyText(value) {
          window.__bridgeCopies = (window.__bridgeCopies || []).concat(String(value));
          return false;
        }
      };
    });
    await seedPrefs(tvCtx, { lang: 'en', theme: 'dark' });
    await tvCtx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseUrl }).catch(() => {});
    const tvPage = await tvCtx.newPage();
    const tvErrors = watchPage(tvPage, 'android-tv');
    const tvActive = () =>
      tvPage.evaluate(() => {
        const el = document.activeElement;
        return el
          ? {
              cls: typeof el.className === 'string' ? el.className : '',
              id: el.id || '',
              tag: el.tagName,
              text: (el.textContent || '').trim().slice(0, 80)
            }
          : null;
      });

    await tvPage.goto(`${baseUrl}/send`, { waitUntil: 'networkidle' });
    await tvPage.waitForSelector('.setup-card');
    await tvPage.waitForTimeout(150);
    assert.equal(
      await tvPage.evaluate(() => document.documentElement.classList.contains('tv-ui')),
      true,
      'DropFileHostTV user agent must switch the web UI into TV mode'
    );
    assert.equal(await tvPage.locator('.topbar-brand').getAttribute('href'), '/send');
    assert.ok((await tvActive()).cls.includes('btn-primary'), 'the Create room button must get initial TV focus');
    const tvSetupFit = await tvPage.evaluate(() => {
      const el = document.activeElement;
      const style = el ? getComputedStyle(el) : null;
      return {
        scrollH: document.documentElement.scrollHeight,
        innerH: window.innerHeight,
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        outlineStyle: style ? style.outlineStyle : 'none',
        outlineWidth: style ? parseFloat(style.outlineWidth) || 0 : 0
      };
    });
    assert.ok(tvSetupFit.scrollH <= tvSetupFit.innerH + 1, 'TV setup page must fit one screen');
    assert.ok(tvSetupFit.scrollW <= tvSetupFit.innerW + 1, 'TV setup page must not scroll horizontally');
    assert.ok(
      tvSetupFit.outlineStyle !== 'none' && tvSetupFit.outlineWidth >= 2,
      'focused TV control must show a clear focus ring'
    );
    await screenshot(tvPage, '31-androidtv-setup');

    // D-pad up/down moves focus between the name field and the main button.
    await tvPage.keyboard.press('ArrowUp');
    assert.equal((await tvActive()).id, 'hostName', 'ArrowUp from Create room focuses the device name field');
    await tvPage.keyboard.press('ArrowDown');
    assert.ok((await tvActive()).cls.includes('btn-primary'), 'ArrowDown returns focus to Create room');
    await tvPage.keyboard.press('Enter');
    await tvPage.waitForSelector('.waiting-page');
    await tvPage.waitForFunction(() => document.querySelectorAll('.pair-digit').length === 6);
    await tvPage.waitForTimeout(120);

    step('Android TV waiting page: fits the screen, Copy link/code work with OK/Enter');
    const tvSecurity = (await tvPage.locator('.pair-digit').allInnerTexts()).join('').trim();
    const tvWaiting = await tvPage.evaluate(() => ({
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      codeLines: Math.round(
        document.querySelector('.qr-room-code-value').getBoundingClientRect().height /
          (parseFloat(getComputedStyle(document.querySelector('.qr-room-code-value')).lineHeight) || 40)
      )
    }));
    assert.ok(tvWaiting.scrollH <= tvWaiting.innerH + 1, 'TV waiting page must fit one screen');
    assert.ok(tvWaiting.scrollW <= tvWaiting.innerW + 1, 'TV waiting page must not scroll horizontally');
    assert.ok((await tvActive()).cls.includes('copy-link-btn'), 'Copy link must be focused by default on the waiting page');
    const tvRoomUrl = (await tvPage.locator('.link-text').innerText()).trim();
    await tvPage.keyboard.press('Enter');
    await tvPage.waitForFunction(() =>
      Array.from(document.querySelectorAll('.toast-success')).some((el) => /copied/i.test(el.textContent || ''))
    );
    assert.equal(
      await tvPage.evaluate(() => navigator.clipboard.readText()),
      tvRoomUrl,
      'Enter (remote OK) on Copy link copies the room URL to the clipboard'
    );
    assert.deepEqual(
      await tvPage.evaluate(() => window.__bridgeCopies || []),
      [tvRoomUrl],
      'the native Android clipboard bridge is used for Copy link'
    );
    // Reach the TV-only Copy code button with the D-pad (no mouse) and copy it.
    let tvCodeFocused = false;
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowUp']) {
      await tvPage.keyboard.press(key);
      if ((await tvActive()).cls.includes('copy-code-btn')) {
        tvCodeFocused = true;
        break;
      }
    }
    assert.ok(tvCodeFocused, 'D-pad must be able to reach the Copy code button');
    await tvPage.keyboard.press('Enter');
    await tvPage.waitForFunction(() =>
      Array.from(document.querySelectorAll('.toast-success')).some((el) => /Security code copied/i.test(el.textContent || ''))
    );
    assert.equal(
      await tvPage.evaluate(() => navigator.clipboard.readText()),
      tvSecurity,
      'Enter (remote OK) on Copy code copies the 6-digit security code'
    );
    assert.ok(
      (await tvPage.evaluate(() => window.__bridgeCopies || [])).includes(tvSecurity),
      'the native Android clipboard bridge receives the copied security code'
    );
    await screenshot(tvPage, '32-androidtv-waiting');

    const tvCode = (await tvPage.locator('.qr-room-code-value').innerText()).trim().replace('-', '');
    const tvPairRes = await fetch(`${baseUrl}/api/rooms/${tvCode}/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: tvSecurity, name: 'Phone guest', type: 'Android' })
    });
    assert.equal(tvPairRes.status, 200, 'TV room pairing should succeed');
    const tvPair = await tvPairRes.json();
    await tvPage.waitForSelector('.shared-room', { timeout: 8000 });
    await tvPage.waitForTimeout(150);
    assert.ok(
      (await tvActive()).cls.includes('filter-tab'),
      'shared room opens with focus on the room items filters'
    );

    step('Android TV shared room: incoming text focuses Copy; OK copies without a mouse');
    const tvText = 'Hello TV! copy this with the remote';
    const tvTextRes = await fetch(`${baseUrl}/api/rooms/${tvCode}/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tvPair.guestToken}` },
      body: JSON.stringify({ text: tvText })
    });
    assert.ok(tvTextRes.status === 200 || tvTextRes.status === 201, `text send status ${tvTextRes.status}`);
    await tvPage.waitForSelector('.received-text-item');
    await tvPage.waitForTimeout(200);
    assert.ok(
      (await tvActive()).cls.includes('copy-btn'),
      'a newly received text focuses its Copy button so one OK press copies it'
    );
    const tvRoomFit = await tvPage.evaluate(() => ({
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth
    }));
    assert.ok(tvRoomFit.scrollH <= tvRoomFit.innerH + 1, 'TV shared room must fit one screen');
    assert.ok(tvRoomFit.scrollW <= tvRoomFit.innerW + 1, 'TV shared room must not scroll horizontally');
    await tvPage.keyboard.press('Enter');
    await tvPage.waitForFunction(() =>
      Array.from(document.querySelectorAll('.toast-success')).some((el) => /copied/i.test(el.textContent || ''))
    );
    assert.equal(
      await tvPage.evaluate(() => navigator.clipboard.readText()),
      tvText,
      'Enter (remote OK) on the item Copy button copies the received text'
    );
    assert.ok(
      (await tvPage.evaluate(() => window.__bridgeCopies || [])).includes(tvText),
      'the native Android clipboard bridge receives the copied received text'
    );
    // D-pad left/right moves focus out of the list to the filters / share tools.
    const beforeNav = await tvActive();
    await tvPage.keyboard.press('ArrowUp');
    const afterNav = await tvActive();
    assert.notEqual(`${afterNav.tag}.${afterNav.cls}.${afterNav.text}`, `${beforeNav.tag}.${beforeNav.cls}.${beforeNav.text}`);
    await tvPage.evaluate(() => window.__dropfileBack());
    await tvPage.waitForSelector('.modal-sm');
    await tvPage.waitForTimeout(150);
    assert.ok(
      (await tvActive()).cls.includes('btn'),
      'opening a dialog moves TV focus into the dialog'
    );
    await screenshot(tvPage, '33-androidtv-room');
    errors.push(...tvErrors);
    await tvCtx.close();

    // -----------------------------------------------------------------------
    // 15. Console / page errors
    // -----------------------------------------------------------------------
    step('Checking browser console and page errors');
    assert.deepEqual(errors, [], `browser reported errors:\n${errors.join('\n')}`);

    step('All E2E checks passed');
  } catch (error) {
    failure = error;
  } finally {
    await browser.close().catch(() => {});
    await server.close().catch(() => {});
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  if (failure) {
    console.error('\nE2E FAILED:', failure);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('E2E crashed:', error);
  process.exit(1);
});
