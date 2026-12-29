// Server-side bilingual messages (English / Persian), ported from src/messages.js.

import Foundation

public enum DropFileMessages {
    public static let fa: [String: String] = [
        "roomNotFound": "اتاق پیدا نشد یا بسته شده است.",
        "unauthorized": "دسترسی معتبر نیست. لطفاً دوباره به اتاق وصل شو.",
        "forbiddenHostOnly": "این کار فقط از دستگاه سازنده اتاق ممکن است.",
        "notPaired": "این اتاق هنوز به دستگاه دوم وصل نشده است؛ بعد از پیوستن دستگاه دیگر می‌توانی بفرستی و دریافت کنی.",
        "emptyText": "متنی برای ارسال وارد نشده است.",
        "textTooLong": "متن طولانی‌تر از حد مجاز است (حداکثر {max} نویسه).",
        "roomFull": "ظرفیت این اتاق برای موارد بیشتر تکمیل شده است. لطفاً اتاق جدیدی بساز.",
        "roomFullShort": "ظرفیت این اتاق برای موارد بیشتر تکمیل شده است. برای ادامه، اتاق جدیدی بساز.",
        "roomBytesFull": "حجم فایل‌های این اتاق به حد مجاز رسیده است. لطفاً اتاق جدیدی بساز.",
        "noFile": "هیچ فایلی دریافت نشد.",
        "fileNotFound": "فایل مورد نظر پیدا نشد یا حذف شده است.",
        "notPreviewable": "این فایل قابل پیش‌نمایش نیست؛ لطفاً آن را دانلود کن.",
        "apiNotFound": "مسیر مورد نظر پیدا نشد.",
        "fileTooLarge": "حجم فایل بیشتر از حد مجاز است (حداکثر {limit} برای هر فایل).",
        "tooManyFiles": "تعداد فایل‌های ارسالی در یک درخواست بیش از حد مجاز است.",
        "uploadError": "ارسال فایل ناموفق بود. لطفاً دوباره تلاش کن.",
        "bodyTooLarge": "حجم درخواست بیش از حد مجاز است.",
        "badJson": "ساختار درخواست معتبر نیست.",
        "internalError": "خطای داخلی سرور رخ داد. لطفاً دوباره تلاش کن.",
        "serverBusy": "ظرفیت اتاق‌های فعال تکمیل است. لطفاً کمی بعد دوباره تلاش کن.",
        "tooManyRooms": "تعداد اتاق‌های فعال این دستگاه زیاد است. ابتدا اتاق‌های قبلی را ببند.",
        "alreadyPairedShort": "این اتاق هم‌اکنون به یک دستگاه دیگر متصل است.",
        "alreadyPairedLong": "این اتاق هم‌اکنون به یک دستگاه دیگر متصل است. برای اتصال دستگاه جدید، اتاق فعلی را ببند و اتاق تازه‌ای بساز.",
        "pairLocked": "تلاش‌های نادرست زیاد بود. لطفاً {seconds} ثانیه دیگر دوباره تلاش کن یا از میزبان بخواه کد امنیتی را تازه کند.",
        "pairLockedOut": "کد امنیتی {max} بار نادرست وارد شد. برای جلوگیری از حدس زدن، ورود کد برای مدتی قفل شد. از میزبان بخواه کد را تازه کند یا بعداً دوباره تلاش کن.",
        "invalidCode": "کد امنیتی نادرست است. {left} تلاش دیگر باقی مانده است.",
        "defaultHostName": "میزبان",
        "defaultGuestName": "دستگاه دوم",
        "defaultDeviceName": "دستگاه",
        "unknown": "نامشخص"
    ]

