# dropFile Host for Android — run dropFile on an Android phone

<p align="center">
  <strong>English</strong> · <a href="README.fa.md">فارسی</a>
</p>

This folder contains a native **Android (Kotlin)** app that runs dropFile inside the phone itself: the Android phone becomes the host, creates a shared room (QR + room code + 6-digit security code), and **other devices join with just a browser** (iPhone, Android, Windows, macOS, Linux) over shared Wi-Fi or the phone's **hotspot**. Text and files flow in both directions with preview, download and copy, and the UI is bilingual (English by default, Persian selectable) with dark theme by default.

The app is a sibling of the iOS host app in [`ios/`](../ios/README.md): it embeds the same web app (`public/`) and implements the same server contract, so a room hosted on Android behaves exactly like one hosted by the Node server or the iOS app.

> **Important:** the APK in the repository root ([`DropFileHost-android-debug.apk`](../DropFileHost-android-debug.apk)) is built and unit-tested by the GitHub Actions workflow `.github/workflows/android-debug-build.yml` (copy in `android/ci/android-debug-build.yml`). It is **debug signed**, so it installs directly on any phone once "install unknown apps" is allowed — no Android Studio or SDK is needed on your computer. All builds use the pinned debug key in [`android/debug.keystore`](debug.keystore), so a newer APK installs over an older one in place.

---

## What is built?

- **`DropFileHost` Android app** (Kotlin, `android.app.Activity` + `WebView`, no AndroidX/AppCompat dependencies):
  - A full **HTTP/1.1 + WebSocket server** runs inside the app (`server/HttpServer.kt`): port 3000, falling back to 3001–3011 and then a random free port.
  - The dropFile web assets (`public/` at the repository root) are packaged into the APK as `assets/` at build time (`sourceSets["main"].assets.srcDirs("../../public")`) and served from `http://127.0.0.1:<port>/`. The phone itself shows the full dropFile web UI and opens directly on `/send` (create room).
  - The server implements the exact same contract as the Node server: `/api/health`, `/api/info`, room creation, `/public`, `/pair` (with 5-attempt lockout and new code), `/text`, `/files` (multipart with streaming disk uploads and chunked transfer support), `DELETE`, safe download/preview (HTML/SVG are never shown inline), security headers (CSP, nosniff, no-store, …) and bilingual error messages (English default, Persian on request).
  - Realtime **Socket.IO over WebSocket only** (`websocket` transport), because the web client in `public/js/core.js` connects with `transports: ['websocket']` and the Socket.IO browser script is vendored at `public/vendor/socket.io.min.js`.
  - A **foreground service** (`HostService`, type `dataSync`) keeps the server alive when the app goes to the background, with an ongoing notification that shows the port and a **"Stop hosting"** action. Pressing Home / switching apps keeps the server running in the background; pressing "Stop hosting" in the notification shuts it down and **Start hosting** in the app starts it again. On some phones (observed on MIUI 14 / Android 12) swiping the dropFile card away from Recents kills the app and stops hosting, so press Home instead of swiping it away.
  - Network addresses are refreshed every 3 seconds (Wi-Fi or hotspot being turned on/off); Android 16+ local-network permission (`ACCESS_LOCAL_NETWORK`) is declared alongside Wi-Fi/network state permissions.
  - The screen is kept awake while the app is visible and hosting.
  - The WebView routes download/preview/`target="_blank"` and external links to the system browser (`ACTION_VIEW`), uses the system document picker for uploads (multi-select supported), asks for camera access for live QR scanning on the local page, and opens popup windows.
  - **System back button:** while a room exists (waiting for the guest or already paired) Back opens a confirmation dialog, and confirming deletes/closes the room on the server and returns to the main "Create a shared room" screen. On the main screen (the `/send` setup page or `/` home) Back stops hosting and closes the app through the same explicit stop path as the notification's "Stop hosting" button, so the ongoing notification is removed too (`HostService.stop()` sends `ACTION_STOP`; `onDestroy` also calls `stopForeground(STOP_FOREGROUND_REMOVE)` and cancels the notification). The web UI exposes `window.__dropfileBack()` for this bridge (an open dialog or preview closes first; the page answers `handled` or `exit`) and `MainActivity.onBackPressed()` never walks WebView history into the `about:blank` loading entry.
  - **Host-app aware web UI:** Android appends `DropFileHostApp/Android` to the WebView user agent (iOS sets `applicationNameForUserAgent` to `Mobile/15E148 DropFileHostApp`), so the web UI knows it runs inside the app: "Back to home" on the room-ended screen and the header brand return to the app's first screen (`/send`) instead of the web home page.
  - Cleartext HTTP is disabled app-wide (`usesCleartextTraffic="false"`) with a network security config that allows it **only** for `127.0.0.1` / `localhost` (the embedded server). `allowBackup="false"`.
  - QR codes are generated on the device with ZXing core (`com.google.zxing:core:3.5.3`).
