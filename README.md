# dropFile

<p align="center">
  <img src="public/icons/logo.svg" width="92" height="92" alt="dropFile" />
</p>

<p align="center">
  <strong>Wireless file &amp; text transfer on Linux, macOS, Windows, Android, Android TV and iOS — local network only; no internet, no account, no app install needed for guests.</strong>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.fa.md">فارسی</a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-to-use">How to use</a> ·
  <a href="#security-and-privacy">Security</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#testing-and-development">Testing &amp; development</a> ·
  <a href="#design-notes">Design notes</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

---

## Introduction

**dropFile** is a small local web app. Run it on one computer (Windows, macOS or Linux) — or use the optional native host app on an Android phone, Android TV device or iPhone — and one device **creates a shared room**, showing a **QR code** and a **6-digit security code**. The other device scans the QR with its phone camera (or opens the link), enters the security code, and from that moment **both devices can send and receive**: text, photos, videos, audio, PDFs and any other file are exchanged in seconds and both see the same shared room list.

- **Works on Linux, macOS, Windows, Android, Android TV and iOS:** host from a desktop with the ready-made launchers (or Node.js), or from an Android phone, Android TV device or iPhone with the optional native host apps; every other device joins with just a browser and needs no app install.
- **No cloud, no internet:** data only travels between the devices on the same local network (Wi-Fi, phone hotspot or cable).
- **Nothing to install on the phone:** iPhone, Android and computers only need a browser; the app can also be installed as a PWA.
- **Bilingual — English & Persian:** the full UI is available in English (left-to-right, the default) and Persian (right-to-left). The small language button in the top bar switches between them; the choice is stored in `localStorage` (`dropfile:lang`) and switching re-renders every page, error message and even an active room without losing the session.
- **Responsive (mobile-first) with zoom disabled on phones:** the layout is tuned for phones, tablets and desktops, and page zoom (pinch and double-tap) is disabled on phones so the responsive layout cannot break. The **dark theme is the default**; a light theme is available from the theme button (`dropfile:theme`).
- **Two-way, secure room:** the room uses an unguessable 8-character code and the second device can only join with the 6-digit security code shown on the room creator's screen. Until the second device joins, nothing can be sent or received.

<p align="center"><strong>Desktop</strong></p>
<p align="center">
  <img src="docs/screenshots/desktop-home-en.webp" width="49%" alt="dropFile desktop home page — English, default dark theme" />
  <img src="docs/screenshots/desktop-room-en.webp" width="49%" alt="Shared room on desktop — English (items first, then file upload, then text)" />
</p>

<p align="center"><strong>Mobile</strong></p>
<p align="center">
  <img src="docs/screenshots/mobile-waiting-en.webp" width="24%" alt="dropFile mobile waiting page with QR code, room link and 6-digit security code" />
  <img src="docs/screenshots/mobile-room-en.webp" width="24%" alt="Shared room on a phone — English" />
</p>

<p align="center"><strong>Android TV</strong></p>
<p align="center">
  <img src="docs/screenshots/tv-waiting-en.webp" width="49%" alt="dropFile Android TV waiting page — landscape 10-foot layout with remote focus ring on Copy link" />
  <img src="docs/screenshots/tv-room-en.webp" width="49%" alt="dropFile Android TV shared room — remote focus ring on Copy text" />
</p>

---

## Features

- **Shared two-way room:** one device creates the room (host) and the second device joins with the QR/link and the security code; after that both can send text and files, see the complete room list, copy, preview and download. There is no "sender" or "receiver" role.
- **Two-step pairing:** 8-character room code + 6-digit security code; automatic 2-minute lock after 5 wrong attempts; the room creator can generate a new code.
- **Separate entry points:** the home page has two cards, "Create a shared room" (`/send`) and "Join a room" (`/receive`).
- **QR on the room creator's screen:** full local-network URL (`http://<LAN-IP>:<port>/r/<code>`), the room code, a copy-link button and alternative network links. The QR, security code and room code are only shown until the second device joins.
- **Four ways for the second device to join:**
  1. Scan the QR with the phone's **main camera** (fastest; opens `/r/<code>` directly).
  2. **Take a photo of the QR** on `/receive` and decode it with `jsQR` — works on plain HTTP too.
  3. **Live camera scanning** in the browser on HTTPS or `localhost` (with a scanning frame).
  4. Type the room code manually (supports Persian/Arabic digits and the `XXXX-XXXX` format).
