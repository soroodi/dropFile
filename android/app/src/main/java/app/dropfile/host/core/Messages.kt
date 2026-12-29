// Server-side bilingual messages (English / Persian), ported from src/messages.js.
// English is the default; Persian is returned when requested via ?lang=fa,
// the X-Lang header or Accept-Language.

package app.dropfile.host.core

import java.util.Locale
import kotlin.math.roundToLong

object DropFileMessages {
    val fa: Map<String, String> = mapOf(
        "roomNotFound" to "اتاق پیدا نشد یا بسته شده است.",
        "unauthorized" to "دسترسی معتبر نیست. لطفاً دوباره به اتاق وصل شو.",
        "forbiddenHostOnly" to "این کار فقط از دستگاه سازنده اتاق ممکن است.",
        "notPaired" to "این اتاق هنوز به دستگاه دوم وصل نشده است؛ بعد از پیوستن دستگاه دیگر می‌توانی بفرستی و دریافت کنی.",
        "emptyText" to "متنی برای ارسال وارد نشده است.",
        "textTooLong" to "متن طولانی‌تر از حد مجاز است (حداکثر {max} نویسه).",
        "roomFull" to "ظرفیت این اتاق برای موارد بیشتر تکمیل شده است. لطفاً اتاق جدیدی بساز.",
        "roomFullShort" to "ظرفیت این اتاق برای موارد بیشتر تکمیل شده است. برای ادامه، اتاق جدیدی بساز.",
        "roomBytesFull" to "حجم فایل‌های این اتاق به حد مجاز رسیده است. لطفاً اتاق جدیدی بساز.",
        "noFile" to "هیچ فایلی دریافت نشد.",
        "fileNotFound" to "فایل مورد نظر پیدا نشد یا حذف شده است.",
        "notPreviewable" to "این فایل قابل پیش‌نمایش نیست؛ لطفاً آن را دانلود کن.",
        "apiNotFound" to "مسیر مورد نظر پیدا نشد.",
        "fileTooLarge" to "حجم فایل بیشتر از حد مجاز است (حداکثر {limit} برای هر فایل).",
        "tooManyFiles" to "تعداد فایل‌های ارسالی در یک درخواست بیش از حد مجاز است.",
        "uploadError" to "ارسال فایل ناموفق بود. لطفاً دوباره تلاش کن.",
        "bodyTooLarge" to "حجم درخواست بیش از حد مجاز است.",
        "badJson" to "ساختار درخواست معتبر نیست.",
        "internalError" to "خطای داخلی سرور رخ داد. لطفاً دوباره تلاش کن.",
        "serverBusy" to "ظرفیت اتاق‌های فعال تکمیل است. لطفاً کمی بعد دوباره تلاش کن.",
        "tooManyRooms" to "تعداد اتاق‌های فعال این دستگاه زیاد است. ابتدا اتاق‌های قبلی را ببند.",
        "alreadyPairedShort" to "این اتاق هم‌اکنون به یک دستگاه دیگر متصل است.",
        "alreadyPairedLong" to "این اتاق هم‌اکنون به یک دستگاه دیگر متصل است. برای اتصال دستگاه جدید، اتاق فعلی را ببند و اتاق تازه‌ای بساز.",
        "pairLocked" to "تلاش‌های نادرست زیاد بود. لطفاً {seconds} ثانیه دیگر دوباره تلاش کن یا از میزبان بخواه کد امنیتی را تازه کند.",
        "pairLockedOut" to "کد امنیتی {max} بار نادرست وارد شد. برای جلوگیری از حدس زدن، ورود کد برای مدتی قفل شد. از میزبان بخواه کد را تازه کند یا بعداً دوباره تلاش کن.",
        "invalidCode" to "کد امنیتی نادرست است. {left} تلاش دیگر باقی مانده است.",
        "defaultHostName" to "میزبان",
        "defaultGuestName" to "دستگاه دوم",
        "defaultDeviceName" to "دستگاه",
        "unknown" to "نامشخص"
    )