- **JVM unit tests** (`android/app/src/test/kotlin/`) that run the platform-independent core and the real socket server without an emulator.
- **Cloud build workflow** (`.github/workflows/android-debug-build.yml`, copy in `android/ci/android-debug-build.yml`) that runs the unit tests and builds the debug APK.

## Using the LocalSend source

The `localsend-main/` folder is kept untouched and was used as a reference:

- **Android platform setup** from `localsend-main/app/android/app/src/main/AndroidManifest.xml`: the foreground `dataSync` service for keeping file transfer alive in the background, `ACCESS_LOCAL_NETWORK`, `ACCESS_WIFI_STATE` / `ACCESS_NETWORK_STATE`, notification permission on Android 13+, and the modern SDK/permission layout.
- **The "Web Share" idea** from `localsend-main/packages/core/src/http/server/web.rs` and `app/lib/pages/web_share_page.dart` (the same idea the iOS host app follows): the phone runs a local server, hands out a QR/link, and other devices exchange files using only a browser.
- **Default port 3000 with dynamic fallback**, matching dropFile's launchers and `src/config.js`.

The LocalSend app itself is built on Flutter + Rust and uses its own protocol (LocalSend v2/v3). Because dropFile needs its own API, Socket.IO and web UI, a lightweight standalone Kotlin Android app was written instead of modifying that project. It builds with Gradle only and has **no external dependencies other than ZXing core** (no Flutter/Rust/AndroidX).

---

## Requirements

- **To install the prebuilt APK:** any phone with **Android 8.0 (API 26) or newer**. Nothing else.
- **To build locally:** JDK 17, Android SDK **platform 35** and **build-tools 35.0.0**, or Android Studio (Ladybug or newer). Gradle 8.11.1, Android Gradle Plugin 8.9.1 and Kotlin 2.1.20 are pinned by the project; the wrapper downloads Gradle automatically.
- Both devices on the same network: **shared Wi-Fi** or the **Android phone's hotspot**.

## Install the prebuilt APK (no tools needed)

1. Download [`DropFileHost-android-debug.apk`](../DropFileHost-android-debug.apk) (repository root), or from the **Actions** tab: workflow **Build dropFile Host (Android APK)** → artifact `DropFileHost-android-debug-apk`.
2. Copy the APK to the phone (USB, Google Drive, Telegram, …) and tap it. If Android asks, allow **"Install unknown apps"** for the file manager/browser you opened it with.
3. Alternatively, with USB debugging enabled: `adb install -r DropFileHost-android-debug.apk`.

## Build locally

### Android Studio

1. Open the `android/` folder in Android Studio (not the repository root).
2. Let Gradle sync; if asked for an SDK, install Android 15 (API 35) platform and build-tools 35.0.0.
3. Connect the phone with USB debugging on (or use an emulator; a real phone is needed for guests to reach it over the network) and press **Run**.

### Command line