    public static let en: [String: String] = [
        "roomNotFound": "Room not found or already closed.",
        "unauthorized": "Invalid access. Please reconnect to the room.",
        "forbiddenHostOnly": "Only the device that created the room can do this.",
        "notPaired": "This room is not paired with a second device yet; you can send and receive once the other device joins.",
        "emptyText": "No text was entered to send.",
        "textTooLong": "The text is too long (maximum {max} characters).",
        "roomFull": "This room has reached its item limit. Please create a new room.",
        "roomFullShort": "This room has reached its item limit. Create a new room to continue.",
        "roomBytesFull": "This room has reached its storage limit. Please create a new room.",
        "noFile": "No file was received.",
        "fileNotFound": "The requested file was not found or has been deleted.",
        "notPreviewable": "This file cannot be previewed; please download it.",
        "apiNotFound": "The requested route was not found.",
        "fileTooLarge": "The file is larger than allowed (maximum {limit} per file).",
        "tooManyFiles": "Too many files in one request.",
        "uploadError": "File upload failed. Please try again.",
        "bodyTooLarge": "The request body is too large.",
        "badJson": "The request body is not valid JSON.",
        "internalError": "An internal server error occurred. Please try again.",
        "serverBusy": "All active room slots are in use. Please try again shortly.",
        "tooManyRooms": "This device has too many active rooms. Close the previous rooms first.",
        "alreadyPairedShort": "This room is already connected to another device.",
        "alreadyPairedLong": "This room is already connected to another device. To connect a new device, close the current room and create a new one.",
        "pairLocked": "Too many wrong attempts. Please try again in {seconds} seconds or ask the host to refresh the security code.",
        "pairLockedOut": "The security code was entered wrong {max} times. To prevent guessing, code entry is locked for a while. Ask the host to refresh the code or try again later.",
        "invalidCode": "The security code is incorrect. {left} attempts remaining.",
        "defaultHostName": "Host",
        "defaultGuestName": "Second device",
        "defaultDeviceName": "Device",
        "unknown": "unknown"
    ]

    public static func normalizeLang(_ value: String?) -> String? {
        let raw = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if raw.isEmpty { return nil }
        if raw == "fa" || raw.hasPrefix("fa-") || raw == "per" || raw == "pes" { return "fa" }
        if raw == "en" || raw.hasPrefix("en-") { return "en" }
        return nil
    }

    public static func langFromAcceptLanguage(_ header: String?) -> String? {
        guard let header = header else { return nil }
        for part in header.split(separator: ",") {
            let pieces = part.split(separator: ";").map { $0.trimmingCharacters(in: .whitespaces) }
            guard let tag = pieces.first else { continue }
            var quality = 1.0
            for param in pieces.dropFirst() {
                if param.lowercased().hasPrefix("q="), let value = Double(param.dropFirst(2)) {
                    quality = value
                }
            }
            if quality <= 0 { continue }
            if let lang = normalizeLang(String(tag)) { return lang }
        }
        return nil
    }

    /// Picks the response language from `?lang=`, `X-Lang` or `Accept-Language` (default en).
    public static func resolveLang(query: [String: String], headers: [String: String]) -> String {
        if let lang = normalizeLang(query["lang"]) { return lang }
        if let lang = normalizeLang(headers["x-lang"]) { return lang }
        if let lang = langFromAcceptLanguage(headers["accept-language"]) { return lang }
        return "en"
    }

    public static func formatNumber(_ lang: String, _ value: Int) -> String {
        let formatter = NumberFormatter()
        formatter.locale = Locale(identifier: lang == "fa" ? "fa_IR" : "en_US")
        formatter.numberStyle = .decimal
        return formatter.string(from: NSNumber(value: value)) ?? String(value)
    }

    public static func formatLimit(_ bytes: Int64, lang: String = "fa") -> String {
        let gb: Int64 = 1024 * 1024 * 1024
        let mb: Int64 = 1024 * 1024
        if bytes >= gb {
            let value = Double(bytes) / Double(gb)
            let shown = value == value.rounded() ? String(Int64(value)) : String(format: "%.1f", value)
            return lang == "fa" ? "\(shown) گیگابایت" : "\(shown) GB"
        }
        let shown = Int64((Double(bytes) / Double(mb)).rounded())
        return lang == "fa" ? "\(shown) مگابایت" : "\(shown) MB"
    }

    /// Translates `key` for `lang`, replacing `{name}` placeholders.
    public static func t(_ lang: String, _ key: String, _ params: [String: Any] = [:]) -> String {
        let table = lang == "en" ? en : fa
        let template = table[key] ?? fa[key] ?? key
        guard !params.isEmpty else { return template }
        var out = ""
        var index = template.startIndex
        while index < template.endIndex {
            if template[index] == "{", let close = template[index...].firstIndex(of: "}") {
                let name = String(template[template.index(after: index)..<close])
                if let value = params[name] {
                    if let number = value as? Int {
                        out += formatNumber(lang, number)
                    } else if let number = value as? Int64 {
                        out += String(number)
                    } else if let number = value as? Double {
                        out += String(number)
                    } else {
                        out += String(describing: value)
                    }
                }
                index = template.index(after: close)
            } else {
                out.append(template[index])
                index = template.index(after: index)
            }
        }
        return out
    }
}