    val en: Map<String, String> = mapOf(
        "roomNotFound" to "Room not found or already closed.",
        "unauthorized" to "Invalid access. Please reconnect to the room.",
        "forbiddenHostOnly" to "Only the device that created the room can do this.",
        "notPaired" to "This room is not paired with a second device yet; you can send and receive once the other device joins.",
        "emptyText" to "No text was entered to send.",
        "textTooLong" to "The text is too long (maximum {max} characters).",
        "roomFull" to "This room has reached its item limit. Please create a new room.",
        "roomFullShort" to "This room has reached its item limit. Create a new room to continue.",
        "roomBytesFull" to "This room has reached its storage limit. Please create a new room.",
        "noFile" to "No file was received.",
        "fileNotFound" to "The requested file was not found or has been deleted.",
        "notPreviewable" to "This file cannot be previewed; please download it.",
        "apiNotFound" to "The requested route was not found.",
        "fileTooLarge" to "The file is larger than allowed (maximum {limit} per file).",
        "tooManyFiles" to "Too many files in one request.",
        "uploadError" to "File upload failed. Please try again.",
        "bodyTooLarge" to "The request body is too large.",
        "badJson" to "The request body is not valid JSON.",
        "internalError" to "An internal server error occurred. Please try again.",
        "serverBusy" to "All active room slots are in use. Please try again shortly.",
        "tooManyRooms" to "This device has too many active rooms. Close the previous rooms first.",
        "alreadyPairedShort" to "This room is already connected to another device.",
        "alreadyPairedLong" to "This room is already connected to another device. To connect a new device, close the current room and create a new one.",
        "pairLocked" to "Too many wrong attempts. Please try again in {seconds} seconds or ask the host to refresh the security code.",
        "pairLockedOut" to "The security code was entered wrong {max} times. To prevent guessing, code entry is locked for a while. Ask the host to refresh the code or try again later.",
        "invalidCode" to "The security code is incorrect. {left} attempts remaining.",
        "defaultHostName" to "Host",
        "defaultGuestName" to "Second device",
        "defaultDeviceName" to "Device",
        "unknown" to "unknown"
    )

    fun normalizeLang(value: String?): String? {
        val raw = (value ?: "").trim().lowercase(Locale.ROOT)
        if (raw.isEmpty()) return null
        if (raw == "fa" || raw.startsWith("fa-") || raw == "per" || raw == "pes") return "fa"
        if (raw == "en" || raw.startsWith("en-")) return "en"
        return null
    }

    fun langFromAcceptLanguage(header: String?): String? {
        if (header == null) return null
        for (part in header.split(',')) {
            val pieces = part.split(';').map { it.trim() }
            val tag = pieces.firstOrNull() ?: continue
            var quality = 1.0
            for (param in pieces.drop(1)) {
                if (param.lowercase(Locale.ROOT).startsWith("q=")) {
                    val value = param.substring(2).toDoubleOrNull()
                    if (value != null) quality = value
                }
            }
            if (quality <= 0.0) continue
            val lang = normalizeLang(tag)
            if (lang != null) return lang
        }
        return null
    }

    /** Picks the response language from `?lang=`, `X-Lang` or `Accept-Language` (default en). */
    fun resolveLang(query: Map<String, String>, headers: Map<String, String>): String {
        normalizeLang(query["lang"])?.let { return it }
        normalizeLang(headers["x-lang"])?.let { return it }
        langFromAcceptLanguage(headers["accept-language"])?.let { return it }
        return "en"
    }

    fun formatNumber(lang: String, value: Int): String {
        val grouped = String.format(Locale.US, "%,d", value)
        if (lang != "fa") return grouped
        val digits = "۰۱۲۳۴۵۶۷۸۹"
        val out = StringBuilder(grouped.length)
        for (ch in grouped) {
            when {
                ch in '0'..'9' -> out.append(digits[ch - '0'])
                ch == ',' -> out.append('٬')
                else -> out.append(ch)
            }
        }
        return out.toString()
    }

    fun formatLimit(bytes: Long, lang: String = "en"): String {
        val gb = 1024L * 1024L * 1024L
        val mb = 1024L * 1024L
        if (bytes >= gb) {
            val value = bytes.toDouble() / gb.toDouble()
            val shown = if (value == Math.floor(value)) value.toLong().toString() else String.format(Locale.US, "%.1f", value)
            return if (lang == "fa") "$shown گیگابایت" else "$shown GB"
        }
        val shown = (bytes.toDouble() / mb.toDouble()).roundToLong()
        return if (lang == "fa") "$shown مگابایت" else "$shown MB"
    }

    // Escaped closing brace matters: Android's ICU regex (unlike the desktop JVM)
    // rejects a literal "}" that does not close a quantifier.
    private val placeholder = Regex("\\{(\\w+)\\}")

    /** Translates `key` for `lang`, replacing `{name}` placeholders. */
    fun t(lang: String, key: String, params: Map<String, Any?> = emptyMap()): String {
        val table = if (lang == "en") en else fa
        val template = table[key] ?: fa[key] ?: key
        if (params.isEmpty()) return template
        return placeholder.replace(template) { match ->
            val name = match.groupValues[1]
            if (!params.containsKey(name)) return@replace ""
            when (val value = params[name]) {
                null -> ""
                is Int -> formatNumber(lang, value)
                is Long -> value.toString()
                is Double -> value.toString()
                else -> value.toString()
            }
        }
    }
}
