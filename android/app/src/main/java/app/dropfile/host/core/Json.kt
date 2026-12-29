// dropFile Host (Android) — tiny dependency-free JSON encoder/decoder.
// The core package stays plain Kotlin/JVM so it can be unit-tested directly.

package app.dropfile.host.core

import java.util.Locale

class JsonParseException(message: String) : Exception(message)

object Json {
    /** Builds a JSON object preserving insertion order. */
    fun obj(vararg pairs: Pair<String, Any?>): Map<String, Any?> {
        val map = LinkedHashMap<String, Any?>(pairs.size)
        for ((key, value) in pairs) map[key] = value
        return map
    }

    fun encode(value: Any?): String {
        val out = StringBuilder()
        writeValue(out, value, 0)
        return out.toString()
    }

    fun parse(text: String): Any? {
        val parser = Parser(text)
        val value = parser.parseValue(0)
        parser.skipWhitespace()
        if (!parser.atEnd()) throw JsonParseException("Unexpected trailing characters")
        return value
    }

    private fun writeValue(out: StringBuilder, value: Any?, depth: Int) {
        if (depth > 64) throw IllegalArgumentException("JSON nesting too deep")
        when (value) {
            null -> out.append("null")
            is String -> writeString(out, value)
            is Boolean -> out.append(if (value) "true" else "false")
            is Int, is Long, is Short, is Byte -> out.append(value.toString())
            is Double -> out.append(formatDouble(value))
            is Float -> out.append(formatDouble(value.toDouble()))
            is Number -> out.append(value.toString())
            is Map<*, *> -> {
                out.append('{')
                var first = true
                for ((key, item) in value) {
                    if (!first) out.append(',')
                    first = false
                    writeString(out, key?.toString() ?: "null")
                    out.append(':')
                    writeValue(out, item, depth + 1)
                }
                out.append('}')
            }
            is Iterable<*> -> {
                out.append('[')
                var first = true
                for (item in value) {
                    if (!first) out.append(',')
                    first = false
                    writeValue(out, item, depth + 1)
                }
                out.append(']')
            }
            is Array<*> -> writeValue(out, value.asList(), depth)
            else -> writeString(out, value.toString())
        }
    }

    private fun formatDouble(value: Double): String {
        if (value.isNaN() || value.isInfinite()) return "null"
        if (value == Math.floor(value) && Math.abs(value) < 1e15) {
            return value.toLong().toString()
        }
        return value.toString()
    }

    private fun writeString(out: StringBuilder, value: String) {
        out.append('"')
        for (ch in value) {
            when (ch) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\b' -> out.append("\\b")
                '\u000C' -> out.append("\\f")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                else -> {
                    if (ch.code < 0x20) {
                        out.append(String.format(Locale.US, "\\u%04x", ch.code))
                    } else {
                        out.append(ch)
                    }
                }
            }
        }
        out.append('"')
    }

    private class Parser(private val text: String) {
        private var index = 0
        private var depth = 0

        fun atEnd(): Boolean = index >= text.length

        fun skipWhitespace() {
            while (index < text.length) {
                val ch = text[index]
                if (ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r') index++ else break
            }
        }

        fun parseValue(level: Int): Any? {
            if (level > 128) throw JsonParseException("JSON nesting too deep")
            skipWhitespace()
            if (index >= text.length) throw JsonParseException("Unexpected end of JSON")
            return when (val ch = text[index]) {
                '{' -> parseObject(level + 1)
                '[' -> parseArray(level + 1)
                '"' -> parseString()
                't' -> parseLiteral("true", true)
                'f' -> parseLiteral("false", false)
                'n' -> parseLiteral("null", null)
                else -> {
                    if (ch == '-' || (ch in '0'..'9')) parseNumber() else throw JsonParseException("Unexpected character '$ch'")
                }
            }
        }

        private fun parseLiteral(literal: String, value: Any?): Any? {
            if (!text.startsWith(literal, index)) throw JsonParseException("Invalid literal")
            index += literal.length
            return value
        }

        private fun parseObject(level: Int): Map<String, Any?> {
            val map = LinkedHashMap<String, Any?>()
            index++ // {
            skipWhitespace()
            if (index < text.length && text[index] == '}') {
                index++
                return map
            }
            while (true) {
                skipWhitespace()
                if (index >= text.length || text[index] != '"') throw JsonParseException("Expected object key")
                val key = parseString()
                skipWhitespace()
                if (index >= text.length || text[index] != ':') throw JsonParseException("Expected ':'")
                index++
                val value = parseValue(level)
                map[key] = value
                skipWhitespace()
                if (index >= text.length) throw JsonParseException("Unterminated object")
                when (text[index]) {
                    ',' -> index++
                    '}' -> {
                        index++
                        return map
                    }
                    else -> throw JsonParseException("Expected ',' or '}'")
                }
            }
        }

        private fun parseArray(level: Int): List<Any?> {
            val list = ArrayList<Any?>()
            index++ // [
            skipWhitespace()
            if (index < text.length && text[index] == ']') {
                index++
                return list
            }
            while (true) {
                list.add(parseValue(level))
                skipWhitespace()
                if (index >= text.length) throw JsonParseException("Unterminated array")
                when (text[index]) {
                    ',' -> index++
                    ']' -> {
                        index++
                        return list
                    }
                    else -> throw JsonParseException("Expected ',' or ']'")
                }
            }
        }

        private fun parseString(): String {
            if (text[index] != '"') throw JsonParseException("Expected string")
            index++
            val out = StringBuilder()
            while (index < text.length) {
                val ch = text[index++]
                when (ch) {
                    '"' -> return out.toString()
                    '\\' -> {
                        if (index >= text.length) throw JsonParseException("Bad escape")
                        when (val esc = text[index++]) {
                            '"' -> out.append('"')
                            '\\' -> out.append('\\')
                            '/' -> out.append('/')
                            'b' -> out.append('\b')
                            'f' -> out.append('\u000C')
                            'n' -> out.append('\n')
                            'r' -> out.append('\r')
                            't' -> out.append('\t')
                            'u' -> {
                                if (index + 4 > text.length) throw JsonParseException("Bad unicode escape")
                                val hex = text.substring(index, index + 4)
                                val code = hex.toIntOrNull(16) ?: throw JsonParseException("Bad unicode escape")
                                out.append(code.toChar())
                                index += 4
                            }
                            else -> throw JsonParseException("Bad escape '\\$esc'")
                        }
                    }
                    else -> {
                        if (ch.code < 0x20) throw JsonParseException("Control character in string")
                        out.append(ch)
                    }
                }
            }
            throw JsonParseException("Unterminated string")
        }

        private fun parseNumber(): Any {
            val start = index
            if (index < text.length && text[index] == '-') index++
            while (index < text.length && text[index] in '0'..'9') index++
            var isFloat = false
            if (index < text.length && text[index] == '.') {
                isFloat = true
                index++
                while (index < text.length && text[index] in '0'..'9') index++
            }
            if (index < text.length && (text[index] == 'e' || text[index] == 'E')) {
                isFloat = true
                index++
                if (index < text.length && (text[index] == '+' || text[index] == '-')) index++
                while (index < text.length && text[index] in '0'..'9') index++
            }
            val raw = text.substring(start, index)
            if (raw.isEmpty() || raw == "-") throw JsonParseException("Invalid number")
            if (!isFloat) raw.toLongOrNull()?.let { return it }
            return raw.toDoubleOrNull() ?: throw JsonParseException("Invalid number")
        }
    }
}