```bash
cd android
# Point Gradle at your SDK if ANDROID_HOME is not set:
#   echo "sdk.dir=C:\\Users\\you\\AppData\\Local\\Android\\Sdk" > local.properties
./gradlew testDebugUnitTest assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

## Build without installing the SDK (GitHub Actions)

1. Push the project to GitHub. The workflow is already included at `.github/workflows/android-debug-build.yml` (copy in `android/ci/android-debug-build.yml`).
2. In the repository's **Actions** tab, run the workflow **Build dropFile Host (Android APK)** (`workflow_dispatch`). It runs on `ubuntu-latest` with JDK 17, executes the unit tests, assembles the debug APK and uploads `DropFileHost-android-debug.apk` as the artifact `DropFileHost-android-debug-apk`.
3. Download the APK from the run's artifacts and install it as described above.

---

## How to use

### Mode 1 — shared Wi-Fi (simplest)

1. Connect the Android phone and the other devices to the same Wi-Fi.
2. Open the dropFile app; the `/send` page appears. Enter a device name and press **"Create room & show QR"**.
3. The QR code, **room code** (8 characters) and **6-digit security code** appear on the phone.
4. The other device (computer/iPhone/another Android) scans the QR with its camera or opens `http://<phone-IP>:3000` in a browser → "Join a room" → enters the 6-digit security code.
5. From then on both sides can send/receive text and files, with preview and download available to both.

### Mode 2 — the Android phone shares its hotspot (no Wi-Fi)

1. On the phone: **Settings → Hotspot & tethering → Mobile hotspot → On**.
2. Open the app; within a few seconds the hotspot interface address (usually `192.168.43.x` or `192.168.x.x`) is detected and the QR is built with that address.
3. The other device connects to the phone's hotspot, scans the QR, or opens `http://<hotspot-IP>:3000` in its browser.
4. The rest is the same as Mode 1.

> Note: if you opened the app before turning on Wi-Fi/hotspot, wait a few seconds or close and recreate the room so the QR picks up the right network address. The waiting page shows the recommended room URL on one line (with a Copy link button) and the room code in large type under the QR.

### Important notes while hosting

- **Background hosting:** the server runs inside a `dataSync` foreground service and keeps running while the app is in the background (press Home or switch apps), shown by an ongoing notification. Press **"Stop hosting"** in the notification to stop it; the app then shows **"Hosting stopped"** with a **Start hosting** button. Swiping dropFile away from Recents closes the app and stops hosting on some phones (observed on a POCO X3 NFC, Android 12 / MIUI 14), so don't swipe it away while hosting. On **Android 15+**, `dataSync` foreground services are limited to **6 hours per 24 hours**; when that limit is reached Android stops the service and the notification disappears — reopen the app to host again. Some phone brands (Xiaomi/HyperOS, Huawei, Samsung, …) also have aggressive battery savers; allow dropFile to run in the background / disable battery optimization for it if guests get disconnected.
- **Live QR scanning in guests' browsers** only works on HTTPS/localhost, like the Node version; on plain HTTP guests should use the **phone's main camera** (OS QR scanner) or the **"Take a photo of the QR"** button. (On the host phone itself the page is served from `127.0.0.1`, so live scanning is available there too, using the camera permission.)
- **Downloads/previews on the host phone:** download links, `target="_blank"` previews and external links open in the phone's default browser via `ACTION_VIEW` (`http://127.0.0.1:<port>/...` is reachable in the browser while the app is hosting) and the file is saved/shared by the browser. Uploads use the system file picker.
- **Room storage:** uploaded files live in the app's private storage (`filesDir/dropFile/uploads`) and are deleted when the room closes, expires, or the next time hosting starts (temp files under `filesDir/dropFile/tmp` are cleaned on every start).
- **Closing the room:** either side can press "End room"; files are deleted and both sides are notified.
- **Security** matches the Node version: unguessable 8-character room code, 6-digit security code locked for 2 minutes after 5 attempts, 192-bit tokens stored as SHA-256 hashes, safe previews (HTML/SVG download-only), CSP/nosniff/no-store. Like the Node version it has **no end-to-end encryption** and is meant for trusted networks.