- **Text:** up to 50,000 characters (multi-line, emoji, links) with a character counter; instant delivery to the other device, one-tap copy, and a timestamp. Every item is labelled "Sent by you" or "From <other device>".
- **Files:** any file type (photos, videos, audio, PDFs, Office documents, archives, APK/EXE…) via drag &amp; drop, multi-select or paste on desktop.
  - Upload queue with **progress bar, cancel and retry**; files are uploaded one at a time and reliably.
  - Original file names (including Persian and UTF-8) are preserved.
  - Preview for images, video, audio, PDF and text; direct download with the original name; a "Downloaded" chip for the other device's files or "Saved" for your own.
  - "All / Text / Files" filter plus item count and total file size.
- **Real-time sync:** Socket.IO with token auth, online/offline presence of both sides, a toast when the second device joins, a short chime and vibration (where supported).
- **Session resume:** the joiner uses `localStorage` (`dropfile:guest:<code>:token`) and the room creator uses `sessionStorage` (`dropfile:host-session`); refreshing the page or a brief disconnect never loses the room.
- **Safe ending:** either device can close the room; the server deletes the room's files and both sides are notified. Unused rooms expire automatically after 30 minutes.
- **Optional iOS host app:** the native `ios/DropFileHost` app lets **the iPhone itself be the host** while other devices (Android, Windows, Mac or another iPhone) join from their browser over shared Wi-Fi or the iPhone's Personal Hotspot. See [ios/README.md](ios/README.md).
- **Optional Android host app (phones and Android TV):** the native `android/` app (Kotlin) runs the same server and web UI inside an Android phone (Android 8.0+), so **the Android phone itself can be the host** while other devices join from their browser over shared Wi-Fi or the phone's hotspot. A debug-signed APK is included at the repository root ([`DropFileHost-android-debug.apk`](DropFileHost-android-debug.apk)). A separate **Android TV edition** ([`DropFileHost-androidtv-debug.apk`](DropFileHost-androidtv-debug.apk)) adds a Leanback launcher banner, landscape 10-foot layout and full remote D-pad/OK control, including copying the room link, security code and received text. See [android/README.md](android/README.md).
- **PWA:** manifest, icons and a service worker for a fast UI shell (data transfer is never cached).
- **Accessibility & UX:** `prefers-reduced-motion` support, dark theme by default with an optional light theme, clear focus rings, ARIA labels, `dir="rtl"`/`dir="ltr"`, locally bundled Vazirmatn font (no CDN).

### Shared room layout

In both the **mobile** and **desktop** views the shared room is ordered as:

1. **Room items** — the list of received/sent files and texts (with filter tabs).
2. **Send files** — drop zone / file picker and upload queue.
3. **Send text** — text area and send button.

On phones the three sections stack in that order; on desktop the room items span the full width on top and the "Send files" and "Send text" cards sit side by side underneath, with "Send files" first in reading order.

### No zoom on phones

Zooming breaks the responsive layout on phones, so it is disabled everywhere:

- the viewport meta is `width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover`;
- `touch-action: pan-x pan-y` on `<html>`/`<body>` blocks pinch-zoom and double-tap zoom in modern browsers (including iOS Safari 13+);
- `theme-init.js` and `core.js` also cancel iOS `gesturestart`/`gesturechange`/`gestureend`, multi-touch `touchmove`, `Ctrl+wheel` zoom and `dblclick`.

Normal single-finger scrolling, text selection and input focus keep working.

---

## Downloads (GitHub Releases)

