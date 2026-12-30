// Bilingual (English / Persian) UI dictionary and helpers for dropFile.
// English (left-to-right) is the default; Persian is right-to-left and only
// used when the visitor picks it. The chosen language is stored in
// localStorage under `dropfile:lang` and applied to <html lang dir>, static
// markup ([data-i18n]) and every view.

const STORAGE_KEY = 'dropfile:lang';
const SUPPORTED = ['fa', 'en'];

export function normalizeLang(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'fa' || raw.startsWith('fa-') || raw === 'per' || raw === 'pes') return 'fa';
  if (raw === 'en' || raw.startsWith('en-')) return 'en';
  return null;
}

function detectLang() {
  try {
    const stored = normalizeLang(localStorage.getItem(STORAGE_KEY));
    if (stored) return stored;
  } catch {
    // Storage can be blocked (private mode); fall back to the default language.
  }
  return 'en';
}

let current = detectLang();

const MESSAGES = {
  fa: {
    // ---- meta & shell ----
    'meta.title': 'dropFile | انتقال سریع فایل و متن در شبکه محلی',
    'meta.description': 'dropFile فایل و متن را بدون اینترنت و فقط روی شبکه محلی بین آیفون، اندروید و کامپیوتر جابه‌جا می‌کند. یک دستگاه اتاق مشترک می‌سازد، دستگاه دیگر با QR و کد امنیتی ۶ رقمی وارد می‌شود و هر دو می‌توانند بفرستند و دریافت کنند.',
    'shell.skip': 'پرش به محتوای اصلی',
    'shell.brandAria': 'dropFile — صفحه اصلی',
    'shell.brandSmall': 'انتقال در شبکه محلی',
    'shell.netCheckingTitle': 'وضعیت شبکه محلی',
    'shell.netChecking': 'در حال بررسی شبکه…',
    'shell.install': 'نصب برنامه',
    'shell.loading': 'در حال بارگذاری…',
    'shell.noscript': 'برای استفاده از dropFile باید جاوااسکریپت مرورگر فعال باشد.',
    'shell.langToggleAria': 'تغییر زبان به انگلیسی',
    'shell.langToggleTitle': 'Switch to English',
    'shell.langToggleLabel': 'EN',
    'shell.themeToLight': 'تغییر به حالت روشن',
    'shell.themeToDark': 'تغییر به حالت تاریک',
    'shell.themeLightTitle': 'حالت روشن',
    'shell.themeDarkTitle': 'حالت تاریک',

    // ---- common ----
    'common.backHome': 'بازگشت به خانه',
    'common.cancel': 'انصراف',
    'common.confirm': 'تأیید',
    'common.retry': 'تلاش دوباره',
    'common.download': 'دانلود',
    'common.preview': 'پیش‌نمایش',
    'common.close': 'بستن',
    'common.copy': 'کپی',
    'common.copyText': 'کپی متن',
    'common.copied': 'کپی شد',
    'common.copyFailed': 'کپی خودکار ممکن نشد؛ متن را دستی انتخاب و کپی کن.',
    'common.joinAnother': 'پیوستن به اتاق دیگر',
    'common.home': 'صفحه اصلی',
    'common.joinRoom': 'پیوستن به اتاق',
    'common.createRoom': 'ساخت اتاق',
    'common.connectionErrorTitle': 'ارتباط با سرور برقرار نشد',
    'common.networkError': 'ارتباط با سرور برقرار نشد. مطمئن شو برنامه روی دستگاه میزبان روشن است و به همان شبکه وصل هستی.',
    'common.requestFailed': 'درخواست ناموفق بود (کد {status}).',
    'common.downloadStarted': 'ذخیره «{name}» شروع شد.',
    'common.installed': 'dropFile روی دستگاه نصب شد.',
    'common.installAccepted': 'dropFile نصب شد.',
    'common.endedTitle': 'اتاق بسته شد | dropFile',
    'common.roomTitle': 'اتاق مشترک | dropFile',
    'common.loading': 'در حال بارگذاری…',
    'common.unknown': 'نامشخص',
    'common.deviceFallback': 'دستگاه',
    'common.unitByte': 'بایت',
    'common.unitKB': 'کیلوبایت',
    'common.unitMB': 'مگابایت',
    'common.unitGB': 'گیگابایت',
    'common.unitTB': 'ترابایت',
    'common.unitHour': 'ساعت',
    'common.unitMinute': 'دقیقه',

    // ---- categories ----
    'cat.image': 'تصویر',
    'cat.video': 'ویدیو',
    'cat.audio': 'صدا',
    'cat.pdf': 'PDF',
    'cat.text': 'متن',
    'cat.archive': 'آرشیو',
    'cat.office': 'سند',
    'cat.app': 'برنامه',
    'cat.other': 'فایل',

    // ---- devices ----
    'device.iphone': 'آیفون',
    'device.ipad': 'آیپد',
    'device.androidPhone': 'گوشی اندروید',
    'device.androidTablet': 'تبلت اندروید',
    'device.windows': 'کامپیوتر ویندوز',
    'device.mac': 'مک',
    'device.linux': 'لینوکس',
    'device.generic': 'دستگاه',
    'device.hostFallback': 'میزبان',
    'device.guestFallback': 'دستگاه دوم',
    'device.other': 'دستگاه دیگر',

    // ---- network pill ----
    'net.ok': 'شبکه محلی آماده',
    'net.okTitle': 'آدرس شبکه: {url}',
    'net.none': 'شبکه محلی پیدا نشد',
    'net.noneTitle': 'دستگاه میزبان به وای‌فای یا هات‌اسپات متصل نیست.',
    'net.down': 'سرور در دسترس نیست',
    'net.downTitle': 'برنامه میزبان را اجرا کن و صفحه را دوباره باز کن.',

    // ---- home ----
    'home.art.roomTop': 'اتاق مشترک · dropFile',
    'home.art.codeCaption': 'کد امنیتی یک‌بارمصرف',
    'home.art.packetText': 'متن',
    'home.art.bothSend': 'هر دو می‌فرستند',
    'home.art.sendReceive': 'ارسال و دریافت',
    'home.art.verified': 'تأیید دوطرفه',
    'home.art.noInternet': 'بدون اینترنت',
    'home.eyebrow': 'انتقال بدون اینترنت، فقط در شبکه محلی',
    'home.titlePre': 'فایل و متن را ',
    'home.titleHi': 'بی‌سیم',
    'home.titlePost': ' رد و بدل کن.',
    'home.lead': 'dropFile فایل‌ها و متن‌هایت را مستقیم بین گوشی، تبلت و کامپیوتر جابه‌جا می‌کند؛ بدون حساب کاربری، بدون آپلود ابری و بدون نصب اپلیکیشن. یک دستگاه اتاق مشترک می‌سازد و QR را نشان می‌دهد؛ دستگاه دیگر با اسکن QR و کد امنیتی ۶ رقمی وارد می‌شود و از آن به بعد هر دو می‌توانند بفرستند و دریافت کنند.',
    'home.createRoom': 'ساخت اتاق مشترک',
    'home.joinRoom': 'پیوستن به اتاق',
    'home.trustAria': 'ویژگی‌های کلیدی',
    'home.trust1': 'کد تأیید ۶ رقمی',
    'home.trust2': 'هر نوع فایلی',
    'home.trust3': 'سرعت شبکه محلی',
    'home.rolesAria': 'شروع کار با اتاق مشترک',
    'home.roleSendKicker': 'می‌خواهم اتاق بسازم',
    'home.roleSendTitle': 'ساخت اتاق مشترک',
    'home.roleSendText': 'یک اتاق امن بساز، QR و کد امنیتی ۶ رقمی را به دستگاه دیگر نشان بده. بعد از اتصال، هر دو می‌توانید متن و فایل بفرستید و دریافت کنید.',
    'home.roleSendCta': 'ساخت اتاق',
    'home.roleJoinKicker': 'می‌خواهم وارد اتاق شوم',
    'home.roleJoinTitle': 'پیوستن به اتاق',
    'home.roleJoinText': 'QR اتاق را با دوربین گوشی اسکن کن یا کد اتاق را وارد کن، کد امنیتی ۶ رقمی روی صفحه میزبان را بنویس و وارد اتاق مشترک شو.',
    'home.roleJoinCta': 'پیوستن به اتاق',
    'home.howEyebrow': 'سه قدم ساده',
    'home.howTitle': 'انگار همین‌جا، رو در رو',
    'home.howLead': 'نه کابلی لازم است، نه حساب کاربری و نه اینترنت. فقط دو دستگاه روی یک شبکه مشترک.',
    'home.step1Title': 'یک دستگاه اتاق مشترک می‌سازد',
    'home.step1Text': 'کافی است یکی از دو دستگاه وارد صفحه ساخت اتاق شود، نامش را بنویسد و اتاقی با QR مخصوص و کد امنیتی ۶ رقمی تحویل بگیرد.',
    'home.step2Title': 'دستگاه دیگر اسکن و تأیید می‌کند',
    'home.step2Text': 'دستگاه دوم QR را با دوربین گوشی یا همین برنامه اسکن می‌کند، کد امنیتی ۶ رقمی را وارد می‌کند و به اتاق می‌پیوندد.',
    'home.step3Title': 'هر دو می‌فرستند و دریافت می‌کنند',
    'home.step3Text': 'از این به بعد فرقی نمی‌کند کدام دستگاه کدام است؛ هر دو متن می‌نویسند، فایل می‌فرستند، پیش‌نمایش می‌گیرند، کپی و دانلود می‌کنند.',
    'home.featuresAria': 'مزیت‌ها',
    'home.f1Title': 'امنیت دو مرحله‌ای',
    'home.f1Text': 'QR فقط آدرس اتاق را باز می‌کند؛ ورود به اتاق به کد ۶ رقمی روی صفحه میزبان نیاز دارد و پس از چند تلاش نادرست قفل می‌شود.',
    'home.f2Title': 'هر نوع فایلی، در هر دو جهت',
    'home.f2Text': 'عکس، ویدیو، PDF، آرشیو، APK، سند و هر چیز دیگری؛ متن هم بدون محدودیت نوع، از هر دو دستگاه ارسال می‌شود.',
    'home.f3Title': 'سرعت شبکه خودت',
    'home.f3Text': 'داده‌ها از اینترنت رد نمی‌شوند؛ انتقال روی وای‌فای یا هات‌اسپات محلی و با سرعت همان شبکه انجام می‌شود.',
    'home.f4Title': 'روی هر دستگاهی',
    'home.f4Text': 'آیفون، آیپد، اندروید، ویندوز، مک و لینوکس؛ فقط با مرورگر. حتی می‌توانی آن را مثل یک برنامه روی صفحه اصلی نصب کنی.',
    'home.noticeTitle': 'قبل از شروع، این یک نکته را چک کن',
    'home.noticeText': 'هر دو دستگاه باید به یک شبکه مشترک وصل باشند؛ مثلاً یک وای‌فای یا هات‌اسپات. اگر شبکه «مهمان» یا جداسازی‌شده باشد یا VPN روشن باشد، ممکن است دستگاه‌ها همدیگر را نبینند.',

    // ---- host flow (sender.js) ----
    'sender.namePlaceholder': 'مثلاً: لپ‌تاپ علی',
    'sender.createBtn': 'ساخت اتاق و نمایش QR',
    'sender.nameLabel': 'نام این دستگاه',
    'sender.nameHint': 'این نام روی صفحه دستگاه دیگر نمایش داده می‌شود؛ می‌توانی همین‌طور رهایش کنی.',
    'sender.creating': 'در حال ساخت اتاق…',
    'sender.createFailed': 'ساخت اتاق ممکن نشد. دوباره تلاش کن.',
    'sender.eyebrowCreate': 'ساخت اتاق',
    'sender.setupTitle': 'اتاق مشترک بساز',
    'sender.setupLead': 'با یک کلیک یک اتاق می‌سازی و QR مخصوص همراه با کد امنیتی ۶ رقمی می‌گیری. دستگاه دیگر با اسکن QR و وارد کردن کد وارد اتاق می‌شود؛ بعد از آن هر دو می‌توانید متن و فایل بفرستید و دریافت کنید.',
    'sender.setupStep1': 'QR را به دستگاه دیگر نشان بده',
    'sender.setupStep2': 'کد امنیتی را بخوان',
    'sender.setupStep3': 'هر دو بفرستید و دریافت کنید',
    'sender.lanReady': 'شبکه محلی آماده است. QR به آدرس همین شبکه ساخته می‌شود.',
    'sender.publicUrlUsed': 'آدرس عمومی تنظیم‌شده استفاده خواهد شد.',
    'sender.noLan': 'به نظر می‌رسد میزبان به شبکه محلی وصل نیست. برای انتقال بین دو دستگاه، اول وای‌فای یا هات‌اسپات را وصل کن و صفحه را دوباره باز کن.',
    'sender.pairedToast': 'دستگاه دوم وارد اتاق شد؛ از حالا هر دو می‌توانید بفرستید و دریافت کنید.',
    'sender.restoring': 'در حال بازیابی اتاق…',
    'sender.oldRoomClosed': 'اتاق قبلی بسته شده یا دیگر معتبر نیست؛ یک اتاق تازه بساز.',
    'sender.restoreTitle': 'ارتباط با سرور برقرار نشد',
    'sender.restoreText': 'مطمئن شو برنامه میزبان روشن است و هر دو دستگاه به یک شبکه وصل هستند. اگر اتاق قبلی منقضی شده باشد، می‌توانی اتاق جدیدی بسازی.',
    'sender.newRoom': 'ساخت اتاق جدید',
    'sender.codeAria': 'کد امنیتی {code}',
    'sender.copyLink': 'کپی لینک',
    'sender.linkCopied': 'لینک اتاق کپی شد.',
    'sender.copyCode': 'کپی کد',
    'sender.codeCopied': 'کد امنیتی کپی شد.',
    'sender.newCode': 'کد جدید',
    'sender.closeRoom': 'بستن اتاق',
    'sender.roomReady': 'اتاق آماده است',
    'sender.qrTitle': 'این QR را به دستگاه دیگر نشان بده',
    'sender.qrDesc': 'دستگاه دیگر با دوربین گوشی یا صفحه «پیوستن به اتاق» آن را اسکن می‌کند تا وارد این اتاق شود.',
    'sender.qrAlt': 'QR code برای پیوستن دستگاه دیگر به اتاق',
    'sender.waitingPill': 'در انتظار پیوستن دستگاه دیگر',
    'sender.localOnlyWarn': 'آدرس شبکه محلی پیدا نشد و این QR فعلاً فقط روی خود میزبان کار می‌کند. میزبان را به وای‌فای یا هات‌اسپات وصل کن، اتاق را ببند و دوباره بساز.',
    'sender.otherLinks': 'لینک‌های دیگر شبکه',
    'sender.qrFootnote': 'اگر دوربین گوشی QR را تشخیص نداد، دستگاه دیگر می‌تواند در صفحه «پیوستن به اتاق»، کد اتاق را دستی وارد کند یا از QR عکس بگیرد.',
    'sender.securityCodeAfterJoin': 'بعد از باز شدن لینک اتاق، کد امنیتی ۶ رقمی زیر را وارد کن.',
    'sender.codeTitle': 'کد امنیتی',
    'sender.codeDesc': 'دستگاه دیگر بعد از اسکن، این کد ۶ رقمی را وارد می‌کند تا مطمئن شویم فقط دستگاه درست وارد اتاق می‌شود.',
    'sender.codeNote': 'این کد را فقط به دستگاهی بده که می‌خواهی با آن فایل و متن رد و بدل کنی. با هر بار «کد جدید» کد قبلی باطل می‌شود.',
    'sender.roomCodeLabel': 'کد اتاق',
    'sender.ttlLabel': 'اعتبار اتاق',
    'sender.ttlValue': 'تا {ttl} پس از بسته‌شدن صفحه‌ها',
    'sender.how1': 'دستگاه دیگر QR را با دوربین گوشی یا از صفحه «پیوستن به اتاق» اسکن می‌کند.',
    'sender.how2': 'صفحه اتاق باز می‌شود و کد بالا را وارد می‌کند.',
    'sender.how3': 'به محض تأیید، همین صفحه به اتاق مشترک تبدیل می‌شود؛ از آن به بعد هر دو می‌فرستید و دریافت می‌کنید.',
    'sender.noAltLinks': 'لینک دیگری برای این شبکه پیدا نشد.',
    'sender.linkCopiedShort': 'لینک کپی شد.',
    'sender.codeCreating': 'در حال ساخت کد…',
    'sender.codeRegenerated': 'کد امنیتی جدید ساخته شد؛ کد قبلی دیگر معتبر نیست.',
    'sender.codeFailed': 'ساخت کد جدید ممکن نشد.',
    'sender.confirmCloseTitle': 'اتاق بسته شود؟',
    'sender.confirmCloseWaiting': 'QR و کد امنیتی از کار می‌افتند و دیگر نمی‌توان با این اتاق وصل شد.',
    'sender.confirmEndFiles': 'پایان و حذف فایل‌ها',
    'sender.closeFailed': 'بستن اتاق ممکن نشد. دوباره تلاش کن.',
    'sender.endedTitle': 'اتاق بسته شد',
    'sender.endedExpiredTitle': 'این اتاق دیگر فعال نیست',
    'sender.endedExpiredText': 'زمان اتاق به پایان رسیده یا نشست قبلی معتبر نیست. اگر هنوز چیزی برای رد و بدل کردن داری، یک اتاق تازه بساز.',
    'sender.endedByMeText': 'اتاق را بستی و فایل‌ها از این دستگاه حذف شدند.',
    'sender.endedByPeerText': 'این اتاق از طرف دستگاه دیگر بسته شد و فایل‌های آن حذف شدند.',
    'sender.endedCode': 'کد اتاق: ',

    // ---- guest flow (receiver.js) ----
    'receive.captureAria': 'عکس گرفتن از QR اتاق',
    'receive.readingQr': 'در حال خواندن QR…',
    'receive.captureShort': 'عکس گرفتن از QR',
    'receive.captureWithCamera': 'عکس گرفتن از QR با دوربین',
    'receive.qrReadToast': 'QR خوانده شد؛ در حال باز کردن اتاق…',
    'receive.notDropFileQr': 'این QR مربوط به dropFile نیست. QR اتاق را کامل و واضح در تصویر بگیر.',
    'receive.noQrInImage': 'در تصویر QR پیدا نشد. عکس واضح‌تری بگیر، نور کافی باشد و کل کد داخل کادر باشد.',
    'receive.imageReadFailed': 'خواندن تصویر ممکن نشد. دوباره تلاش کن یا کد اتاق را دستی وارد کن.',
    'receive.openCameraScan': 'باز کردن دوربین و اسکن QR',
    'receive.scanTitle': 'QR اتاق را اسکن کن',
    'receive.scanLeadLive': 'دوربین همین صفحه را باز کن و QR روی صفحه دستگاه میزبان را داخل کادر بگیر؛ خودکار به اتاق همان دستگاه هدایت می‌شوی.',
    'receive.scanLeadNative': 'دوربین اصلی گوشی را روی QR روی صفحه میزبان بگیر؛ لینک اتاق خودکار باز می‌شود. یا همین‌جا با دوربین، از QR عکس بگیر.',
    'receive.insecureNote': 'اسکن زنده داخل مرورگر فقط روی HTTPS یا localhost فعال است. روی آدرس شبکه محلی (HTTP)، «عکس گرفتن از QR» یا دوربین اصلی گوشی را استفاده کن.',
    'receive.nativeHint': 'اگر با دوربین اصلی گوشی QR را اسکن کرده‌ای، همین حالا مستقیم وارد صفحه اتاق شده‌ای؛ به این صفحه نیازی نیست.',
    'receive.roomCodeLabel': 'کد اتاق',
    'receive.roomCodeHint': 'کد ۸ کاراکتری روی صفحه دستگاه میزبان، دقیقاً زیر QR نوشته شده است.',
    'receive.continue': 'ادامه',
    'receive.roomCodeLength': 'کد اتاق باید ۸ کاراکتر باشد (بدون حروف I و O و اعداد ۰ و ۱).',
    'receive.roomCodeEmpty': 'کد اتاق را وارد کن؛ مثلاً K7M2-P9QX.',
    'receive.orEnterCode': 'یا کد اتاق را وارد کن',
    'receive.roomCodeLead': 'اگر دوربین در دسترس نیست یا QR خوانده نشد، کد اتاق را از روی صفحه دستگاه میزبان بخوان و اینجا بنویس.',
    'receive.tipsTitle': 'برای یک اتصال بی‌دردسر',
    'receive.tipsLead': 'اگر صفحه اتاق باز نشد یا کد قبول نشد، این موارد را چک کن:',
    'receive.tip1': 'هر دو دستگاه روی یک شبکه مشترک باشند (وای‌فای یا هات‌اسپات). شبکه مهمان یا VPN می‌تواند مانع اتصال شود.',
    'receive.tip2': 'کد امنیتی ۶ رقمی همان است که روی صفحه دستگاه میزبان نمایش داده می‌شود؛ کد اتاق با کد امنیتی فرق دارد.',
    'receive.tip3': 'اگر کد امنیتی چند بار اشتباه وارد شد، از میزبان بخواه دکمه «کد جدید» را بزند.',
    'receive.eyebrow': 'پیوستن به اتاق',
    'receive.pageTitle': 'به اتاق مشترک بپیوند',
    'receive.pageLead': 'QR اتاق را اسکن کن یا کد اتاق را وارد کن؛ بعد از تأیید کد امنیتی ۶ رقمی وارد اتاق می‌شوی و از آن به بعد هر دو دستگاه می‌توانید متن و فایل بفرستید و دریافت کنید.',

    'join.invalidCodeTitle': 'کد اتاق معتبر نیست',
    'join.invalidCodeText': 'لینک دریافتی کامل نیست یا کد اتاق درست نیست. QR اتاق را دوباره اسکن کن یا کد اتاق را دستی وارد کن.',
    'join.backToJoin': 'بازگشت به صفحه پیوستن',
    'join.checking': 'در حال بررسی اتاق…',
    'join.bootNetText': 'مطمئن شو به همان شبکه‌ای وصل هستی که دستگاه میزبان روی آن است و برنامه میزبان روشن است.',
    'join.missingTitle': 'این اتاق پیدا نشد',
    'join.missingText': 'ممکن است اتاق بسته شده باشد یا کد اتاق اشتباه باشد. از دستگاه میزبان بخواه اتاق تازه‌ای بسازد و QR جدید را نشان بدهد.',
    'join.alreadyPairedTitle': 'این اتاق هم‌اکنون دو دستگاه دارد',
    'join.alreadyPairedText': 'اتاق «{name}» هم‌اکنون به یک دستگاه دیگر متصل است. اگر خودت همان دستگاه هستی، از همان مرورگر قبلی صفحه اتاق را باز کن. در غیر این صورت از میزبان بخواه اتاق تازه‌ای بسازد و QR جدید را نشان بدهد.',
    'join.namePlaceholder': 'مثلاً: گوشی سارا',
    'join.otpDigitAria': 'رقم {n} کد امنیتی',
    'join.otpGroupAria': 'کد امنیتی ۶ رقمی',
    'join.submit': 'تأیید و ورود به اتاق',
    'join.checkingCode': 'در حال بررسی کد…',
    'join.lockedButton': 'ورود موقتاً قفل است',
    'join.lockFinished': 'قفل تمام شد. می‌توانی دوباره کد را وارد کنی؛ اگر کد را نمی‌دانی از میزبان بخواه «کد جدید» را بزند.',
    'join.lockCountdown': 'برای جلوگیری از حدس زدن کد، {time} دیگر دوباره تلاش کن یا از میزبان بخواه کد امنیتی را تازه کند.',
    'join.nameLabel': 'نام دستگاه تو',
    'join.otpLabel': 'کد امنیتی ۶ رقمی',
    'join.lockedError': 'ورود کد برای چند لحظه قفل است؛ کمی صبر کن.',
    'join.codeMustBe6': 'کد امنیتی باید دقیقاً ۶ رقم باشد.',
    'join.pairedToast': 'به اتاق پیوستی؛ از حالا می‌توانی متن و فایل بفرستی و دریافت کنی.',
    'join.alreadyPairedShort': 'این اتاق هم‌اکنون دو دستگاه دارد.',
    'join.invalidCodeFallback': 'کد امنیتی نادرست است.',
    'join.connectFailed': 'اتصال برقرار نشد. دوباره تلاش کن.',
    'join.backToOther': 'پیوستن به اتاق دیگر',
    'join.eyebrow': 'تأیید اتصال',
    'join.requestingTo': 'درخواست پیوستن به اتاقِ',
    'join.roomCodeInline': ' · کد اتاق ',
    'join.secureChip': 'اتصال امن',
    'join.stepQrDone': 'QR اسکن شد',
    'join.stepCode': 'تأیید با کد امنیتی',
    'join.codeHeading': 'کد امنیتی ۶ رقمی را وارد کن',
    'join.codeDesc': 'این کد روی صفحه دستگاه میزبان نمایش داده می‌شود. با وارد کردن آن، مطمئن می‌شویم فقط دستگاه‌های تأییدشده وارد اتاق می‌شوند.',
    'join.helpSummary': 'کد امنیتی را پیدا نمی‌کنی؟',
    'join.helpText': 'کد امنیتی ۶ رقمی، بزرگ و وسط صفحه میزبان نمایش داده می‌شود و با «کد اتاق» (مثل K7M2-P9QX) فرق دارد. اگر کد را نمی‌بینی یا منقضی شده، از میزبان بخواه دکمه «کد جدید» را بزند.',
    'join.wrongRoom': 'اتاق اشتباهی است؟ ',
    'join.goneExpiredTitle': 'این اتاق دیگر فعال نیست',
    'join.goneByMe': 'اتاق را بستی؛ فایل‌های اشتراکی حذف شدند و دسترسی به اتاق برای هر دو دستگاه تمام شد.',
    'join.goneByPeer': 'اتاق از طرف دستگاه دیگر بسته شد و فایل‌هایش حذف شدند. اگر هنوز چیزی را دانلود نکرده‌ای، از میزبان بخواه اتاق تازه‌ای بسازد.',
    'join.goneExpiredText': 'زمان اتاق به پایان رسیده یا دسترسی آن معتبر نیست. برای ادامه، از میزبان بخواه اتاق تازه‌ای بسازد یا خودت یک اتاق بسازی.',

    // ---- shared room (room.js) ----
    'room.title': 'اتاق مشترک | dropFile',
    'room.unreadTitle': '({n}) مورد جدید | dropFile',
    'room.online': 'آنلاین',
    'room.offline': 'آفلاین',
    'room.endRoom': 'پایان اتاق',
    'room.secureWith': 'اتصال امن با',
    'room.roomCodeInline': ' · کد اتاق ',
    'room.reconnect': 'اتصال مجدد',
    'room.connectionLost': 'ارتباط با سرور قطع شد؛ در حال اتصال مجدد…',
    'room.textPlaceholder': 'متن، لینک یا یادداشتی که می‌خواهی برای دستگاه دیگر بفرستی را اینجا بنویس…',
    'room.textAria': 'متن برای ارسال',
    'room.sendText': 'ارسال متن',
    'room.charCount': '{n} از {max}',
    'room.textTitle': 'ارسال متن',
    'room.textDesc': 'می‌نویسی و دستگاه دیگر همان لحظه می‌بیند؛ برای خودت هم در فهرست اتاق می‌ماند.',
    'room.fileInputAria': 'انتخاب فایل برای ارسال',
    'room.dropTitle': 'فایل‌ها را انتخاب کن',
    'room.dropSub': 'یا روی کامپیوتر اینجا رها کن',
    'room.fileTitle': 'ارسال فایل',
    'room.fileDesc': 'هر نوع فایلی؛ عکس، ویدیو، PDF، آرشیو، برنامه و بیشتر — در هر دو جهت.',
    'room.tabAll': 'همه',
    'room.tabText': 'متن‌ها',
    'room.tabFile': 'فایل‌ها',
    'room.itemsTitle': 'موارد اتاق',
    'room.filterAria': 'فیلتر موارد اتاق',
    'room.eyebrow': 'اتاق مشترک فعال',
    'room.limitHint': 'حداکثر حجم هر فایل: {size} · می‌توانی چند فایل را پشت‌سرهم بفرستی. اگر تصویری کپی کرده‌ای، همین‌جا Paste هم کن.',
    'room.presenceHintOnline': '{name} آنلاین است؛ می‌توانی بفرستی و هر لحظه مورد تازه‌ای دریافت کنی.',
    'room.presenceHintOffline': 'دستگاه دیگر موقتاً قطع شده؛ موارد این اتاق ذخیره می‌شوند و بعد از وصل شدن دوباره نمایش داده می‌شوند.',
    'room.statsOne': '{n} مورد در این اتاق',
    'room.statsMany': '{n} مورد در این اتاق',
    'room.statsFiles': ' · {size} فایل',
    'room.statsEmpty': 'هنوز موردی در این اتاق نیست.',
    'room.emptyTitle': 'هنوز موردی در اتاق نیست',
    'room.emptyText': 'هر کدام از دو دستگاه یک متن بنویسد یا فایلی بفرستد، همان لحظه اینجا نمایش داده می‌شود و هر دو می‌توانید کپی، پیش‌نمایش یا دانلود کنید.',
    'room.emptyTextFilter': 'متنی در اتاق نیست',
    'room.emptyTextFilterText': 'در این اتاق فقط فایل به اشتراک گذاشته شده است؛ برای دیدن همه موارد، تب «همه» را انتخاب کن.',
    'room.emptyFileFilter': 'فایلی در اتاق نیست',
    'room.emptyFileFilterText': 'در این اتاق فقط متن به اشتراک گذاشته شده است؛ برای دیدن همه موارد، تب «همه» را انتخاب کن.',
    'room.fromMe': 'ارسال تو',
    'room.fromPeer': 'از طرف {name}',
    'room.copiedToast': 'متن کپی شد.',
    'room.copiedBtn': 'کپی شد',
    'room.expand': 'نمایش کامل متن',
    'room.collapse': 'نمایش کمتر',
    'room.kindText': 'متن',
    'room.characters': '{n} نویسه',
    'room.savedChip': 'ذخیره شد',
    'room.downloadedChip': 'دانلود شد',
    'room.previewTitle': 'پیش‌نمایش {name}',
    'room.textLoading': 'در حال بارگذاری متن…',
    'room.textEmpty': '(فایل خالی است)',
    'room.textLoadFailed': 'خواندن متن ممکن نشد. فایل را دانلود کن.',
    'room.previewUnavailable': 'پیش‌نمایش این نوع فایل ممکن نیست؛ لطفاً آن را دانلود کن.',
    'room.downloadFile': 'دانلود فایل',
    'room.openNewTab': 'باز کردن در تب جدید',
    'room.closePreviewAria': 'بستن پیش‌نمایش',
    'room.sending': 'در حال ارسال…',
    'room.emptyTextWarn': 'اول متنی برای ارسال بنویس.',
    'room.socketDown': 'ارتباط با سرور برقرار نیست؛ چند لحظه دیگر دوباره تلاش کن.',
    'room.textTooLong': 'متن طولانی‌تر از حد مجاز است (حداکثر {max} نویسه).',
    'room.textSent': 'متن ارسال شد.',
    'room.textSendFailed': 'ارسال متن ناموفق بود. دوباره تلاش کن.',
    'room.fileTooBig': '«{name}» بزرگ‌تر از حد مجاز ({size}) است و انتخاب نشد.',
    'room.uploadSingle': '«{name}» ارسال شد.',
    'room.uploadBatchOne': '۱ فایل با موفقیت ارسال شد.',
    'room.uploadBatchMany': '{n} فایل با موفقیت ارسال شد.',
    'room.uploadConnLost': 'ارتباط قطع شد؛ دوباره تلاش کن.',
    'room.uploadFailed': 'ارسال فایل ناموفق بود.',
    'room.uploadConnError': 'ارتباط با سرور قطع شد؛ دوباره تلاش کن.',
    'room.queueMeta': '{size} · {percent}٪',
    'room.queueQueued': '{size} · در صف ارسال',
    'room.remove': 'حذف',
    'room.cancel': 'لغو',
    'room.cancelAria': 'لغو ارسال {name}',
    'room.queueHead': 'صف ارسال فایل‌ها',
    'room.closeConfirmTitle': 'اتاق مشترک بسته شود؟',
    'room.closeConfirmMessage': 'با بستن اتاق، همه فایل‌های این اتاق از دستگاه میزبان حذف می‌شوند و دستگاه دیگر هم دیگر به آن‌ها دسترسی ندارد. اگر ارسالی در جریان است، لغو می‌شود.',
    'room.closeConfirmOk': 'پایان و حذف فایل‌ها',
    'room.closeFailed': 'بستن اتاق ممکن نشد. دوباره تلاش کن.',
    'room.incomingText': 'متن جدیدی از دستگاه دیگر رسید.',
    'room.incomingFile': 'فایل جدیدی از دستگاه دیگر رسید: {name}',
    'room.incomingBatch': '{n} مورد جدید از دستگاه دیگر رسید؛ {parts}.',
    'room.filePartOne': '۱ فایل',
    'room.filePartMany': '{n} فایل',
    'room.textPartOne': '۱ متن',
    'room.textPartMany': '{n} متن',
    'room.partJoin': ' و ',

    // ---- scanner ----
    'scanner.videoAria': 'پیش‌نمایش دوربین برای اسکن QR',
    'scanner.openingCamera': 'در حال باز کردن دوربین…',
    'scanner.photoAria': 'عکس گرفتن از QR',
    'scanner.closeAria': 'بستن اسکنر',
    'scanner.photoBtn': 'عکس گرفتن از QR',
    'scanner.eyebrow': 'اسکن QR',
    'scanner.title': 'QR را داخل کادر قرار بده',
    'scanner.hint': 'اگر دوربین باز نشد، با دوربین اصلی گوشی QR را اسکن کن یا به صفحه پیوستن به اتاق برگرد و کد اتاق را وارد کن.',
    'scanner.notDropFile': 'این QR مربوط به dropFile نیست. QR اتاق را اسکن کن.',
    'scanner.readingImage': 'در حال خواندن QR از تصویر…',
    'scanner.noQrInImage': 'در تصویر QR پیدا نشد. عکس واضح‌تری بگیر یا با دوربین اصلی گوشی اسکن کن.',
    'scanner.imageReadFailed': 'خواندن تصویر ممکن نشد. دوباره تلاش کن.',
    'scanner.liveUnavailableOverlay': 'اسکن زنده دوربین در این اتصال ممکن نیست. از دکمه «عکس گرفتن از QR» استفاده کن.',
    'scanner.liveNeedsHttps': 'برای اسکن زنده باید صفحه روی HTTPS یا localhost باز باشد.',
    'scanner.keepInFrame': 'QR اتاق را داخل کادر نگه دار؛ اتصال خودکار انجام می‌شود.',
    'scanner.cameraFailedStatus': 'دوربین باز نشد؛ می‌توانی از دکمه زیر عکس بگیری.',
    'scanner.cameraDenied': 'اجازه دسترسی به دوربین داده نشد. از تنظیمات مرورگر اجازه بده یا از «عکس گرفتن از QR» استفاده کن.',
    'scanner.cameraNotFound': 'دوربینی روی این دستگاه پیدا نشد. با دوربین اصلی گوشی QR را اسکن کن یا کد اتاق را وارد کن.',
    'scanner.cameraBusy': 'دوربین در دسترس نیست؛ شاید برنامه دیگری از آن استفاده می‌کند. آن را ببند و دوباره تلاش کن.',
    'scanner.cameraOpenFailed': 'باز کردن دوربین ممکن نشد. از «عکس گرفتن از QR» یا دوربین اصلی گوشی استفاده کن.',
    'scanner.unavailableToast': 'اسکن زنده در این اتصال ممکن نیست؛ از «عکس گرفتن از QR» استفاده کن.',

    // ---- router ----
    'route.sendTitle': 'ساخت اتاق | dropFile',
    'route.receiveTitle': 'پیوستن به اتاق | dropFile',
    'route.roomTitle': 'اتاق مشترک | dropFile',
    'route.notFoundTitle': 'صفحه پیدا نشد | dropFile',
    'notFound.title': 'این صفحه پیدا نشد',
    'notFound.text': 'نشانی‌ای که باز کرده‌ای وجود ندارد یا جابه‌جا شده است. می‌توانی از صفحه اصلی شروع کنی و اتاق تازه‌ای بسازی.',
    'app.crashTitle': 'مشکلی پیش آمد',
    'app.crashText': 'نمایش این صفحه ممکن نشد. صفحه را دوباره بارگذاری کن.',
    'app.reload': 'بارگذاری دوباره'
  },
  en: {
    // ---- meta & shell ----
    'meta.title': 'dropFile | Fast local file & text transfer',
    'meta.description': 'dropFile moves files and text without the internet, only over your local network, between iPhone, Android and computers. One device creates a shared room, the other joins with a QR code and a 6-digit security code, and then both can send and receive.',
    'shell.skip': 'Skip to main content',
    'shell.brandAria': 'dropFile — Home',
    'shell.brandSmall': 'Local network transfer',
    'shell.netCheckingTitle': 'Local network status',
    'shell.netChecking': 'Checking network…',
    'shell.install': 'Install app',
    'shell.loading': 'Loading…',
    'shell.noscript': 'JavaScript must be enabled in your browser to use dropFile.',
    'shell.langToggleAria': 'تغییر زبان به فارسی',
    'shell.langToggleTitle': 'تغییر زبان به فارسی',
    'shell.langToggleLabel': 'فا',
    'shell.themeToLight': 'Switch to light mode',
    'shell.themeToDark': 'Switch to dark mode',
    'shell.themeLightTitle': 'Light mode',
    'shell.themeDarkTitle': 'Dark mode',

    // ---- common ----
    'common.backHome': 'Back to home',
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
    'common.retry': 'Try again',
    'common.download': 'Download',
    'common.preview': 'Preview',
    'common.close': 'Close',
    'common.copy': 'Copy',
    'common.copyText': 'Copy text',
    'common.copied': 'Copied',
    'common.copyFailed': 'Automatic copy failed; select the text and copy it manually.',
    'common.joinAnother': 'Join another room',
    'common.home': 'Home',
    'common.joinRoom': 'Join room',
    'common.createRoom': 'Create room',
    'common.connectionErrorTitle': 'Could not reach the server',
    'common.networkError': 'Could not reach the server. Make sure dropFile is running on the host device and that you are on the same network.',
    'common.requestFailed': 'Request failed (status {status}).',
    'common.downloadStarted': 'Saving “{name}” started.',
    'common.installed': 'dropFile was installed on this device.',
    'common.installAccepted': 'dropFile installed.',
    'common.endedTitle': 'Room closed | dropFile',
    'common.roomTitle': 'Shared room | dropFile',
    'common.loading': 'Loading…',
    'common.unknown': 'unknown',
    'common.deviceFallback': 'Device',
    'common.unitByte': 'B',
    'common.unitKB': 'KB',
    'common.unitMB': 'MB',
    'common.unitGB': 'GB',
    'common.unitTB': 'TB',
    'common.unitHour': 'hours',
    'common.unitMinute': 'minutes',

    // ---- categories ----
    'cat.image': 'Image',
    'cat.video': 'Video',
    'cat.audio': 'Audio',
    'cat.pdf': 'PDF',
    'cat.text': 'Text',
    'cat.archive': 'Archive',
    'cat.office': 'Document',
    'cat.app': 'App',
    'cat.other': 'File',

    // ---- devices ----
    'device.iphone': 'iPhone',
    'device.ipad': 'iPad',
    'device.androidPhone': 'Android phone',
    'device.androidTablet': 'Android tablet',
    'device.windows': 'Windows PC',
    'device.mac': 'Mac',
    'device.linux': 'Linux',
    'device.generic': 'Device',
    'device.hostFallback': 'Host',
    'device.guestFallback': 'Second device',
    'device.other': 'Other device',

    // ---- network pill ----
    'net.ok': 'Network ready',
    'net.okTitle': 'Network address: {url}',
    'net.none': 'No local network',
    'net.noneTitle': 'The host device is not connected to Wi-Fi or a hotspot.',
    'net.down': 'Server offline',
    'net.downTitle': 'Start dropFile on the host and reload the page.',

    // ---- home ----
    'home.art.roomTop': 'Shared room · dropFile',
    'home.art.codeCaption': 'One-time security code',
    'home.art.packetText': 'Text',
    'home.art.bothSend': 'Both sides send',
    'home.art.sendReceive': 'Send & receive',
    'home.art.verified': 'Two-way verification',
    'home.art.noInternet': 'No internet needed',
    'home.eyebrow': 'No internet — just your local network',
    'home.titlePre': 'Share files and text ',
    'home.titleHi': 'wirelessly.',
    'home.titlePost': '',
    'home.lead': 'dropFile moves your files and text directly between phones, tablets and computers — no account, no cloud upload and no app install. One device creates a shared room and shows a QR code; the other joins by scanning the QR and entering the 6-digit security code. From then on, both can send and receive.',
    'home.createRoom': 'Create a shared room',
    'home.joinRoom': 'Join a room',
    'home.trustAria': 'Key features',
    'home.trust1': '6-digit security code',
    'home.trust2': 'Any file type',
    'home.trust3': 'Local network speed',
    'home.rolesAria': 'Get started with a shared room',
    'home.roleSendKicker': 'I want to create a room',
    'home.roleSendTitle': 'Create a shared room',
    'home.roleSendText': 'Create a secure room and show its QR code and 6-digit security code to the other device. Once connected, both of you can send and receive text and files.',
    'home.roleSendCta': 'Create room',
    'home.roleJoinKicker': 'I want to join a room',
    'home.roleJoinTitle': 'Join a room',
    'home.roleJoinText': 'Scan the room QR with your phone camera or enter the room code, type the 6-digit security code shown on the host screen, and enter the shared room.',
    'home.roleJoinCta': 'Join room',
    'home.howEyebrow': 'Three simple steps',
    'home.howTitle': 'Like being in the same room',
    'home.howLead': 'No cable, no account and no internet. Just two devices on the same network.',
    'home.step1Title': 'One device creates a shared room',
    'home.step1Text': 'One of the two devices opens the create-room page, enters its name and gets a room with its own QR code and a 6-digit security code.',
    'home.step2Title': 'The other device scans and confirms',
    'home.step2Text': 'The second device scans the QR with its phone camera or this app, enters the 6-digit security code and joins the room.',
    'home.step3Title': 'Both devices send and receive',
    'home.step3Text': 'From now on it does not matter which device is which: both write text, send files, preview, copy and download.',
    'home.featuresAria': 'Benefits',
    'home.f1Title': 'Two-step security',
    'home.f1Text': 'The QR only opens the room address; joining requires the 6-digit code on the host screen and locks after a few wrong attempts.',
    'home.f2Title': 'Any file type, in both directions',
    'home.f2Text': 'Photos, videos, PDFs, archives, APKs, documents and anything else; text too, sent from both devices with no type limits.',
    'home.f3Title': 'Your own network speed',
    'home.f3Text': 'Data never goes through the internet; transfers run over local Wi-Fi or hotspot at your network speed.',
    'home.f4Title': 'On any device',
    'home.f4Text': 'iPhone, iPad, Android, Windows, Mac and Linux — browser only. You can even install it on your home screen like an app.',
    'home.noticeTitle': 'Check this one thing before you start',
    'home.noticeText': 'Both devices must be on the same network, such as one Wi-Fi or hotspot. If the network is a “guest” or isolated network, or a VPN is on, the devices may not see each other.',

    // ---- host flow (sender.js) ----
    'sender.namePlaceholder': 'e.g. Ali’s laptop',
    'sender.createBtn': 'Create room & show QR',
    'sender.nameLabel': 'This device’s name',
    'sender.nameHint': 'This name is shown on the other device; you can leave it as is.',
    'sender.creating': 'Creating room…',
    'sender.createFailed': 'Could not create the room. Please try again.',
    'sender.eyebrowCreate': 'Create room',
    'sender.setupTitle': 'Create a shared room',
    'sender.setupLead': 'With one click you create a room and get a unique QR code plus a 6-digit security code. The other device scans the QR and enters the code to join; after that both of you can send and receive text and files.',
    'sender.setupStep1': 'Show the QR to the other device',
    'sender.setupStep2': 'Read out the security code',
    'sender.setupStep3': 'Both send and receive',
    'sender.lanReady': 'The local network is ready. The QR will use this network’s address.',
    'sender.publicUrlUsed': 'The configured public URL will be used.',
    'sender.noLan': 'The host does not seem to be connected to a local network. To transfer between two devices, connect to Wi-Fi or a hotspot first and reload the page.',
    'sender.pairedToast': 'The second device joined the room; from now on both of you can send and receive.',
    'sender.restoring': 'Restoring room…',
    'sender.oldRoomClosed': 'The previous room was closed or is no longer valid; create a new room.',
    'sender.restoreTitle': 'Could not reach the server',
    'sender.restoreText': 'Make sure dropFile is running on the host and both devices are on the same network. If the previous room expired, you can create a new one.',
    'sender.newRoom': 'Create a new room',
    'sender.codeAria': 'Security code {code}',
    'sender.copyLink': 'Copy link',
    'sender.linkCopied': 'Room link copied.',
    'sender.copyCode': 'Copy code',
    'sender.codeCopied': 'Security code copied.',
    'sender.newCode': 'New code',
    'sender.closeRoom': 'Close room',
    'sender.roomReady': 'Room is ready',
    'sender.qrTitle': 'Show this QR to the other device',
    'sender.qrDesc': 'The other device scans it with its phone camera or the “Join room” page to enter this room.',
    'sender.qrAlt': 'QR code for the other device to join the room',
    'sender.waitingPill': 'Waiting for the other device to join',
    'sender.localOnlyWarn': 'No local network address was found, so this QR currently only works on the host itself. Connect the host to Wi-Fi or a hotspot, close the room and create it again.',
    'sender.otherLinks': 'Other network links',
    'sender.qrFootnote': 'If the phone camera does not read the QR, the other device can enter the room code manually on the “Join room” page or take a photo of the QR.',
    'sender.securityCodeAfterJoin': 'After opening the room link, enter the 6-digit security code shown below.',
    'sender.codeTitle': 'Security code',
    'sender.codeDesc': 'After scanning, the other device enters this 6-digit code so we can be sure only the right device joins the room.',
    'sender.codeNote': 'Only give this code to the device you want to exchange files and text with. Each time you press “New code”, the previous code becomes invalid.',
    'sender.roomCodeLabel': 'Room code',
    'sender.ttlLabel': 'Room validity',
    'sender.ttlValue': 'For {ttl} after pages are closed',
    'sender.how1': 'The other device scans the QR with its phone camera or from the “Join room” page.',
    'sender.how2': 'The room page opens and it enters the code above.',
    'sender.how3': 'As soon as it is confirmed, this page turns into the shared room; from then on both of you send and receive.',
    'sender.noAltLinks': 'No other link was found for this network.',
    'sender.linkCopiedShort': 'Link copied.',
    'sender.codeCreating': 'Creating code…',
    'sender.codeRegenerated': 'A new security code was created; the previous code is no longer valid.',
    'sender.codeFailed': 'Could not create a new code.',
    'sender.confirmCloseTitle': 'Close the room?',
    'sender.confirmCloseWaiting': 'The QR code and security code stop working and nobody can join this room anymore.',
    'sender.confirmEndFiles': 'End & delete files',
    'sender.closeFailed': 'Could not close the room. Please try again.',
    'sender.endedTitle': 'Room closed',
    'sender.endedExpiredTitle': 'This room is no longer active',
    'sender.endedExpiredText': 'The room expired or the previous session is no longer valid. If you still have something to share, create a new room.',
    'sender.endedByMeText': 'You closed the room and its files were deleted from this device.',
    'sender.endedByPeerText': 'The other device closed this room and its files were deleted.',
    'sender.endedCode': 'Room code: ',

    // ---- guest flow (receiver.js) ----
    'receive.captureAria': 'Take a photo of the room QR',
    'receive.readingQr': 'Reading QR…',
    'receive.captureShort': 'Take a photo of the QR',
    'receive.captureWithCamera': 'Take a photo of the QR with the camera',
    'receive.qrReadToast': 'QR read; opening the room…',
    'receive.notDropFileQr': 'This QR is not a dropFile room code. Capture the room QR fully and clearly.',
    'receive.noQrInImage': 'No QR was found in the image. Take a clearer photo with enough light and the whole code in frame.',
    'receive.imageReadFailed': 'Could not read the image. Try again or enter the room code manually.',
    'receive.openCameraScan': 'Open camera and scan QR',
    'receive.scanTitle': 'Scan the room QR',
    'receive.scanLeadLive': 'Open the camera on this page and frame the QR on the host device’s screen; you will be taken to that room automatically.',
    'receive.scanLeadNative': 'Point your phone’s main camera at the QR on the host screen; the room link opens automatically. Or take a photo of the QR with the camera here.',
    'receive.insecureNote': 'Live in-browser scanning only works on HTTPS or localhost. On a plain local-network (HTTP) address, use “Take a photo of the QR” or your phone’s main camera.',
    'receive.nativeHint': 'If you already scanned the QR with your phone’s main camera, you are on the room page now; you do not need this page.',
    'receive.roomCodeLabel': 'Room code',
    'receive.roomCodeHint': 'The 8-character code is shown on the host device’s screen, right under the QR code.',
    'receive.continue': 'Continue',
    'receive.roomCodeLength': 'The room code must be 8 characters (no I, O, 0 or 1).',
    'receive.roomCodeEmpty': 'Enter the room code; for example K7M2-P9QX.',
    'receive.orEnterCode': 'Or enter the room code',
    'receive.roomCodeLead': 'If the camera is not available or the QR was not read, read the room code from the host device’s screen and type it here.',
    'receive.tipsTitle': 'For a smooth connection',
    'receive.tipsLead': 'If the room page does not open or the code is rejected, check these:',
    'receive.tip1': 'Both devices must be on the same network (Wi-Fi or hotspot). A guest network or VPN can block the connection.',
    'receive.tip2': 'The 6-digit security code is the one shown on the host device’s screen; it is different from the room code.',
    'receive.tip3': 'If the security code was entered wrong several times, ask the host to press “New code”.',
    'receive.eyebrow': 'Join room',
    'receive.pageTitle': 'Join a shared room',
    'receive.pageLead': 'Scan the room QR or enter the room code; after confirming the 6-digit security code you enter the room, and from then on both devices can send and receive text and files.',

    'join.invalidCodeTitle': 'Invalid room code',
    'join.invalidCodeText': 'The link is incomplete or the room code is wrong. Scan the room QR again or enter the room code manually.',
    'join.backToJoin': 'Back to the join page',
    'join.checking': 'Checking room…',
    'join.bootNetText': 'Make sure you are on the same network as the host device and that dropFile is running on the host.',
    'join.missingTitle': 'This room was not found',
    'join.missingText': 'The room may have been closed or the room code may be wrong. Ask the host to create a new room and show the new QR.',
    'join.alreadyPairedTitle': 'This room already has two devices',
    'join.alreadyPairedText': 'The room “{name}” is already connected to another device. If that is you, open the room page in the same browser as before. Otherwise ask the host to create a new room and show the new QR.',
    'join.namePlaceholder': 'e.g. Sara’s phone',
    'join.otpDigitAria': 'Security code digit {n}',
    'join.otpGroupAria': '6-digit security code',
    'join.submit': 'Confirm & enter room',
    'join.checkingCode': 'Checking code…',
    'join.lockedButton': 'Entry is temporarily locked',
    'join.lockFinished': 'The lock is over. You can enter the code again; if you do not know it, ask the host to press “New code”.',
    'join.lockCountdown': 'To prevent guessing, try again in {time} or ask the host to refresh the security code.',
    'join.nameLabel': 'Your device’s name',
    'join.otpLabel': '6-digit security code',
    'join.lockedError': 'Code entry is locked for a moment; please wait.',
    'join.codeMustBe6': 'The security code must be exactly 6 digits.',
    'join.pairedToast': 'You joined the room; from now on you can send and receive text and files.',
    'join.alreadyPairedShort': 'This room already has two devices.',
    'join.invalidCodeFallback': 'The security code is incorrect.',
    'join.connectFailed': 'Could not connect. Please try again.',
    'join.backToOther': 'Join another room',
    'join.eyebrow': 'Confirm connection',
    'join.requestingTo': 'Request to join the room of',
    'join.roomCodeInline': ' · Room code ',
    'join.secureChip': 'Secure connection',
    'join.stepQrDone': 'QR scanned',
    'join.stepCode': 'Confirm with security code',
    'join.codeHeading': 'Enter the 6-digit security code',
    'join.codeDesc': 'This code is shown on the host device’s screen. Entering it ensures only approved devices join the room.',
    'join.helpSummary': 'Can’t find the security code?',
    'join.helpText': 'The 6-digit security code is shown large in the middle of the host screen and is different from the “room code” (like K7M2-P9QX). If you cannot see it or it expired, ask the host to press “New code”.',
    'join.wrongRoom': 'Wrong room? ',
    'join.goneExpiredTitle': 'This room is no longer active',
    'join.goneByMe': 'You closed the room; the shared files were deleted and access to the room ended for both devices.',
    'join.goneByPeer': 'The other device closed the room and its files were deleted. If you have not downloaded something yet, ask the host to create a new room.',
    'join.goneExpiredText': 'The room expired or access is no longer valid. To continue, ask the host to create a new room or create one yourself.',

    // ---- shared room (room.js) ----
    'room.title': 'Shared room | dropFile',
    'room.unreadTitle': '({n}) new item | dropFile',
    'room.online': 'Online',
    'room.offline': 'Offline',
    'room.endRoom': 'End room',
    'room.secureWith': 'Secure connection with',
    'room.roomCodeInline': ' · Room code ',
    'room.reconnect': 'Reconnect',
    'room.connectionLost': 'Connection to the server was lost; reconnecting…',
    'room.textPlaceholder': 'Write a message, link or note to send to the other device…',
    'room.textAria': 'Text to send',
    'room.sendText': 'Send text',
    'room.charCount': '{n} of {max}',
    'room.textTitle': 'Send text',
    'room.textDesc': 'Type it and the other device sees it instantly; it stays in the room list for you too.',
    'room.fileInputAria': 'Choose files to send',
    'room.dropTitle': 'Choose files',
    'room.dropSub': 'or drop them here on a computer',
    'room.fileTitle': 'Send files',
    'room.fileDesc': 'Any file type: photos, videos, PDFs, archives, apps and more — in both directions.',
    'room.tabAll': 'All',
    'room.tabText': 'Text',
    'room.tabFile': 'Files',
    'room.itemsTitle': 'Room items',
    'room.filterAria': 'Filter room items',
    'room.eyebrow': 'Shared room active',
    'room.limitHint': 'Max file size: {size} · You can send several files in a row. If you copied an image, you can paste it right here too.',
    'room.presenceHintOnline': '{name} is online; you can send and receive new items at any time.',
    'room.presenceHintOffline': 'The other device is temporarily disconnected; room items are kept and shown again once it reconnects.',
    'room.statsOne': '{n} item in this room',
    'room.statsMany': '{n} items in this room',
    'room.statsFiles': ' · {size} of files',
    'room.statsEmpty': 'Nothing has been shared in this room yet.',
    'room.emptyTitle': 'No items in the room yet',
    'room.emptyText': 'As soon as either device writes a message or sends a file, it appears here instantly and both of you can copy, preview or download it.',
    'room.emptyTextFilter': 'No text in the room',
    'room.emptyTextFilterText': 'Only files have been shared in this room; select the “All” tab to see everything.',
    'room.emptyFileFilter': 'No files in the room',
    'room.emptyFileFilterText': 'Only text has been shared in this room; select the “All” tab to see everything.',
    'room.fromMe': 'Sent by you',
    'room.fromPeer': 'From {name}',
    'room.copiedToast': 'Text copied.',
    'room.copiedBtn': 'Copied',
    'room.expand': 'Show full text',
    'room.collapse': 'Show less',
    'room.kindText': 'Text',
    'room.characters': '{n} characters',
    'room.savedChip': 'Saved',
    'room.downloadedChip': 'Downloaded',
    'room.previewTitle': 'Preview {name}',
    'room.textLoading': 'Loading text…',
    'room.textEmpty': '(empty file)',
    'room.textLoadFailed': 'Could not read the text. Download the file instead.',
    'room.previewUnavailable': 'This file type cannot be previewed; please download it.',
    'room.downloadFile': 'Download file',
    'room.openNewTab': 'Open in new tab',
    'room.closePreviewAria': 'Close preview',
    'room.sending': 'Sending…',
    'room.emptyTextWarn': 'Write something to send first.',
    'room.socketDown': 'Not connected to the server; try again in a moment.',
    'room.textTooLong': 'The text is longer than allowed (max {max} characters).',
    'room.textSent': 'Text sent.',
    'room.textSendFailed': 'Could not send the text. Please try again.',
    'room.fileTooBig': '“{name}” is larger than the limit ({size}) and was not selected.',
    'room.uploadSingle': '“{name}” sent.',
    'room.uploadBatchOne': '1 file sent successfully.',
    'room.uploadBatchMany': '{n} files sent successfully.',
    'room.uploadConnLost': 'Connection lost; try again.',
    'room.uploadFailed': 'File upload failed.',
    'room.uploadConnError': 'Lost connection to the server; try again.',
    'room.queueMeta': '{size} · {percent}%',
    'room.queueQueued': '{size} · queued',
    'room.remove': 'Remove',
    'room.cancel': 'Cancel',
    'room.cancelAria': 'Cancel sending {name}',
    'room.queueHead': 'File upload queue',
    'room.closeConfirmTitle': 'Close the shared room?',
    'room.closeConfirmMessage': 'Closing the room deletes all its files from the host device and the other device loses access to them. Any upload in progress is cancelled.',
    'room.closeConfirmOk': 'End & delete files',
    'room.closeFailed': 'Could not close the room. Please try again.',
    'room.incomingText': 'A new text arrived from the other device.',
    'room.incomingFile': 'A new file arrived from the other device: {name}',
    'room.incomingBatch': '{n} new items arrived from the other device; {parts}.',
    'room.filePartOne': '1 file',
    'room.filePartMany': '{n} files',
    'room.textPartOne': '1 text',
    'room.textPartMany': '{n} texts',
    'room.partJoin': ' and ',

    // ---- scanner ----
    'scanner.videoAria': 'Camera preview for QR scanning',
    'scanner.openingCamera': 'Opening camera…',
    'scanner.photoAria': 'Take a photo of the QR',
    'scanner.closeAria': 'Close scanner',
    'scanner.photoBtn': 'Take a photo of the QR',
    'scanner.eyebrow': 'Scan QR',
    'scanner.title': 'Place the QR inside the frame',
    'scanner.hint': 'If the camera does not open, scan the QR with your phone’s main camera or go back to the join page and enter the room code.',
    'scanner.notDropFile': 'This QR is not a dropFile room code. Scan the room QR.',
    'scanner.readingImage': 'Reading QR from the image…',
    'scanner.noQrInImage': 'No QR was found in the image. Take a clearer photo or scan with your phone’s main camera.',
    'scanner.imageReadFailed': 'Could not read the image. Try again.',
    'scanner.liveUnavailableOverlay': 'Live camera scanning is not available on this connection. Use the “Take a photo of the QR” button.',
    'scanner.liveNeedsHttps': 'Live scanning requires the page to be opened over HTTPS or localhost.',
    'scanner.keepInFrame': 'Keep the room QR inside the frame; connection happens automatically.',
    'scanner.cameraFailedStatus': 'The camera did not open; you can take a photo with the button below.',
    'scanner.cameraDenied': 'Camera permission was denied. Allow it in browser settings or use “Take a photo of the QR”.',
    'scanner.cameraNotFound': 'No camera was found on this device. Scan the QR with your phone’s main camera or enter the room code.',
    'scanner.cameraBusy': 'The camera is unavailable; another app may be using it. Close it and try again.',
    'scanner.cameraOpenFailed': 'Could not open the camera. Use “Take a photo of the QR” or your phone’s main camera.',
    'scanner.unavailableToast': 'Live scanning is not available on this connection; use “Take a photo of the QR”.',

    // ---- router ----
    'route.sendTitle': 'Create room | dropFile',
    'route.receiveTitle': 'Join room | dropFile',
    'route.roomTitle': 'Shared room | dropFile',
    'route.notFoundTitle': 'Page not found | dropFile',
    'notFound.title': 'This page was not found',
    'notFound.text': 'The address you opened does not exist or has moved. You can start from the home page and create a new room.',
    'app.crashTitle': 'Something went wrong',
    'app.crashText': 'Could not show this page. Reload the page.',
    'app.reload': 'Reload'
  }
};