---

## Folder structure

```text
android/
├─ README.md                        This English guide
├─ README.fa.md                     Persian guide
├─ ci/android-debug-build.yml       Copy of the GitHub Actions workflow (tests + debug APK)
├─ settings.gradle.kts / build.gradle.kts / gradle.properties
├─ gradlew / gradlew.bat / gradle/wrapper/   Gradle 8.11.1 wrapper
└─ app/
   ├─ build.gradle.kts              AGP 8.9.1, Kotlin 2.1.20, ZXing core, JUnit 4, assets from ../../public
   └─ src/
      ├─ main/
      │  ├─ AndroidManifest.xml     Permissions, network security config, MainActivity, HostService (dataSync)
      │  ├─ res/                    Strings (English), colors, theme, card/scrim/notification drawables, launcher icons
      │  └─ java/app/dropfile/host/
      │     ├─ DropFileApplication.kt   Process-wide HostController owner
      │     ├─ MainActivity.kt          WebView UI, loading/error/stopped overlays, file picker, camera, downloads
      │     ├─ HostController.kt        Server lifecycle, LAN addresses, AssetWebRoot, listener notifications
      │     ├─ HostService.kt           Foreground service + notification with "Stop hosting" action
      │     ├─ QRCodeGenerator.kt       QR generation with ZXing (data URL)
      │     ├─ core/                    Platform-independent Kotlin/JVM logic (mirrors the iOS Core)
      │     │  ├─ Models.kt             Room/participant/item models, DropFileException
      │     │  ├─ Util.kt               Room code/token, SHA-256/SHA-1, Base64, name sanitizing, file types
      │     │  ├─ Messages.kt           Bilingual server messages (English/Persian)
      │     │  ├─ Json.kt               Small dependency-free JSON encoder/decoder
      │     │  ├─ HttpTypes.kt          HTTP request/response, security headers, header/target helpers
      │     │  ├─ Multipart.kt          Streaming multipart parser (large uploads without buffering)
      │     │  ├─ SocketIO.kt           WebSocket frames + Engine.IO v4 / Socket.IO v5
      │     │  ├─ RoomStore.kt          Two-way room model, pairing, lockout, DTOs
      │     │  └─ Engine.kt             API routes, web asset serving, realtime events, janitor
      │     └─ server/
      │        ├─ HttpServer.kt         Blocking TCP/HTTP/WebSocket server (ServerSocket + threads)
      │        └─ NetworkInfo.kt        Wi-Fi/hotspot IP detection with NetworkInterface, scoring
      └─ test/kotlin/app/dropfile/host/
         ├─ core/TestSupport.kt, CoreBasicsTest.kt, EngineRoomTest.kt, EngineFilesTest.kt
         └─ server/HttpServerTest.kt    Real-socket HTTP/keep-alive/chunked upload/WebSocket tests
```

### Intentional differences from the Node version

- The server supports only WebSocket for Socket.IO (no long-polling); the web client in `public/js/core.js` connects with `transports: ['websocket']`, which also works with the Node server and passes its E2E tests.
- The web app is packaged from `public/` into the APK's `assets/` folder at build time (`sourceSets["main"].assets.srcDirs("../../public")`), so any change to the web UI is automatically included in the Android app (no manual copies).
- Instead of `node server.js`, the server core is rewritten in Kotlin; error messages and default names are bilingual exactly like `src/messages.js` (English default, Persian on request). The hosted web UI also follows the web defaults: English UI and dark theme.
- The server core, multipart parser and Socket.IO framing use only the Kotlin standard library and the JDK (no `org.json`), which keeps them testable on a plain JVM.

---

## Tests and validation

From the `android/` folder (needs the Android SDK; the workflow does this automatically):

```bash
./gradlew testDebugUnitTest     # JVM unit tests, no device/emulator needed
./gradlew assembleDebug         # debug APK
```