The installable builds and source archives are published on the [Releases](https://github.com/soroodi/dropFile/releases) page:

- **Android phone/tablet:** `DropFileHost-android-debug.apk` (debug-signed, installs directly; Android 8.0+).
- **Android TV:** `DropFileHost-androidtv-debug.apk` (separate package `app.dropfile.host.tv`, launcher name **dropFile TV**, remote-only friendly).
- **iOS:** `DropFileHost-unsigned.ipa` — unsigned, because Apple requires every installable iOS app to be signed with an Apple ID/developer certificate. Sign it with [Sideloadly](https://sideloadly.io/) or AltStore using your Apple ID, or build/run it from Xcode; a free Apple ID expires after 7 days.
- **Source code:** `Source code (zip)` and `Source code (tar.gz)` are attached automatically to every release, and the full source is in this repository.

---

## Quick start

### Requirements

- **Node.js 20 or newer** (on the computer that runs the server)
- A modern browser on each device: Safari (iOS/iPadOS), Chrome (Android/desktop), Edge, Firefox
- Both devices on **the same network**: one Wi-Fi, or the phone's hotspot

### Option 1 — Ready-made launchers (recommended)

| System | File |
| --- | --- |
| Windows | Double-click `Run dropFile - Windows.bat` |
| macOS | Double-click `Run dropFile - macOS.command` |
| Linux | Run `./run-dropfile-linux.sh` (if needed: `chmod +x run-dropfile-linux.sh`) |

On the first run, dependencies are installed, the server starts and the browser opens automatically at `http://localhost:3000`. Keep the window open until you are done.

> **If Node.js is not on `PATH`:** the launchers check `PATH` first and then search common install locations (on Windows: `%ProgramFiles%\nodejs`, `%ProgramW6432%\nodejs`, `%ProgramFiles(x86)%\nodejs`, `%LOCALAPPDATA%\Programs\nodejs`, `%NVM_SYMLINK%`, `%VOLTA_HOME%\bin`, `%LOCALAPPDATA%\Volta\bin`, `%APPDATA%\npm`, Scoop paths and `C:\nodejs`; on macOS/Linux: `/usr/local/bin`, `/opt/homebrew/bin`, `/opt/local/bin`, Volta, asdf, mise, nvm and Homebrew). If Node.js is still not found or its major version is below 20, a clear message tells you to install Node.js 20 or newer from `https://nodejs.org/`.

### Option 2 — Command line

```bash
npm install
npm start          # http://localhost:3000
# or to open the browser automatically:
node server.js --open
```

If port 3000 is taken:

```powershell
# PowerShell (Windows)
$env:PORT = "3100"; npm start
```

```bash
# macOS / Linux
PORT=3100 npm start
```

When the server starts it prints the local network addresses, marking the recommended one with `← recommended` (virtual adapters such as WSL, VMware, Docker and VPN appear at the end of the list). Terminal messages follow `DROPFILE_LANG` / `LANG` (Persian by default, English when set to `en`).

> **Note:** the second device does not need a hand-typed address; the room creator's page puts the best LAN address into the QR code. Even if the room creator opened `localhost`, the QR still contains the LAN address so the phone can open it.

### Option 3 — Host on the iPhone itself (iOS app)

If you do not want to use Windows, macOS or Linux as the host, the native **dropFile Host** app in [`ios/`](ios/README.md) runs the same dropFile server and web UI inside an iPhone (iOS 16+):

- The iPhone creates the room and shows the QR code and security code; other devices simply open the link in a browser on the same Wi-Fi or on the iPhone's **Personal Hotspot** (`172.20.10.1:3000`).
- The app is built with Xcode 15+ on a Mac; without a Mac, the unsigned `DropFileHost-unsigned.ipa` is published on the [Releases](https://github.com/soroodi/dropFile/releases) page (and built by the workflow in `ios/ci/ios-unsigned-build.yml`) for Sideloadly/AltStore — or for LiveContainer when a free Apple ID's three sideload slots are already full (see [ios/README.md](ios/README.md#if-the-free-apple-id-3-app-limit-is-full-livecontainer)).
- iOS limitation: the server only runs while the app is in the foreground (the app keeps the screen awake while open), and like the Node version it uses plain local HTTP without end-to-end encryption.
- Full details, architecture, LocalSend source usage, tests and troubleshooting are in [ios/README.md](ios/README.md).

### Option 4 — Host on an Android phone or Android TV (Android app)

If you have an Android phone or an Android TV device, the native **dropFile Host** app in [`android/`](android/README.md) runs the same dropFile server and web UI inside it (Android 8.0+):

- **Install the ready phone APK:** download [`DropFileHost-android-debug.apk`](DropFileHost-android-debug.apk) from the repository root or the [Releases](https://github.com/soroodi/dropFile/releases) page, copy it to the phone and tap it (allow "Install unknown apps" when asked), or run `adb install -r DropFileHost-android-debug.apk`. The APK is debug signed and needs no Android Studio. You can also download it from the **Build dropFile Host (Android APK)** workflow artifact `DropFileHost-android-debug-apk` in the Actions tab.
- **Android TV edition:** download [`DropFileHost-androidtv-debug.apk`](DropFileHost-androidtv-debug.apk) from the repository root or the [Releases](https://github.com/soroodi/dropFile/releases) page, copy it to the TV or TV box and install it (or run `adb install -r DropFileHost-androidtv-debug.apk`). It installs as a separate app (`app.dropfile.host.tv`, launcher name **dropFile TV**) alongside the phone app, appears on the Android TV / Google TV home screen with a banner, and opens in landscape with a 10-foot layout. Everything works with the remote alone: the arrow keys move the focus ring and the center/OK key activates the focused control, including **Copy link**, **Copy code** (the 6-digit security code) and the **Copy text** button of a received message. It is also available as the workflow artifact `DropFileHost-androidtv-debug-apk`.
- The Android device creates the room and shows the QR code and security code; other devices simply open the link in a browser on the same Wi-Fi or on the phone's **hotspot** (usually `192.168.43.x:3000`).
- Hosting runs in a foreground service (`dataSync`) with an ongoing notification and a **"Stop hosting"** action, so it keeps running while the app is in the background (press Home or switch apps; on some phones, e.g. MIUI, swiping dropFile away from Recents closes it). On Android 15+ this service type is limited to 6 hours per 24 hours; for long sessions keep the app open (the screen stays awake while hosting).
- The server core and HTTP/WebSocket layers are Kotlin; the repo's GitHub Actions workflow (`.github/workflows/android-debug-build.yml`, copy in `android/ci/android-debug-build.yml`) runs the JVM unit tests and builds both debug APKs (phone and TV).
- Full details, architecture, LocalSend source usage, tests and troubleshooting are in [android/README.md](android/README.md).

---

## How to use

### 1) Room creator

1. Home page → **"Create a shared room"** card or `/send`.
2. Enter a device name (e.g. "Ali's laptop") and press **"Create room & show QR"**.
3. The waiting page opens and shows (only until the second device joins):
   - the **QR code** to show to the other device;
   - the **room code** in large type directly under the QR (e.g. `ABCD-2345`), for joining without scanning;
   - the **room link** on a single line with a "Copy link" button;
   - the **6-digit security code** (e.g. `797387`) in a short card, with a "New code" button that immediately invalidates the previous code.
4. Until the second device joins, sending text or files is disabled. As soon as it enters the correct code, the page switches to the **shared room**, a toast announces "The second device joined the room", and the QR and security code disappear.

### 2) Second device (joining)

1. **Fastest:** point the phone's main camera at the QR and tap the link (it opens `/r/<code>` directly).
2. Or open `http://<server-address>:3000` on the phone and tap **"Join a room"** (or `/receive`):
   - on HTTPS/`localhost` the **"Open camera and scan QR"** button is available;
   - on plain HTTP you can **"Take a photo of the QR"** or type the room code manually.
3. On `/r/<code>` the device name is detected (editable), enter the **6-digit security code** and press **"Confirm & enter room"**.
4. A wrong code shows "The security code is incorrect. N attempts remaining." After 5 wrong attempts, code entry locks for 2 minutes (the room creator can reset it with "New code").
5. Any other browser opening the same link sees "This room already has two devices" — every room is for exactly two devices.

### 3) Shared room (both devices)

After pairing, both devices see the same view and abilities:

- **Room items first:** the shared list of everything (texts and files) is at the top; newest first, identical on both sides, with "Sent by you" / "From <other device>" chips.
- **Send files next:** drag &amp; drop, pick files, or paste on desktop; the upload queue shows progress, cancel and retry.
- **Send text last:** write a message and press **"Send text"**; it appears on the other device instantly.
- **Text:** **"Copy text"** button on each text item.
- **Files:** **"Preview"** for supported kinds (image, video, audio, PDF, text) and **"Download"** for every file with its original name. HTML, SVG and scripts are never shown inline; they can only be downloaded.
- **Filter & stats:** "All / Text / Files" tabs, item count and total file size.
- **Language:** the small **EN / فا** button in the top bar switches between English (default) and Persian at any time; an active room resumes in the new language with all its items.
- **Refresh:** reloading resumes the same room from the token stored in the browser.
- **Ending:** either device can press **"End room"** and confirm; files stored on the host are deleted and the other device is told "The other device closed this room".

### 4) Camera and HTTPS on a local network

Browsers only allow live camera access (`getUserMedia`) in a **secure context** (`https://` or `http://localhost`), so the live-scan button is hidden on `http://192.168.x.x:3000`. Three alternatives are provided:

- **Main phone camera** (OS scanner): no restrictions, the best option.
- **Photo of the QR** via `<input type="file" capture="environment">`: works on plain HTTP.
- **Live scan** when the app is opened over HTTPS (e.g. behind a reverse proxy) or on `localhost`.

### Install as a PWA (optional)

- **Android (Chrome):** browser menu → "Add to Home screen" / "Install app". The "Install app" button in the top bar appears when supported.
- **iPhone (Safari):** Share → "Add to Home Screen".

The service worker only caches the app shell (HTML/CSS/JS/fonts/icons); all `/api/`, file and Socket.IO requests always go straight to the local server.

---

## Security and privacy

| Topic | Implementation |
| --- | --- |
| Room code | 8 characters from an unambiguous alphabet (`23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, 32 possibilities) → about 1.1 × 10¹² combinations; used in URLs as `/r/<code>`. |
| Security code | 6 cryptographically random digits (`crypto.randomInt`) shown only on the room creator's screen. The second device must enter it. |
| Attempt limit | 5 wrong attempts → 2-minute lock (`429 PAIR_LOCKED` with remaining time); attempt window is 5 minutes. "New code" resets the lock and attempts. |
| Tokens | Each device has a random 192-bit (`base64url`) token: `hostToken` when creating the room and `guestToken` when joining. The server only stores **SHA-256 hashes** and compares in constant time. The token alone decides the role (`host` or `guest`). |
| Authentication | Every room, item and file route accepts `Authorization: Bearer <token>` or `?token=` (for `<img>`, `<video>` and `<a download>`). Tokens are never included in the other device's state or events; file URLs are built with the requester's own token. |
| Creator-only action | Only `host` may call `POST /api/rooms/:code/regenerate-code` (the other device gets `403 FORBIDDEN`). |
| Two-way access | After pairing, both roles can send text, upload files, end the room and download/preview files. |
| Sharing gate | Until the second device joins, `POST /text` and `POST /files` are rejected with `409 NOT_PAIRED`, and the UI does not offer sending. |
| Single second device | A room accepts exactly one second device; a second join request gets `409 ALREADY_PAIRED`. |
| Files | Stored under a random UUID name in `uploads/<roomCode>/`; the original name is kept in memory only. There is no public direct path for downloads. |
| Safe preview | Inline preview only for raster images (jpg/png/gif/webp/avif/bmp), video, audio, PDF and text files ≤512 KB. **HTML, SVG and scripts are never displayed inline** and are only downloadable. The type is derived from the extension, never from the client-supplied MIME. |
| Security headers | Strict `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`, …), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(self)` and `Cache-Control: private, no-store` for room content. |
| XSS protection | All text and file names are rendered via `textContent`/safe DOM construction; there is no `innerHTML` with user data. |
| Input sanitizing | Names and file names are sanitized (path stripped, control characters removed, length limited); files are bounded by size and count and removed completely on error. |
| Data lifetime | Closing the room (by either device), room expiry (30 minutes idle with no connected socket) or shutting down the server deletes the room's folder. Orphan folders are removed on startup. |
| Limits | Up to 300 concurrent rooms, 30 active rooms per IP, 2 GB per file, 10 files per request, 10 GB per room, 1000 items per room. |

### What dropFile does not guarantee

- **There is no end-to-end encryption (E2E).** Traffic uses plain local HTTP; anyone who can sniff the same network (for example on an insecure public Wi-Fi) can read the file contents. dropFile is built for **trusted networks** (home, office, personal hotspot).
- For less trusted networks, put the server behind HTTPS (a reverse proxy with a valid or locally trusted certificate); live camera scanning also becomes available.
- The security code prevents online guessing, but does not protect against someone reading the host's disk or server memory.

---

## Configuration

All settings are environment variables (or `createServer` overrides in tests):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP server port. |
| `HOST` | `0.0.0.0` | Listen address (use `0.0.0.0` or a LAN IP for local network access). |
| `PUBLIC_URL` | (empty) | When the app is behind a proxy/HTTPS or a custom hostname/IP, this URL is used in the QR code and links (e.g. `https://drop.example.lan`). |
| `UPLOADS_DIR` | `./uploads` | Temporary storage path for files. |
| `MAX_FILE_SIZE_MB` | `2048` | Maximum size per file (MB). |
| `MAX_FILES_PER_SEND` | `10` | Maximum files per send (1–20). |
| `MAX_ROOM_SIZE_GB` | `10` | Maximum total file size per room (GB). |
| `ROOM_TTL_MINUTES` | `30` | Idle room expiry (minutes). |
| `DROPFILE_LANG` | `en` | Language of server terminal messages: `en` or `fa`. Falls back to `LC_ALL`/`LANG`, then English. |
| `OPEN_BROWSER` | (empty) | `1` behaves like `--open` and opens the browser. |

Some fixed limits (overridable in `createServer` for tests): max text length 50,000 characters, 5 join attempts, 2-minute lock, 5-minute attempt window, 1000 items per room, 300 concurrent rooms and 30 rooms per IP.

---

## Testing and development

```bash
npm test            # API and Socket.IO tests (Node test runner, no browser)
npm run test:e2e    # browser end-to-end test with Chrome/Edge (playwright-core)
```

- `npm test` runs `tests/api.test.js`: room creation, QR and links, auth and roles, joining/lockout/new code, `NOT_PAIRED` before pairing, text and file sending from both sides, UTF-8 uploads, safe previews (HTML/SVG rejected), limits, Socket.IO (`room:snapshot`, presence, `room:paired`, `item:new`, `room:closed`), expiry via janitor, per-IP room cap, bilingual API messages and default device names, and the viewport zoom lock.
- iOS host core tests: `sh ios/tests/run-core-tests.sh` (macOS/Linux, or Windows with a Swift toolchain) exercises the Swift server logic without UIKit; see [ios/README.md](ios/README.md) for details and validation status.
- Android host tests: `cd android && ./gradlew test` runs the JVM unit tests for the Kotlin core and the real socket server plus Robolectric launch tests of the real Android 13/15 app components for both the `phone` and `tv` flavors (no emulator needed; needs JDK 17 + Android SDK 35); see [android/README.md](android/README.md) for details and validation status.
- `npm run test:e2e` runs `tests/e2e.js`: one desktop browser (room creator) and one mobile browser with an iPhone user agent (second device). It covers a real QR (decoded with jsQR), taking a photo of the QR, opening/closing the live scanner modal with Chrome's fake camera, wrong/correct codes, sending text and files in **both directions**, "Sent by you / From …" chips, previews, real file downloads, filters, refresh/resume on both devices, ending the room from the second device and file cleanup, plus **section order** in the room (items → file upload → text) on desktop and mobile, **zoom being disabled** (viewport, `touch-action`, gesture/wheel handlers), the **full English flow** including switching language inside an active room, the **frosted-glass capsule header** on a transparent header strip (theme toggle left, dropFile + network status center, language toggle right, no logo), the **waiting-page layout** (room code directly under the QR, complete room URL on one line, copy button below it on mobile, concise security-code card, no "Other network links" section), the removed top accent bar on the "Create a shared room" card, the **Android back-button bridge** (`window.__dropfileBack`: confirm before closing the waiting/paired room, return to the main setup screen, `exit` on the main screen), "Back to home" on the ended screen returning to `/send` inside the host app, and the **Android TV layout** (TV user agent at 960×540, one-screen fit, D-pad focus ring and navigation) where Enter/OK copies the room link, the security code and a received message through the native clipboard bridge. No console errors and no horizontal overflow on mobile are allowed. Save screenshots with `SHOTS_DIR=./tests/screenshots npm run test:e2e` (PowerShell: `$env:SHOTS_DIR = "tests/screenshots"; npm run test:e2e`). Set `CHROME_PATH` if Chrome is not in the default location.

Project structure:

```text
dropFile/
├─ server.js                  Entry point (starts the server, prints LAN URLs, --open)
├─ src/
│  ├─ app.js                  Express + Socket.IO, API routes, security headers, janitor
│  ├─ store.js                Two-way room model, pairing, attempt lock, per-role DTOs
│  ├─ util.js                 Room code/token, hashing, name sanitizing, preview type detection
│  ├─ network.js              LAN address discovery and best QR address selection
│  ├─ messages.js             Bilingual (en/fa) server messages and request language selection
│  └─ config.js               Environment configuration
├─ public/
│  ├─ index.html              App shell (RTL/LTR, no zoom, CSP-friendly, loads jsQR and the local Socket.IO client)
│  ├─ css/style.css           Full design, dark theme by default + optional light theme, responsive, animations
│  ├─ js/                     app.js (router), i18n.js (dictionary + language switch), core.js, home.js,
│  │                          sender.js (create room), receiver.js (join), room.js (shared room), scanner.js (QR),
│  │                          tv.js (Android TV D-pad focus navigation)
│  ├─ vendor/                 Offline browser libraries: jsQR.js + socket.io.min.js
│  ├─ fonts/                  Vazirmatn (woff2, local)
│  ├─ icons/                  Logo (SVG) and PNG icons (192, 512, maskable, apple-touch)
│  ├─ manifest.webmanifest    PWA manifest (English labels)
│  └─ sw.js                   App-shell service worker (cache v10)
├─ tests/
│  ├─ api.test.js             API and Socket.IO tests
│  └─ e2e.js                  Browser end-to-end test
├─ docs/screenshots/          README images (desktop, mobile and Android TV views)
├─ ios/                       iOS host app (SwiftUI) + core tests + README
│  ├─ DropFileHost/            Xcode project, Swift server and Core logic
│  ├─ tests/                  Foundation-only Swift core tests
│  ├─ ci/ios-unsigned-build.yml
│  ├─ README.md               English iOS guide
│  └─ README.fa.md            Persian iOS guide
├─ android/                   Android host app (Kotlin) + JVM unit tests + README
│  ├─ app/                    Gradle module: manifest/resources, WebView activity, embedded server, core, tests
│  ├─ ci/android-debug-build.yml
│  ├─ README.md               English Android guide
│  └─ README.fa.md            Persian Android guide
├─ DropFileHost-android-debug.apk   Prebuilt debug-signed Android phone/tablet host APK
├─ DropFileHost-androidtv-debug.apk Prebuilt debug-signed Android TV host APK (separate package)
├─ README.md                  This English guide (default)
├─ README.fa.md               Persian guide
├─ Run dropFile - Windows.bat
├─ Run dropFile - macOS.command
├─ run-dropfile-linux.sh
└─ LICENSE
```

**No build step:** native ES modules (`<script type="module">`), a History API router in `public/js/app.js` with `/`, `/send` (create room), `/receive` (join room) and `/r/:code` (room), and pre-render theme/language setup in `theme-init.js` (English + dark by default; these defaults are verified by the tests). Both `jsQR` and the `socket.io` browser client are loaded locally from `/vendor/` (`public/vendor/socket.io.min.js`, same version as the server) so the web UI works with the Node server and the iOS/Android host servers without relying on server-specific routes. Both flows use the same `public/js/room.js` module after pairing; the file names `sender.js` and `receiver.js` are historical and do not imply sender/receiver roles.

**Bilingual support:** every UI string lives in `public/js/i18n.js` (keys for `en` and `fa`). English is the default; Persian is only used when the visitor picks it with the language button. The choice is stored in `localStorage` under `dropfile:lang` and applied by `setLang()` to `<html lang dir>`, static markup (`data-i18n`) and the active view. Numbers, clock times, units, file-category labels and default device names follow the language too. The default theme is dark (`dropfile:theme` stores an optional light choice). On the server, `src/messages.js` localizes error messages from `?lang=`, the `X-Lang` header or `Accept-Language` (English by default); the client sends these headers automatically.

**API summary:**

| Method & path | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Server health check |
| `GET /api/info` | Public | LAN addresses, recommended URL and limits |
| `POST /api/rooms` | Public | Create a room; body `{ name, type }`; returns `room`, `pairingCode`, `joinUrl`, `qrDataUrl`, `localOnly`, `hostToken` |
| `GET /api/rooms/:code/public` | Public | Minimal info for the join page (no security code, QR or tokens) |
| `POST /api/rooms/:code/pair` | Public (security code) | Join as second device; body `{ code, name, type }`; returns `guestToken` + room state |
| `GET /api/rooms/:code` | Either device | Full room state and items |
| `POST /api/rooms/:code/regenerate-code` | Room creator only | Generate a new security code |
| `POST /api/rooms/:code/text` | Either device (after pairing) | Send text; body `{ text }` |
| `POST /api/rooms/:code/files` | Either device (after pairing) | Upload several files (`multipart`, field `files`) |
| `DELETE /api/rooms/:code` | Either device | Close the room and delete files |
| `GET /api/rooms/:code/files/:itemId/download?token=…` | Either device | Download with original name (`Content-Disposition: attachment`) |
| `GET /api/rooms/:code/files/:itemId/preview?token=…` | Either device | Inline preview for safe types only |

Common error codes: `401 UNAUTHORIZED` (missing/invalid token), `403 FORBIDDEN` (creator-only action), `404 ROOM_NOT_FOUND`, `409 NOT_PAIRED` (second device not joined yet), `409 ALREADY_PAIRED` (room already has two devices), `429 PAIR_LOCKED` (temporary lock after wrong attempts).

API error messages (`error`) are bilingual: English is returned by default; pick Persian with `?lang=fa`, the `X-Lang: fa` header or `Accept-Language: fa`. The error `code` and numeric fields such as `retryAfter` and `attemptsLeft` are language-independent.

**Socket.IO events** (auth with `auth: { roomCode, token }`; the web client connects with the websocket transport only so it works with the Node server and the iOS/Android host servers; connection errors: `ROOM_NOT_FOUND`, `UNAUTHORIZED`, `ROOM_CLOSED`):

- `room:snapshot` — full state for that socket (the room creator also gets `pairingCode`, `joinUrl`, `qrDataUrl` and `localOnly` while waiting).
- `room:paired` — sent only to the room creator when the second device joins.
- `item:new` — a new item, personalized per socket token (`from` and file URLs).
- `peer:presence` — `{ role, online }` for the opposite role.
- `room:closed` — `{ reason }` for both sides.
- `room:touch` — sent by the client to extend the room's lifetime.

---

## Design notes

dropFile follows the "no app install, QR + local network" idea of earlier local file-sharing web apps, and builds on it with a stricter two-device model and a modern, dependency-free implementation:

- **Two devices per room:** instead of an open multi-device room, every room is exactly two devices with an unguessable 8-character room code, a 6-digit security code for the second device and an automatic lock after wrong attempts.
- **Per-device tokens:** room and file access require each device's own token and dedicated download/preview routes; HTML/SVG previews are blocked and `nosniff`, CSP and `no-store` headers are applied.
- **Modern UI:** **English (LTR) by default with a full Persian (RTL) translation**, mobile-first, dark theme by default with an optional light theme, locally bundled Vazirmatn font, a multi-route router (`/send`, `/receive`, `/r/:code`), soft animations, `prefers-reduced-motion` support and a PWA, with zoom disabled on phones.
- **Camera options on a local network:** QR scanning on plain HTTP is covered by "Take a photo of the QR" and the main phone camera, and live camera scanning is available on HTTPS/localhost.
- **Current stack:** Express 5 and Multer 2, a modular `src/` layout, automated API tests, a browser end-to-end test, and optional native iOS and Android host apps.

---

## Troubleshooting

| Problem | Solution |
| --- | --- |
| Launcher says Node.js was not found | Install Node.js 20 or newer from `https://nodejs.org/` and run again. The launchers search common install folders, but if Node.js is in an unusual place, add its folder to `PATH`. |
| Launcher says the Node version is too old | Version 20 or newer is required; upgrade Node.js. |
| "Port 3000 is already in use" | Close the other app, or run on another port with `PORT=3100` (PowerShell: `$env:PORT="3100"; npm start`). |
| The phone cannot open the page | Both devices must be on the same network (not a guest or isolated Wi-Fi). Open the recommended address printed by the server manually in the phone browser. If a VPN or virtual adapter is active, the wrong address may be chosen; check "Other network links" on the room creator's page or set `PUBLIC_URL`. |
| The room creator does not see the send button | Until the second device joins with the 6-digit security code, the room stays in the waiting state and sending is disabled. |
| Windows blocks connections | On first run Windows Firewall may ask for network access; allow **Private networks**. |
| The main camera does not read the QR | Increase screen brightness, adjust the distance, or use "Take a photo of the QR" on `/receive`. |
| The "Open camera and scan QR" button is missing | It is only shown on HTTPS or `localhost`. On HTTP use the main phone camera or "Take a photo of the QR", or put the server behind HTTPS. |
| The security code is locked | Wait 2 minutes, or have the room creator press "New code" (unlocks immediately). |
| "This room already has two devices" | Every room accepts exactly two devices. Ask the room creator to create a new room for a third device. |
| Text/files are not saved on the phone (iOS) | Safari in Private mode or with storage restrictions may block downloads; use normal browsing or open the file with "Preview". |
| An old page is shown | Refresh once; the service worker only caches the shell and fetches new versions in the background. Clear browser cache if needed. |
| Files remain after closing the app | The `uploads/` folder is cleaned on the next start; while running, files are removed when a room is closed or expires. |
| Hosting from an iPhone (iOS app) | See `ios/README.md`: build with Xcode or GitHub Actions, allow Local Network, keep the app in the foreground, and use Personal Hotspot if there is no Wi-Fi. |
| Hosting from an Android phone (Android app) | See `android/README.md`: install `DropFileHost-android-debug.apk` (allow "Install unknown apps"), keep the ongoing notification, disable battery optimization if guests get disconnected, and use the phone's hotspot if there is no Wi-Fi. On Android 15+ background hosting stops after 6 hours of foreground service per day. |
| Hosting on Android TV or a TV box | Install `DropFileHost-androidtv-debug.apk` (separate app `app.dropfile.host.tv`, launcher name **dropFile TV**). Move focus with the remote arrows and press OK to activate; OK on **Copy link**, **Copy code** or **Copy text** copies through Android's clipboard bridge. If the launcher hides the app, open it from Settings → Apps or with `adb`. |
| The Android app refuses to install | Allow "Install unknown apps" for the file manager/browser; uninstall any older dropFile signed with another key before installing. |
| The UI is in the wrong language | Press the small **EN / فا** button in the top bar (English is the default); the choice is remembered in `localStorage` (`dropfile:lang`). |

---

## Limitations and roadmap

- **No built-in TLS:** live camera scanning on other phones requires HTTPS with a trusted certificate (e.g. Caddy/Nginx as a reverse proxy and `PUBLIC_URL`).
- **No end-to-end encryption:** content is stored in plain form on the host disk and kept in server memory; designed for trusted networks.
- **Two devices per room:** every room is exactly two devices (creator + one second device); group rooms with more devices are not supported yet.
- **In-memory state:** restarting the server loses rooms.
- **Single instance:** room statistics live in the process memory; multiple instances behind a load balancer would need shared storage.
- **Roadmap:** end-to-end encryption based on the security code, multi-device group rooms, resumable uploads after disconnects, persistent storage, folder transfer, terminal QR code, and automatic local certificates for HTTPS.

---

## License

- This project is released under the **MIT** license; see [LICENSE](LICENSE).
- **Vazirmatn** (font): SIL Open Font License 1.1 — `public/fonts/Vazirmatn-LICENSE.txt`.
- **jsQR**: Apache 2.0 — `public/vendor/jsQR-LICENSE.txt`.
- Express, Socket.IO, Multer and qrcode are used under their own MIT licenses.