/** Returns the active language code ('fa' or 'en'). */
export function getLang() {
  return current;
}

export function isRtl(lang = current) {
  return lang === 'fa';
}

export function hasKey(key, lang = current) {
  return Boolean(MESSAGES[lang] && Object.prototype.hasOwnProperty.call(MESSAGES[lang], key));
}

/**
 * Translates `key` into the active language, replacing `{name}` placeholders
 * with `params.name`. Falls back to Persian, then to the key itself.
 */
export function t(key, params = {}) {
  const table = MESSAGES[current] || MESSAGES.fa;
  let template = table[key];
  if (template === undefined) template = MESSAGES.fa[key];
  if (template === undefined) return key;
  if (!params || typeof params !== 'object') return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => {
    const value = params[name];
    return value === undefined || value === null ? '' : String(value);
  });
}

/** Locale tag for Intl APIs (fa-IR or en-US). */
export function localeTag(lang = current) {
  return lang === 'fa' ? 'fa-IR' : 'en-US';
}

/** Number formatting that respects the active language's digits. */
export function formatNum(value, options = {}) {
  try {
    return new Intl.NumberFormat(localeTag(), options).format(Number(value) || 0);
  } catch {
    return String(value);
  }
}

export function applyDocumentLanguage(lang = current) {
  const root = document.documentElement;
  root.setAttribute('lang', lang);
  root.setAttribute('dir', isRtl(lang) ? 'rtl' : 'ltr');
}

