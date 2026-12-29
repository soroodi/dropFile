# dropFile Host for iOS — میزبان dropFile روی آیفون

<p align="center">
  <strong>فارسی</strong> · <a href="#english">English</a>
</p>

این پوشه یک اپ بومی **iOS (SwiftUI)** است که همان برنامه dropFile را درون خود آیفون اجرا می‌کند: آیفون میزبان می‌شود، یک اتاق مشترک می‌سازد (QR + کد اتاق + کد امنیتی ۶ رقمی) و **سایر دستگاه‌ها فقط با مرورگر** (آیفون دیگر، اندروید، ویندوز، مک، لینوکس) از طریق وای‌فای مشترک یا **هات‌اسپات شخصی آیفون** به اتاق وصل می‌شوند. متن و فایل در هر دو جهت رد و بدل می‌شود، پیش‌نمایش/دانلود/کپی دارد و رابط کاربری دو زبانه (فارسی/انگلیسی) و بدون زوم موبایل است.

> **نکته مهم:** ساخت و نصب اپ iOS به macOS + Xcode (یا یک macOS ابری) نیاز دارد؛ روی ویندوز نمی‌توان اپ iOS را کامپایل یا امضا کرد. کد این پوشه آماده است، اما در این محیط ویندوزی با Xcode build نشده و روی آیفون واقعی تست نشده است؛ بخش [تست‌ها](#تستها) توضیح می‌دهد چه بخشی واقعاً کامپایل و اجرا شده است. اگر Xcode خطایی داد، پیام آن را بفرست تا سریع اصلاح شود.

---

## چه چیزی ساخته شده است؟

- **اپ `DropFileHost`** با SwiftUI + `WKWebView`:
  - یک سرور HTTP/1.1 + WebSocket کامل با `Network.framework` درون اپ اجرا می‌شود (پورت ۳۰۰۰ و در صورت اشغال بودن ۳۰۰۱ تا ۳۰۱۱ و سپس پورت تصادفی).
  - همان فایل‌های وب dropFile (`public/`) هنگام build داخل اپ کپی می‌شوند و از `http://127.0.0.1:3000/` سرو می‌شوند؛ بنابراین **خود آیفون هم همان رابط وب کامل dropFile را می‌بیند** و مستقیم روی صفحه `/send` (ساخت اتاق) باز می‌شود.
  - سرور دقیقاً همان قرارداد سرور Node را پیاده می‌کند: `/api/health`، `/api/info`، ساخت اتاق، `/public`، `/pair` (با قفل ۵ تلاش و کد جدید)، `/text`، `/files` (multipart با آپلود جریانی روی دیسک)، `DELETE`، دانلود/پیش‌نمایش امن (HTML/SVG هرگز inline نمی‌شوند)، هدرهای امنیتی (CSP، nosniff، no-store و…) و پیام‌های خطای دوزبانه.
  - لایه لحظه‌ای **Socket.IO (فقط روی transport وب‌سوکت)** پیاده شده و کلاینت وب هم در `public/js/core.js` روی `transports: ['websocket']` تنظیم شده تا هم با سرور Node و هم با سرور Swift کار کند. اسکریپت کلاینت Socket.IO به‌صورت محلی در `public/vendor/socket.io.min.js` قرار دارد (`index.html` آن را از `/vendor/socket.io.min.js` می‌خواند) تا اپ iOS نیازی به مسیر ویژه `/socket.io/socket.io.js` سرور Node نداشته باشد.
  - صفحه روشن می‌ماند (`isIdleTimerDisabled`) و IP‌های شبکه هر ۳ ثانیه به‌روز می‌شوند (روشن/خاموش شدن وای‌فای یا هات‌اسپات).
  - درخواست مجوز Local Network، تبلیغ سرویس Bonjour (`_dropfile._tcp`)، مجوز دوربین برای اسکن زنده QR روی خود میزبان، و باز کردن لینک‌های دانلود/پیش‌نمایش `target="_blank"` در Safari همان دستگاه.
- **تست‌های هسته** (`ios/tests/`) که همان منطق مشترک را بدون UIKit اجرا می‌کنند.
- **گردش‌کار build ابری** (`ios/ci/ios-unsigned-build.yml`) برای کسانی که مک ندارند.

## استفاده از سورس LocalSend

پوشه `localsend-main/` دست‌نخورده باقی مانده و به‌عنوان مرجع استفاده شد:

- **تنظیمات پلتفرم iOS** از `localsend-main/app/ios/Runner/Info.plist` و entitlements: `NSLocalNetworkUsageDescription`، `NSBonjourServices`، `ITSAppUsesNonExemptEncryption = false`، `UIApplicationSupportsIndirectInputEvents` و الگوی محلی بودن اپ.
- **ایده «Web Share»** از `localsend-main/packages/core/src/http/server/web.rs` و `app/lib/pages/web_share_page.dart`: گوشی یک سرور محلی اجرا می‌کند، QR/لینک می‌دهد و دستگاه‌های دیگر فقط با مرورگر فایل جابه‌جا می‌کنند.
- **پورت پیش‌فرض ۳۰۰۰ با انتخاب پویا** مطابق لانچرها و `src/config.js` خود dropFile.

خود اپ LocalSend روی Flutter + Rust (`flutter_rust_bridge`) است و پروتکل مخصوص خودش (LocalSend v2/v3) را دارد؛ چون dropFile به API و Socket.IO و رابط وب خودش نیاز دارد، به‌جای دست‌زدن به آن پروژه بزرگ (که build آن هم به Flutter + Rust + Xcode نیاز دارد)، اپ iOS مستقل و سبک SwiftUI نوشته شد که فقط با Xcode ساخته می‌شود و **هیچ وابستگی بیرونی (CocoaPods/SPM/Flutter/Rust) ندارد**.

---

## پیش‌نیازها

- **مک با Xcode 15 یا جدیدتر** (macOS 13+). (یا مسیر ابری بدون مک در بخش بعد)
- **آیفون با iOS 16 یا جدیدتر** و کابل USB (یا Pair over Wi-Fi در Xcode).
- یک **Apple ID** برای امضای اپ (رایگان: اپ بعد از ۷ روز منقضی می‌شود؛ حساب Developer پولی: ۱ سال). برای نصب روی خود گوشی نیازی به App Store نیست.
- هر دو دستگاه روی یک شبکه: **وای‌فای مشترک** یا **هات‌اسپات شخصی آیفون**.

## ساخت و نصب با Xcode (روش اصلی)

1. پروژه را باز کن:
   ```bash
   open ios/DropFileHost/DropFileHost.xcodeproj
   ```
2. در Xcode از نوار کنار، پروژه **DropFileHost** → target **DropFileHost** → تب **Signing & Capabilities**:
   - تیک **Automatically manage signing** را بزن.
   - **Team** را روی Apple ID خودت بگذار (Add Account… اگر نیست).
   - **Bundle Identifier** را اگر لازم بود یکتا کن (پیش‌فرض `app.dropfile.host`؛ مثلاً `com.yourname.dropfile`).
3. آیفون را با کابل وصل کن، روی گوشی Trust را بزن، و در Xcode بالای پنجره دستگاه **DropFileHost** را انتخاب کن (شبیه‌ساز هم کار می‌کند، ولی آیفون واقعی برای شبکه لازم است).
4. دکمه **Run (⌘R)** را بزن. بار اول Xcode می‌سازد و روی گوشی نصب می‌کند (`Copy Web Assets` به‌صورت خودکار فایل‌های `public/` را داخل bundle کپی می‌کند).
5. اگر iOS گفت Unverified Developer: **Settings → General → VPN & Device Management → Developer App** را باز کن و Trust بزن.
6. بار اول اجرا: اجازه **Local Network** را بده (و اگر اسکن زنده QR روی خود آیفون می‌خواهی، اجازه Camera). اپ مستقیم صفحه «ساخت اتاق مشترک» dropFile را نشان می‌دهد.

## ساخت بدون مک (GitHub Actions + Sideloadly)

اگر مک نداری:

1. کل پروژه را در یک ریپازیتوری GitHub قرار بده و فایل `ios/ci/ios-unsigned-build.yml` را به `.github/workflows/ios-unsigned-build.yml` کپی کن.
2. در تب **Actions** ریپو، ورک‌فلو **Build dropFile Host (unsigned iOS app)** را اجرا کن (workflow_dispatch). یک مک ابری رایگان آن را می‌سازد و فایل `DropFileHost-unsigned.ipa` را به‌عنوان artifact می‌دهد.
3. فایل `.ipa` را دانلود کن و با **[Sideloadly](https://sideloadly.io/)** (نسخه ویندوز هم دارد) یا **AltStore** با Apple ID خودت روی آیفون نصب کن. (نسخه رایگان Apple ID = ۷ روز اعتبار؛ با حساب پولی ۱ سال.)
4. یا همین پروژه را در Xcode روی یک مک اجاره‌ای/ابری (مثلاً Codemagic) باز و Run کن.

---

## طرز استفاده

### حالت ۱ — وای‌فای مشترک (ساده‌ترین)

1. آیفون و دستگاه‌های دیگر را به یک وای‌فای وصل کن.
2. اپ dropFile را باز کن؛ صفحه `/send` می‌آید. نام دستگاه را بنویس و **«ساخت اتاق و نمایش QR»** را بزن.
3. QR، **کد اتاق** (۸ کاراکتری) و **کد امنیتی ۶ رقمی** روی صفحه آیفون می‌آید.
4. دستگاه دیگر (اندروید/کامپیوتر/آیفون دیگر) با دوربینش QR را اسکن می‌کند یا آدرس `http://<IP-آیفون>:3000` را در مرورگر باز می‌کند → «پیوستن به اتاق» → کد امنیتی ۶ رقمی را وارد می‌کند.
5. از این لحظه هر دو طرف می‌توانند متن و فایل بفرستند/دریافت کنند؛ پیش‌نمایش و دانلود هم برای هر دو باز است.

### حالت ۲ — آیفون هات‌اسپات می‌دهد (بدون وای‌فای)

1. در آیفون: **Settings → Personal Hotspot → Allow Others to Join** را روشن کن.
2. اپ را باز کن؛ حداکثر تا ۳ ثانیه بعد IP هات‌اسپات (`172.20.10.1`) شناسایی می‌شود و QR با همان آدرس ساخته می‌شود.
3. دستگاه دیگر به هات‌اسپات آیفون وصل شود، QR را اسکن کند یا `http://172.20.10.1:3000` را در مرورگرش باز کند.
4. بقیه مراحل مثل حالت ۱ است.

> نکته: اگر اپ را قبل از روشن‌کردن وای‌فای/هات‌اسپات باز کرده‌ای، چند ثانیه صبر کن یا اتاق را ببند و دوباره بساز تا QR آدرس درست شبکه را بگیرد. دکمه «لینک‌های دیگر شبکه» در صفحه انتظار همه آدرس‌های فعلی آیفون را نشان می‌دهد.

### نکات مهم حین میزبانی

- **اپ باید در پیش‌زمینه بماند و صفحه روشن باشد.** iOS اجازه اجرای سرور در پس‌زمینه را نمی‌دهد؛ اپ تا وقتی باز است از خوابیدن صفحه جلوگیری می‌کند (`isIdleTimerDisabled`). اگر اپ را ببندی یا گوشی را قفل کنی، سرور معلق می‌شود و مهمان‌ها قطع می‌شوند (پس از برگشت، مهمان‌ها صفحه را رفرش کنند).
- **اسکن زنده QR در مرورگر مهمان‌ها** مثل نسخه Node فقط روی HTTPS/localhost ممکن است؛ روی HTTP معمولی مهمان از **دوربین اصلی گوشی** (اسکن QR) یا دکمه **«عکس گرفتن از QR»** استفاده کند. (روی خود آیفون میزبان چون صفحه از `127.0.0.1` باز می‌شود، اسکن زنده هم فعال است.)
- **دانلود/پیش‌نمایش روی خود آیفون**: لینک‌های دانلود و `target="_blank"` در Safari همان دستگاه باز می‌شوند (`127.0.0.1:3000` در Safari هم در دسترس است) و در Files ذخیره می‌شوند. فایل‌های آپلودی از مهمان‌ها در sandbox اپ (`Application Support/dropFile/uploads`) ذخیره و با بستن اتاق یا اجرای بعدی پاک می‌شوند.
- **بستن اتاق:** هر دو طرف با «پایان اتاق» می‌توانند اتاق را ببندند؛ فایل‌ها حذف و هر دو مطلع می‌شوند.
- **امنیت** مثل نسخه Node است: کد اتاق ۸ کاراکتری غیرقابل‌حدس، کد امنیتی ۶ رقمی با قفل ۲ دقیقه‌ای پس از ۵ تلاش، توکن ۱۹۲ بیتی با ذخیره هش SHA-256، پیش‌نمایش امن (HTML/SVG فقط دانلود)، CSP/nosniff/no-store. مثل نسخه Node **رمزنگاری سرتاسری ندارد** و برای شبکه‌های مورد اعتماد ساخته شده است.

---

## ساختار پوشه

```text
ios/
├─ README.md                        همین راهنما
├─ ci/ios-unsigned-build.yml        ورک‌فلو GitHub Actions برای ساخت .ipa بدون مک
├─ tests/                           تست‌های هسته (Foundation-only)
│  ├─ run-core-tests.sh             swiftc Core/*.swift tests/*.swift && اجرا
│  ├─ main.swift / support.swift
│  ├─ test_basics.swift             هش‌ها، ابزارها، پیام‌ها، WebSocket/Socket.IO، multipart
│  ├─ test_engine_room.swift        health/static/ساخت اتاق/احراز/قفل/سوکت/متن
│  └─ test_engine_files.swift       آپلود دوطرفه/دانلود/پیش‌نمایش/بستن/انقضا/ضربان
└─ DropFileHost/
   ├─ DropFileHost.xcodeproj/        پروژه Xcode + shared scheme
   └─ DropFileHost/
      ├─ DropFileHostApp.swift       نقطه ورود SwiftUI
      ├─ HostView.swift             نمای اصلی + overlay خطا/بارگذاری
      ├─ HostController.swift       مدیریت چرخه عمر سرور، آدرس‌ها، صفحه روشن
      ├─ WebView.swift              WKWebView + مسیر دانلود/تب جدید به Safari + مجوز دوربین
      ├─ QRCodeGenerator.swift      تولید QR با CoreImage (data URL)
      ├─ Info.plist                 مجوز Local Network/Bonjour/دوربین، ATS محلی
      ├─ Assets.xcassets/           آیکون اپ و رنگ Accent
      ├─ Core/                      منطق مشترک و قابل تست (فقط Foundation)
      │  ├─ Util.swift              کد اتاق/توکن، SHA-256/SHA-1، پاک‌سازی نام، انواع فایل
      │  ├─ Messages.swift          پیام‌های دوزبانه سرور (فارسی/انگلیسی)
      │  ├─ Models.swift            مدل اتاق/شرکت‌کننده/آیتم
      │  ├─ RoomStore.swift         مدل دوطرفه اتاق، جفت‌سازی، قفل، DTOها
      │  ├─ HTTPTypes.swift         درخواست/پاسخ HTTP، هدرهای امنیتی
      │  ├─ MultipartParser.swift   پارسر جریانی multipart (آپلود بزرگ بدون مصرف حافظه)
      │  ├─ SocketIOProtocol.swift  فریم WebSocket + Engine.IO v4 / Socket.IO v5
      │  └─ DropFileEngine.swift     مسیرهای API، سرو فایل‌های وب، رویدادهای لحظه‌ای
      └─ Server/
         ├─ HTTPServer.swift        سرور TCP/HTTP/WS با Network.framework
         └─ NetworkInfo.swift       شناسایی IP‌های وای‌فای/هات‌اسپات با getifaddrs
```

### تفاوت‌های عمدی با نسخه Node

- سرور فقط WebSocket را برای Socket.IO پشتیبانی می‌کند (بدون long-polling)؛ کلاینت وب در `public/js/core.js` با `transports: ['websocket']` وصل می‌شود که با نسخه Node هم سازگار است و تست‌های E2E آن پاس می‌شوند.
- `public/` هنگام build توسط فاز **Copy Web Assets** از `../../public` داخل bundle کپی می‌شود؛ پس هر تغییری در رابط وب پروژه به‌طور خودکار در اپ iOS هم اعمال می‌شود (نیازی به کپی دستی نیست).
- به‌جای `node server.js`، هسته سرور در Swift بازنویسی شده و پیام‌های خطا/نام‌های پیش‌فرض دقیقاً مطابق `src/messages.js` دوزبانه هستند.

---

## تست‌ها

روی مک/لینوکس (یا ویندوز با نصب Swift toolchain و Git Bash):

```bash
sh ios/tests/run-core-tests.sh
```

این اسکریپت همه فایل‌های `Core/` را با فایل‌های `ios/tests/` کامپایل و اجرا می‌کند و همان سناریوهای `tests/api.test.js` را پوشش می‌دهد: هش‌ها، کد اتاق/کد امنیتی، پاک‌سازی نام فایل، تشخیص نوع فایل، پیام‌های دوزبانه، فریم WebSocket و بسته‌های Engine.IO/Socket.IO، پارسر multipart (شامل نام فارسی و خطاهای حجم/تعداد)، ساخت اتاق، احراز هویت، `NOT_PAIRED`، کد اشتباه/قفل/کد جدید، `ALREADY_PAIRED`، سوکت‌ها (snapshot، `room:paired`، `peer:presence`، `item:new`، `room:closed`)، ارسال متن و فایل در هر دو جهت، دانلود/پیش‌نمایش و رد HTML، بستن اتاق و حذف فایل‌ها، انقضای اتاق با Janitor و ضربان سوکت.

**وضعیت اعتبارسنجی در این تغییر:** کد `Core/` با کامپایلر Swift 6.4 (روی Linux از طریق اجراکننده آنلاین Paiza، چون نصب Swift روی این ویندوز عملی نشد) کامپایل و تست شد: **۲۲۶ بررسی پاس شد** (۱۰۹ بررسی پایه با جدول‌های کامل پیام‌ها/انواع فایل + ۷۷ بررسی موتور اتاق + ۴۰ بررسی فایل‌ها/چرخه عمر). در دو دسته موتور، برای جا شدن در محدودیت حجم/زمان اجراکننده آنلاین، جدول‌های سنگین `Messages`/`fileTypes` خلاصه شده بودند؛ نسخه کامل همان جدول‌ها در دسته پایه تست شد. فایل `Server/HTTPServer.swift` هم با استاب‌های `Network.framework` روی همان کامپایلر با موفقیت type-check شد (و یک باگ واقعی آن — `result.done` به‌جای `chunks.done` — همان‌جا پیدا و اصلاح شد). فایل‌های `WebView.swift`، `HostView.swift`، `HostController.swift`، `QRCodeGenerator.swift`، `NetworkInfo.swift` و `DropFileHostApp.swift` فقط به‌صورت دستی/ساختاری بازبینی شده‌اند و **هنوز با Xcode build نشده‌اند**. لطفاً اولین build را در Xcode انجام بده و هر خطای کامپایلر را بفرست تا سریع اصلاح شود.

---

## عیب‌یابی

| مشکل | راه‌حل |
| --- | --- |
| Xcode: «Signing for DropFileHost requires a development team» | در Signing & Capabilities یک Team (Apple ID) انتخاب کن و اگر لازم بود Bundle Identifier را یکتا کن. |
| گوشی اپ را باز نمی‌کند / Untrusted Developer | Settings → General → VPN & Device Management → Developer App → Trust. |
| مهمان‌ها صفحه را باز نمی‌کنند | مطمئن شو هر دو روی یک شبکه‌اند (یا مهمان به هات‌اسپات آیفون وصل است) و اجازه Local Network به اپ داده شده (Settings → Privacy & Security → Local Network). یک بار اپ را ببند و باز کن. |
| در صفحه انتظار پیام «آدرس شبکه محلی پیدا نشد» | آیفون به وای‌فای/هات‌اسپات وصل نیست یا اجازه Local Network داده نشده؛ وصل شو، اتاق را ببند و دوباره بساز. |
| اپ بعد از قفل‌کردن گوشی یا رفتن به پس‌زمینه قطع می‌شود | محدودیت iOS است؛ اپ را در پیش‌زمینه نگه دار (صفحه روشن می‌ماند). بعد از برگشت، مهمان‌ها صفحه را رفرش کنند. |
| دکمه «باز کردن دوربین و اسکن QR» در مرورگر مهمان نیست | اسکن زنده در مرورگر فقط روی HTTPS/localhost است؛ مهمان از دوربین اصلی یا «عکس گرفتن از QR» استفاده کند. |
| دانلود روی آیفون کار نمی‌کند | لینک دانلود باید در Safari باز شود (اپ این کار را خودکار انجام می‌دهد)؛ اگر Safari هم مشکل داشت، پیش‌نمایش را ببین. |
| لینک `http://127.0.0.1:3000` در Safari باز نمی‌شود | یعنی سرور/اپ دیگر در حال اجرا نیست؛ اپ dropFile را دوباره باز کن. |
| اپ بعد از ۷ روز باز نمی‌شود | با Apple ID رایگان، امضای اپ ۷ روزه است؛ در Xcode دوباره Run کن (یا حساب Developer پولی بگیر). |

---

## محدودیت‌ها

- سرور فقط تا وقتی اپ **در پیش‌زمینه** است کار می‌کند (محدودیت iOS؛ LocalSend هم همین وضع را دارد).
- فقط HTTP محلی (بدون TLS داخلی)؛ رمزنگاری سرتاسری ندارد و برای شبکه‌های مورد اعتماد است.
- بدون وای‌فای یا هات‌اسپات، آیفون IP قابل‌دسترس برای مهمان‌ها نمی‌گیرد (شبکه سلولی کافی نیست).
- اگر ظرفیت پورت‌های ۳۰۰۰–۳۰۱۱ پر باشد، پورت تصادفی انتخاب می‌شود ولی همه آدرس‌ها/QR با همان پورت ساخته می‌شوند.
- APK/EXE و فایل‌های حجیم طبق همان محدودیت‌های نسخه Node (۲ گیگ هر فایل، ۱۰ فایل در هر ارسال، ۱۰۰۰ آیتم در اتاق) پشتیبانی می‌شوند؛ فضای ذخیره‌سازی در دسترس اپ باید کافی باشد.

---

<a id="english"></a>
## English (summary)

`ios/DropFileHost` is a native **SwiftUI iOS app** that turns an iPhone into the dropFile host:

- It embeds a small **HTTP/1.1 + WebSocket server** (Network.framework, port 3000 with automatic fallback) that implements the same REST API, security headers, bilingual error messages, upload limits and Socket.IO (websocket-only) realtime events as the Node server (`src/app.js` + `src/store.js`), and serves the dropFile web app (`public/`, copied into the bundle by the *Copy Web Assets* build phase).
- The app shows the locally hosted UI in a `WKWebView` (starting at `/send`); the iPhone itself is the room host, and any other device joins from its browser over shared Wi-Fi or the iPhone's **Personal Hotspot** (`172.20.10.1`). The screen is kept awake while hosting; iOS suspends the server when the app goes to the background.
- **Build:** open `ios/DropFileHost/DropFileHost.xcodeproj` in Xcode 15+, pick your team and a unique bundle id in *Signing & Capabilities*, then Run (⌘R) on an iPhone with iOS 16+. Without a Mac, copy `ios/ci/ios-unsigned-build.yml` into `.github/workflows/`, run the workflow on GitHub's macOS runner, download the unsigned `.ipa` artifact and install it with Sideloadly/AltStore (free Apple ID = 7-day expiry).
- **LocalSend source usage:** `localsend-main/` is kept untouched as a reference. Its iOS platform settings (Local Network permission, Bonjour service, encryption flag, indirect input events) and its *Web Share* model (phone runs a local server, other devices use a browser via QR) inspired this app. The LocalSend Flutter + Rust code itself is not embedded, because dropFile needs its own protocol/web UI and a dependency-free Xcode project.
- **Tests:** `sh ios/tests/run-core-tests.sh` compiles and runs the Foundation-only core (hashing, utils, messages, WebSocket/Socket.IO codec, multipart parser, full room/pairing/socket/file lifecycle). The core (226 checks: 109 basics + 77 engine room + 40 engine files) was compiled and tested with a Swift 6.4 toolchain through an online runner, and `HTTPServer.swift` was type-checked against Network.framework stubs (which caught a real bug, now fixed). The SwiftUI/WebKit/UIKit/NetworkInfo files have not yet been built in Xcode or run on a physical iPhone — please report any Xcode build error.
- **Limitations:** foreground only, plain local HTTP (no E2E encryption), guest live camera scanning only on HTTPS/localhost (use the main camera or photo capture), free provisioning expires after 7 days.