The tests under `app/src/test/kotlin/` cover the same scenarios as `tests/api.test.js` and the iOS core tests:

- **CoreBasicsTest** — SHA-256/SHA-1 hashing, WebSocket accept key, random room/token/pairing codes (Persian digits and punctuation included), name and file-name sanitizing (UTF-8, Windows paths, long names), file type detection and preview safety (HTML/SVG never previewable), `Content-Disposition` UTF-8 encoding, MIME types, request target/boundary parsing, bilingual messages and number formatting, WebSocket frame masking/decode, Engine.IO/Socket.IO packets, multipart parser (Persian names, size/count errors), JSON round-trip.
- **EngineRoomTest** — health/info/static assets/SPA fallback/path traversal, security headers, room creation (LAN vs localhost `joinUrl`, QR data URL, localized default names), public join info and secret hiding, auth (bearer, query token, legacy header rejected), `NOT_PAIRED`, wrong code/lockout/regenerate/new code, `ALREADY_PAIRED`, permission checks, Socket.IO connect/snapshot/unauthorized errors, `room:paired`, `peer:presence`, two-way text, `item:new`, bad JSON and disconnect presence.
- **EngineFilesTest** — upload before pairing rejected, multipart uploads from both sides (UTF-8 file names, categories, HTML preview refused), per-role download URLs, download headers and bytes, text preview inline, `NO_FILE`, room close deleting files and notifying/closing sockets, expiry via the janitor, server ping and silent-socket timeout.
- **HttpServerTest** — the real socket server end-to-end: static files, `HEAD`, health, room/pair/text over HTTP, chunked multipart upload, download/preview, keep-alive on one connection, pre-read 413 `BODY_TOO_LARGE`, 413 `FILE_TOO_LARGE` from the multipart parser, WebSocket handshake/Engine.IO open/connect ack/`room:snapshot`/ping-pong/close.
- **MainActivityLaunchTest** (Robolectric) — launches the real `MainActivity` through its lifecycle, the real `HostService` (foreground notification + embedded server + `/api/health` HTTP check) and the back-button bridge (Back calls `window.__dropfileBack()`; a `handled` answer keeps the app open, an `exit` answer finishes the activity), each on simulated **Android 13 (API 33)** and **Android 15 (API 35)** devices, so launch/back regressions on other phones are caught in CI without an emulator.

**Validation status (version 1.0.4):** all **16 tests pass** — the 10 core/server tests above plus 6 Robolectric runs (activity lifecycle, foreground service/embedded server and back-button bridge on API 33 and API 35) — and the workflow builds the **debug-signed `DropFileHost-android-debug.apk` (versionName 1.0.4, versionCode 5)** on GitHub Actions (`ubuntu-latest`, JDK 17, Android platform 35). The APK embeds all 28 files from `public/`, the Kotlin core/server classes, ZXing core and the launcher icons (regenerated from the new logo set). The browser e2e suite also covers the frosted-glass capsule header on a fully transparent header strip (theme toggle left, dropFile + network status in the center capsule, language toggle right, no logo), the waiting-page layout (room code under the QR, complete URL on one line, copy button below the URL on mobile, concise security-code card, no "Other network links" section), the removed top accent bar on the "Create a shared room" card, the full back-button flow (waiting room, paired room, main screen) and the host-app "Back to home" routing to `/send`. The version 1.0 APK has also been installed and run on a physical **POCO X3 NFC (Android 12 / MIUI 14)**: the embedded server came up on port 3000, a PC browser guest paired with the room, sent Persian text and a file which appeared in the phone UI with working download/preview URLs, the foreground-service notification (with **Stop hosting**) stayed up, and hosting survived the app going to the background. The **Stop hosting** action was also verified on the phone (server unreachable, notification removed, app showing **Hosting stopped**) and **Start hosting** brought the server and notification back. (The in-browser camera QR scan and the system file picker on the phone were not exercised in that check.) Versions 1.0.1 (startup guards), 1.0.2 (readable waiting page + back button), 1.0.3 (frosted-glass header + simplified waiting page) and 1.0.4 (transparent header strip, notification cleanup on exit, new logo, host-app "Back to home") were built and tested in CI, but not re-installed on a physical phone because none was connected at build time.