/**
 * Fills static shell markup: elements with `data-i18n` get their textContent,
 * and `data-i18n-aria-label`, `data-i18n-title`, `data-i18n-alt`,
 * `data-i18n-placeholder` and `data-i18n-content` set those attributes.
 */
export function applyStaticI18n(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  const attrMap = {
    i18nAriaLabel: 'aria-label',
    i18nTitle: 'title',
    i18nAlt: 'alt',
    i18nPlaceholder: 'placeholder',
    i18nContent: 'content'
  };
  for (const [dataKey, attr] of Object.entries(attrMap)) {
    for (const el of root.querySelectorAll(`[data-${dataKey.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}]`)) {
      el.setAttribute(attr, t(el.dataset[dataKey]));
    }
  }
}

function refreshLangToggle() {
  const button = document.getElementById('langToggle');
  if (!button) return;
  const label = button.querySelector('#langToggleText') || button;
  label.textContent = t('shell.langToggleLabel');
  button.setAttribute('aria-label', t('shell.langToggleAria'));
  button.setAttribute('title', t('shell.langToggleTitle'));
}

/**
 * Switches the UI language, persists it and notifies listeners through the
 * `dropfile:langchange` window event so the active view can re-render.
 */
export function setLang(value, { persist = true } = {}) {
  const next = normalizeLang(value) || 'fa';
  current = next;
  applyDocumentLanguage(next);
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage may be blocked; the choice still applies for this page.
    }
  }
  applyStaticI18n(document);
  refreshLangToggle();
  try {
    window.dispatchEvent(new CustomEvent('dropfile:langchange', { detail: { lang: next } }));
  } catch {
    // Ignore environments without CustomEvent.
  }
  return next;
}

/** Applies the detected language to the document and static shell. */
export function initI18n() {
  applyDocumentLanguage(current);
  applyStaticI18n(document);
  refreshLangToggle();
}

export function supportedLanguages() {
  return [...SUPPORTED];
}

// Exposed for tests / tooling that verify both languages have the same keys.
export { MESSAGES };
