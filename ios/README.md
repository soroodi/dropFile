# dropFile Host for iOS — run dropFile on an iPhone

<p align="center">
  <strong>English</strong> · <a href="README.fa.md">فارسی</a>
</p>

This folder contains a native **iOS (SwiftUI)** app that runs dropFile inside the iPhone itself: the iPhone becomes the host, creates a shared room (QR + room code + 6-digit security code), and **other devices join with just a browser** (another iPhone, Android, Windows, macOS, Linux) over shared Wi-Fi or the iPhone's **Personal Hotspot**. Text and files flow in both directions with preview, download and copy, and the UI is bilingual (English by default, Persian selectable) with dark theme by default and no mobile zoom.

> **Important:** building and installing an iOS app requires macOS + Xcode (or a cloud Mac); Windows cannot compile or sign iOS apps. The project has been built successfully on the GitHub Actions macOS runner (`macos-15-intel`), which produces the unsigned `DropFileHost-unsigned.ipa` (published on the repository's [Releases](https://github.com/soroodi/dropFile/releases) page and as a workflow artifact; see [Tests and validation](#tests-and-validation)); it has been signed and run on a physical iPhone by the user with Sideloadly/AltStore. If Xcode reports anything, send the message and it will be fixed quickly.

---

## What is built?

- **`DropFileHost` app** (SwiftUI + `WKWebView`):
  - A full HTTP/1.1 + WebSocket server runs inside the app using `Network.framework` (port 3000, falling back to 3001–3011 and then a random port).
  - The same dropFile web assets (`public/`) are copied into the app bundle at build time and served from `http://127.0.0.1:3000/`; the **iPhone itself shows the full dropFile web UI** and opens directly on `/send` (create room).
  - The server implements the exact same contract as the Node server: `/api/health`, `/api/info`, room creation, `/public`, `/pair` (with 5-attempt lockout and new code), `/text`, `/files` (multipart with streaming disk uploads), `DELETE`, safe download/preview (HTML/SVG are never shown inline), security headers (CSP, nosniff, no-store, …) and bilingual error messages (English default, Persian on request).
  - Realtime **Socket.IO (websocket transport only)** is implemented, and the web client in `public/js/core.js` uses `transports: ['websocket']`, so it works with both the Node server and the Swift server. The Socket.IO browser script is vendored at `public/vendor/socket.io.min.js` (`index.html` loads it from `/vendor/socket.io.min.js`), so the iOS app does not need the Node server's special `/socket.io/socket.io.js` route.
  - The screen is kept awake (`isIdleTimerDisabled`) and network addresses are refreshed every 3 seconds (Wi-Fi or Personal Hotspot being turned on/off).
  - Requests the Local Network permission, advertises Bonjour (`_dropfile._tcp`), asks for camera access for live QR scanning on the host device, and opens download/`target="_blank"` preview links in Safari on the same device.
- **Core tests** (`ios/tests/`) that run the shared logic without UIKit.
- **Cloud build workflow** (`.github/workflows/ios-unsigned-build.yml`, copy in `ios/ci/ios-unsigned-build.yml`) for people without a Mac.

## Using the LocalSend source

The `localsend-main/` folder is kept untouched and was used as a reference:

- **iOS platform settings** from `localsend-main/app/ios/Runner/Info.plist` and entitlements: `NSLocalNetworkUsageDescription`, `NSBonjourServices`, `ITSAppUsesNonExemptEncryption = false`, `UIApplicationSupportsIndirectInputEvents` and the app's local-only design.
- **The "Web Share" idea** from `localsend-main/packages/core/src/http/server/web.rs` and `app/lib/pages/web_share_page.dart`: the phone runs a local server, hands out a QR/link, and other devices exchange files using only a browser.
- **Default port 3000 with dynamic fallback**, matching dropFile's launchers and `src/config.js`.

The LocalSend app itself is built on Flutter + Rust (`flutter_rust_bridge`) and uses its own protocol (LocalSend v2/v3). Because dropFile needs its own API, Socket.IO and web UI, a lightweight standalone SwiftUI iOS app was written instead of modifying that large project (which would also need Flutter + Rust + Xcode to build). It builds with Xcode only and has **no external dependencies (no CocoaPods/SPM/Flutter/Rust)**.

---

## Requirements

- **A Mac with Xcode 15 or newer** (macOS 13+), or the cloud path below without a Mac.
- **An iPhone with iOS 16 or newer** and a USB cable (or Pair over Wi-Fi in Xcode).
- An **Apple ID** to sign the app (free: the app expires after 7 days; paid Developer account: 1 year). No App Store needed to install on your own phone.
- Both devices on the same network: **shared Wi-Fi** or the **iPhone's Personal Hotspot**.

## Build and install with Xcode (main path)

1. Open the project:
   ```bash
   open ios/DropFileHost/DropFileHost.xcodeproj
   ```
2. In Xcode's sidebar select the **DropFileHost** project → target **DropFileHost** → **Signing & Capabilities**:
   - Enable **Automatically manage signing**.
   - Set **Team** to your Apple ID (Add Account… if it is missing).
   - If needed, make the **Bundle Identifier** unique (default `app.dropfile.host`; e.g. `com.yourname.dropfile`).
3. Connect the iPhone with a cable, tap Trust on the phone, and select **DropFileHost** as the run destination at the top of the Xcode window (the simulator also works, but a real iPhone is needed for networking).
4. Press **Run (⌘R)**. Xcode builds and installs the app on the phone (`Copy Web Assets` automatically copies `public/` into the bundle).
5. If iOS says Unverified Developer: open **Settings → General → VPN & Device Management → Developer App** and tap Trust.
6. On first launch allow **Local Network** (and Camera if you want live QR scanning on the host iPhone). The app opens directly on dropFile's "Create a shared room" page.

## Build without a Mac (GitHub Actions + Sideloadly)

If you do not have a Mac:

1. Push the project to GitHub. The workflow is already included at `.github/workflows/ios-unsigned-build.yml` (copy in `ios/ci/ios-unsigned-build.yml`).
2. Download `DropFileHost-unsigned.ipa` from the repository's [Releases](https://github.com/soroodi/dropFile/releases) page, or in the **Actions** tab run the workflow **Build dropFile Host (unsigned iOS app)** (`workflow_dispatch`); a free cloud Mac builds it and uploads `DropFileHost-unsigned.ipa` as an artifact.
   - The workflow uses `runs-on: macos-15-intel`; `macos-15` (arm64) can stay queued for a long time and get cancelled by GitHub.
3. Download the `.ipa` and install it on your iPhone with **[Sideloadly](https://sideloadly.io/)** (available for Windows) or **AltStore**, signing with your own Apple ID. (Free Apple ID = 7-day validity; paid account = 1 year.) With a **free Apple ID** Apple allows at most **3 sideloaded apps installed at once per device** (and 10 new App IDs per 7 days), so if sideloading fails with `0xE8008021` / "maximum number of installed apps using a free developer profile", delete another sideloaded app first (see Troubleshooting).
4. Alternatively open the project in Xcode on a rented/cloud Mac (e.g. Codemagic) and Run it.

### If the free Apple ID 3-app limit is full: LiveContainer

Apple limits a **free Apple ID to 3 sideloaded apps installed at once per device** (App Store apps do not count; a second free Apple ID does not add slots, because the device counts them). If Sideloadly reports `0xE8008021` / "This device has reached the maximum number of installed apps using a free developer profile", there are two ways forward:

- **Paid route:** an Apple Developer Program membership ($99/year) removes both the 3-app limit and the 7-day expiry; sign the IPA with that account in Sideloadly or Xcode.
- **Free route - LiveContainer** (open-source community tool): an app launcher that runs other IPAs *inside itself*, so guest apps do not take a free slot. LiveContainer itself still uses one slot (one of the existing sideloaded apps must be removed first), and its official docs **do not support Sideloadly** for installing LiveContainer - use [Impactor](https://github.com/khcrysalis/Impactor/releases) with the official `LiveContainer+SideStore.ipa` bundle (one slot for both), or AltStore 2.2.1+ with the standalone `LiveContainer.ipa` (AltStore + LiveContainer then take two slots).

**dropFile inside LiveContainer (LiveContainer + SideStore bundle, one slot):**

1. Delete one of the three sideloaded apps (or let one expire and delete it) to free a free-Apple-ID slot.
2. On the computer, download the official `LiveContainer+SideStore.ipa` from the [LiveContainer releases](https://github.com/LiveContainer/LiveContainer/releases) and Impactor for your OS (on Windows, iTunes must be installed for the Apple device drivers).
3. Connect the iPhone by USB and trust the computer. Open Impactor, sign in with the Apple ID, drag `LiveContainer+SideStore.ipa` into the window, keep **"Only Register Main Bundle"** selected (leave the pairing-file install enabled - it works over USB) and press **Install**.
4. On the iPhone: **Settings → General → VPN & Device Management** → trust the Apple Account, then turn on **Developer Mode** (iOS 16+: Settings → Privacy & Security → Developer Mode, then restart).
5. Install **LocalDevVPN** (free, App Store) and connect it. Open SideStore from the SideStore button at the top-left of LiveContainer's Apps page, sign in with the same Apple ID, open **My Apps** and tap **Refresh All**.
6. Quit SideStore and open LiveContainer → **Settings → Import Certificate from SideStore**. If it reports that the certificate was not found, use SideStore → Settings → **Export Signing Certificate…**, then LiveContainer → Settings → **Import Certificate** and pick that file. Run **JIT-Less Mode Diagnose → Test JIT-Less Mode**; it must say **"JIT-Less Mode Test Passed"**.
7. In LiveContainer tap **+** and import `DropFileHost-unsigned.ipa` (the unsigned CI artifact). Launch dropFile from LiveContainer and allow **Local Network** and **Camera** when asked - LiveContainer asks for these once on behalf of all guest apps.
8. Every 7 days the free signature expires: connect LocalDevVPN → SideStore → **Refresh All** to renew LiveContainer (all guest apps inside it use the same certificate). Do not delete LiveContainer between refreshes.

Notes:

- dropFile has **no app extensions, widgets or special entitlements**, which is what LiveContainer requires (extensions are not supported inside LiveContainer). It only uses a `WKWebView`, a loopback HTTP server on `127.0.0.1` and a LAN listener; if guests cannot open the page, check **Settings → Privacy & Security → Local Network → LiveContainer** and keep dropFile in the foreground.
- LiveContainer, SideStore, Impactor and LocalDevVPN are independent community projects, not Apple software; download them only from their official GitHub releases and the App Store. Running dropFile inside LiveContainer has not been verified by this project yet - if anything fails, send the exact message.

---

## How to use

### Mode 1 — shared Wi-Fi (simplest)

1. Connect the iPhone and the other devices to the same Wi-Fi.
2. Open the dropFile app; the `/send` page appears. Enter a device name and press **"Create room & show QR"**.
3. The QR code, **room code** (8 characters) and **6-digit security code** appear on the iPhone.
4. The other device (Android/computer/another iPhone) scans the QR with its camera or opens `http://<iPhone-IP>:3000` in a browser → "Join a room" → enters the 6-digit security code.
5. From then on both sides can send/receive text and files, with preview and download available to both.

### Mode 2 — the iPhone shares its Personal Hotspot (no Wi-Fi)

1. On the iPhone: **Settings → Personal Hotspot → Allow Others to Join**.
2. Open the app; within 3 seconds the hotspot IP (`172.20.10.1`) is detected and the QR is built with that address.
3. The other device connects to the iPhone's hotspot, scans the QR, or opens `http://172.20.10.1:3000` in its browser.
4. The rest is the same as Mode 1.

> Note: if you opened the app before turning on Wi-Fi/hotspot, wait a few seconds or close and recreate the room so the QR picks up the right network address. The waiting page shows the recommended room URL on one line (with a Copy link button) and the room code in large type under the QR.

### Important notes while hosting

- **Keep the app in the foreground and the screen on.** iOS does not allow the server to run in the background; the app keeps the screen awake while open (`isIdleTimerDisabled`). If you leave the app or lock the phone, the server is suspended and guests disconnect (after returning, guests should refresh the page).
- **Live QR scanning in guests' browsers** only works on HTTPS/localhost, like the Node version; on plain HTTP guests should use the **phone's main camera** (OS QR scanner) or the **"Take a photo of the QR"** button. (On the host iPhone itself the page is served from `127.0.0.1`, so live scanning is available too.)
- **Downloads/previews on the iPhone itself**: download links and `target="_blank"` links open in Safari on the same device (`127.0.0.1:3000` is reachable in Safari as well) and are saved to Files. Files uploaded by guests are stored in the app sandbox (`Application Support/dropFile/uploads`) and deleted when the room closes or on the next launch.
- **Closing the room:** either side can press "End room"; files are deleted and both sides are notified.
- **Security** matches the Node version: unguessable 8-character room code, 6-digit security code locked for 2 minutes after 5 attempts, 192-bit tokens stored as SHA-256 hashes, safe previews (HTML/SVG download-only), CSP/nosniff/no-store. Like the Node version it has **no end-to-end encryption** and is meant for trusted networks.

---

## Folder structure

```text
ios/
├─ README.md                        This English guide
├─ README.fa.md                     Persian guide
├─ ci/ios-unsigned-build.yml        GitHub Actions workflow for building an .ipa without a Mac
├─ tests/                           Core tests (Foundation-only)
│  ├─ run-core-tests.sh             swiftc Core/*.swift tests/*.swift && run
│  ├─ main.swift / support.swift
│  ├─ test_basics.swift             hashing, utils, messages, WebSocket/Socket.IO, multipart
│  ├─ test_engine_room.swift        health/static/create room/auth/lockout/sockets/text
│  └─ test_engine_files.swift       two-way upload/download/preview/close/expiry/heartbeat
└─ DropFileHost/
   ├─ DropFileHost.xcodeproj/        Xcode project + shared scheme
   └─ DropFileHost/
      ├─ DropFileHostApp.swift       SwiftUI entry point
      ├─ HostView.swift              Root view + loading/error overlay
      ├─ HostController.swift        Server lifecycle, LAN addresses, screen-awake
      ├─ WebView.swift               WKWebView + download/new-tab routing to Safari + camera permission
      ├─ QRCodeGenerator.swift       QR generation with Core Image (data URL)
      ├─ Info.plist                  Local Network/Bonjour/Camera permissions, local ATS
      ├─ Assets.xcassets/            App icon and Accent color
      ├─ Core/                       Shared, testable logic (Foundation only)
      │  ├─ Util.swift               Room code/token, SHA-256/SHA-1, name sanitizing, file types
      │  ├─ Messages.swift           Bilingual server messages (English/Persian)
      │  ├─ Models.swift             Room/participant/item models
      │  ├─ RoomStore.swift          Two-way room model, pairing, lockout, DTOs
      │  ├─ HTTPTypes.swift          HTTP request/response, security headers
      │  ├─ MultipartParser.swift    Streaming multipart parser (large uploads without buffering)
      │  ├─ SocketIOProtocol.swift   WebSocket frames + Engine.IO v4 / Socket.IO v5
      │  └─ DropFileEngine.swift     API routes, web asset serving, realtime events
      └─ Server/
         ├─ HTTPServer.swift         TCP/HTTP/WS server with Network.framework
         └─ NetworkInfo.swift        Wi-Fi/hotspot IP detection with getifaddrs
```

### Intentional differences from the Node version

- The server supports only WebSocket for Socket.IO (no long-polling); the web client in `public/js/core.js` connects with `transports: ['websocket']`, which also works with the Node server and passes its E2E tests.
- During build the **Copy Web Assets** phase copies `public/` (from `../../public`) into the bundle, so any change to the web UI of the project is automatically included in the iOS app (no manual copies).
- Instead of `node server.js`, the server core is rewritten in Swift; error messages and default names are bilingual exactly like `src/messages.js` (English default, Persian on request). The hosted web UI also follows the web defaults: English UI and dark theme.

---

## Tests and validation

On macOS/Linux (or Windows with a Swift toolchain and Git Bash):

```bash
sh ios/tests/run-core-tests.sh
```

The script compiles all `Core/` files with the files in `ios/tests/` and covers the same scenarios as `tests/api.test.js`: hashing, room/security codes, file-name sanitizing, file type detection, bilingual messages, WebSocket frames and Engine.IO/Socket.IO packets, the multipart parser (including Persian names and size/count errors), room creation, auth, `NOT_PAIRED`, wrong code/lockout/new code, `ALREADY_PAIRED`, sockets (`room:snapshot`, `room:paired`, `peer:presence`, `item:new`, `room:closed`), two-way text and file exchange, download/preview and HTML rejection, closing the room and deleting files, room expiry via the janitor and socket heartbeat.

**Validation status:** the `Core/` code was compiled and tested with Swift 6.4: **226 checks pass** (109 basics with full message/file-type tables + 77 engine room + 40 engine files), and `HTTPServer.swift` was type-checked against Network.framework stubs. The complete app **built successfully on GitHub Actions** (`macos-15-intel`, Xcode 26 / iOS SDK) with `CODE_SIGNING_ALLOWED=NO`, producing the unsigned `DropFileHost-unsigned.ipa` artifact (all 29 `public/` files embedded). Running on a physical iPhone requires signing with an Apple ID as described above.

---

## Troubleshooting

| Problem | Solution |
| --- | --- |
| Xcode: "Signing for DropFileHost requires a development team" | Choose a Team (Apple ID) in Signing & Capabilities and make the Bundle Identifier unique if needed. |
| The phone does not open the app / Untrusted Developer | Settings → General → VPN & Device Management → Developer App → Trust. |
| Guests cannot open the page | Make sure both devices are on the same network (or the guest is connected to the iPhone's hotspot) and the app has Local Network permission (Settings → Privacy & Security → Local Network). Close and reopen the app once. |
| The waiting page says "No local network address found" | The iPhone is not connected to Wi-Fi/hotspot or Local Network permission is missing; connect, close the room and create it again. |
| The app disconnects after locking the phone or going to the background | An iOS limitation; keep the app in the foreground (the screen stays awake). After returning, guests should refresh the page. |
| The "Open camera and scan QR" button is missing in a guest's browser | Live scanning in the browser is only on HTTPS/localhost; the guest should use the main camera or "Take a photo of the QR". |
| Downloads on the iPhone do not work | Download links must open in Safari (the app does this automatically); if Safari still fails, use Preview. |
| `http://127.0.0.1:3000` does not open in Safari | The server/app is not running anymore; reopen the dropFile app. |
| The app stops opening after 7 days | With a free Apple ID the signature is valid for 7 days; Run again from Xcode (or use a paid Developer account). |
| Sideloadly/AltStore: `0xE8008021 ApplicationVerificationFailed` — "This device has reached the maximum number of installed apps using a free developer profile" | Apple limits a free Apple ID to **3 sideloaded apps installed at once per device** (App Store apps do not count; a second free Apple ID does not lift this device limit). Delete one of the sideloaded apps listed in the error (or another sideloaded app you no longer need) and install again. A paid Apple Developer account removes the limit; to keep more apps on a free account, run dropFile inside **LiveContainer** (see [If the free Apple ID 3-app limit is full: LiveContainer](#if-the-free-apple-id-3-app-limit-is-full-livecontainer)). |
| Sideloadly cannot install LiveContainer (or the guest app crashes on launch) | LiveContainer's official docs do not support Sideloadly, 3uTools and similar tools for installing LiveContainer, and guest apps need JIT-less signing: install it with Impactor using `LiveContainer+SideStore.ipa` (or AltStore 2.2.1+ with `LiveContainer.ipa`), then import the certificate in LiveContainer → Settings and run **JIT-Less Mode Diagnose** until it passes. See [If the free Apple ID 3-app limit is full: LiveContainer](#if-the-free-apple-id-3-app-limit-is-full-livecontainer). |
| LiveContainer: guests cannot open the page or the waiting page says "No local network address found" | Allow **Local Network** for LiveContainer (Settings → Privacy & Security → Local Network → LiveContainer), keep dropFile in the foreground, and reopen the room. |

---

## Limitations

- The server only runs while the app is **in the foreground** (an iOS limitation; LocalSend has the same constraint).
- With a **free Apple ID** only 3 sideloaded apps can be installed per device at once and each signature lasts 7 days; for more apps without a paid account, run dropFile inside LiveContainer (see the LiveContainer section above).
- Local HTTP only (no built-in TLS); no end-to-end encryption, meant for trusted networks.
- Without Wi-Fi or Personal Hotspot the iPhone gets no reachable IP for guests (cellular is not enough).
- If ports 3000–3011 are all taken, a random port is chosen, but every address/QR is still built with that port.
- APK/EXE and large files follow the same Node limits (2 GB per file, 10 files per send, 1000 items per room); enough free storage must be available to the app.