---

## Troubleshooting

| Problem | Solution |
| --- | --- |
| The phone refuses to install the APK | Allow **"Install unknown apps"** for the app you opened the APK with (Settings → Apps → Special app access → Install unknown apps). If Android reports a signature conflict (e.g. an APK from an older build signed with another debug key is installed), uninstall the old dropFile once — builds from this repository share the same pinned debug key, so later updates install over the top. |
| Samsung One UI (or another phone) shows **"dropFile closed because this app has a bug"** / the app closes right after launch | Check **Settings → Apps → dropFile**: the version must be **1.0.1** (or newer). The first 1.0 build (2,263,666 bytes) crashed while loading the first page (a regex rejected by Android's regex engine) — that is fixed in 1.0.1; send the current APK from the repository root. If 1.0.1 still fails, the app now shows a readable message when the system WebView is missing/disabled ("Android System WebView is missing or disabled…" plus **Details**): enable or update **Android System WebView** (or Chrome) in the Play Store, and send the Details text (or `adb logcat -b crash`) so it can be fixed. |
| Guests cannot open the page | Make sure both devices are on the same network (or the guest is connected to the phone's hotspot) and the phone's firewall/VPN is not blocking port 3000. Ask the guest to use the room URL shown on the waiting page (or scan the QR); if the address is wrong, turn off VPN and create the room again. |
| The waiting page says "No local network address found" | The phone is not connected to Wi-Fi/hotspot; connect, close the room and create it again. |
| Guests disconnect when the app is in the background | Some phone brands kill background services aggressively. Allow dropFile to run in the background / disable battery optimization (Settings → Apps → dropFile → Battery → Unrestricted), and keep the ongoing notification. On Android 15+ hosting stops automatically after 6 hours of `dataSync` foreground service per day. |
| Hosting stopped by itself and the notification is gone | The Android 15+ 6-hour foreground-service limit, or the "Stop hosting" action was pressed. Open the app again and it starts hosting. |
| "Open camera and scan QR" is missing in a guest's browser | Live scanning in the browser is only on HTTPS/localhost; the guest should use the main camera or "Take a photo of the QR". |
| Live QR scanning on the host phone does nothing | Deny nothing: allow Camera when the app asks (Settings → Apps → dropFile → Permissions → Camera), then press "Open camera and scan QR" again. |
| Downloads on the host phone do not work | Links open in the default browser; if there is no browser or it cannot reach `127.0.0.1:3000`, install/update a browser or use Preview. |
| QR shows the wrong address (VPN, virtual adapter) | The app prefers Wi-Fi/hotspot addresses and skips cellular/virtual interfaces; disable VPN (and virtual adapters), then close and recreate the room so the QR and URL use the right address. |
| The app shows a load error | Press **Retry**; if the server could not start, press **Start hosting** again. |

---

## Limitations

- **Debug signed:** the APK is signed with the project's debug key (`android/debug.keystore`, the standard `android`/`androiddebugkey` debug credentials, checked in on purpose so CI builds keep a stable signature); it is fine for personal use/sideloading but not for Play Store publishing (a release keystore would be needed for that, and the Gradle project is ready for it).
- **Android 15+ foreground-service limit:** hosting in the background is a `dataSync` service limited to 6 hours per 24 hours; for long sessions keep the app open (the screen stays awake while hosting).
- Local HTTP only (no built-in TLS); no end-to-end encryption, meant for trusted networks.
- Without Wi-Fi or hotspot the phone gets no reachable IP for guests (mobile data alone is not enough).
- If ports 3000–3011 are all taken, a random port is chosen, and every address/QR is built with that port.
- APK/EXE and large files follow the same Node limits (2 GB per file, 10 files per send, 1000 items per room); enough free storage must be available to the app.
