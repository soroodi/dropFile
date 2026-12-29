// dropFile Host — streaming multipart/form-data parser.
// Upload bodies are kept on disk and parsed in chunks so large files never
// have to fit in memory.

import Foundation

public struct DropFileMultipartFile {
    public let fieldName: String
    public let originalName: String
    public let tempURL: URL
    public let size: Int64
}

public enum DropFileMultipartParser {
    private static let chunkSize = 256 * 1024

    private static func uploadError() -> DropFileError {
        DropFileError(status: 400, code: "UPLOAD_ERROR", key: "uploadError")
    }

    /// Splits `headerValue` on `;` while respecting double quotes.
    private static func splitParams(_ value: String) -> [String] {
        var parts: [String] = []
        var current = ""
        var inQuotes = false
        var escaped = false
        for ch in value {
            if escaped {
                current.append(ch)
                escaped = false
                continue
            }
            if ch == "\\" && inQuotes {
                escaped = true
                continue
            }
            if ch == "\"" {
                inQuotes.toggle()
                current.append(ch)
                continue
            }
            if ch == ";" && !inQuotes {
                parts.append(current)
                current = ""
                continue
            }
            current.append(ch)
        }
        parts.append(current)
        return parts
    }

    private static func unquote(_ raw: String) -> String {
        var value = raw.trimmingCharacters(in: .whitespaces)
        if value.count >= 2 && value.hasPrefix("\"") && value.hasSuffix("\"") {
            value = String(value.dropFirst().dropLast())
        }
        return value
    }

    private static func decodeExtendedValue(_ raw: String) -> String? {
        // e.g. UTF-8''%D8%AA%D8%B5%D9%88%DB%8C%D8%B1.png
        guard let firstQuote = raw.firstIndex(of: "'"), let secondQuote = raw[raw.index(after: firstQuote)...].firstIndex(of: "'") else {
            return nil
        }
        let charset = raw[..<firstQuote].lowercased()
        let encoded = String(raw[raw.index(after: secondQuote)...])
        let decoded = encoded.removingPercentEncoding ?? encoded
        return charset.isEmpty || charset.contains("utf-8") || charset.contains("utf8") ? decoded : decoded
    }

    private struct Disposition {
        var name: String?
        var filename: String?
    }

    private static func parseDisposition(_ headerValue: String) -> Disposition {
        var result = Disposition()
        let params = splitParams(headerValue).dropFirst()
        var extendedFilename: String?
        for param in params {
            let trimmed = param.trimmingCharacters(in: .whitespaces)
            guard let eq = trimmed.firstIndex(of: "=") else { continue }
            let key = trimmed[..<eq].trimmingCharacters(in: .whitespaces).lowercased()
            let rawValue = String(trimmed[trimmed.index(after: eq)...])
            if key == "name" {
                result.name = unquote(rawValue)
            } else if key == "filename" {
                result.filename = unquote(rawValue)
            } else if key == "filename*" {
                extendedFilename = decodeExtendedValue(unquote(rawValue))
            }
        }
        if let ext = extendedFilename, !ext.isEmpty { result.filename = ext }
        return result
    }

    private static func decodeHeaderText(_ data: Data) -> String {
        if let utf8 = String(data: data, encoding: .utf8) { return utf8 }
        if let latin = String(data: data, encoding: .isoLatin1) {
            // Browsers send UTF-8 bytes; recover them if a client used latin1 escaping.
            if let recovered = String(data: Data(latin.unicodeScalars.map { UInt8(truncatingIfNeeded: $0.value) }), encoding: .utf8) {
                return recovered
            }
            return latin
        }
        return ""
    }

    public static func parse(
        fileURL: URL,
        boundary: String,
        maxFileSize: Int64,
        maxFiles: Int,
        tempDir: URL,
        limitText: String = ""
    ) throws -> [DropFileMultipartFile] {
        guard !boundary.isEmpty else { throw uploadError() }
        let boundaryMarker = Data("--\(boundary)".utf8)
        let nextBoundary = Data("\r\n--\(boundary)".utf8)
        let headerSeparator = Data("\r\n\r\n".utf8)
        guard boundaryMarker.count >= 3 else { throw uploadError() }

        try? FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true, attributes: nil)
        guard let handle = try? FileHandle(forReadingFrom: fileURL) else { throw uploadError() }
        defer { try? handle.close() }

        var buffer = Data()
        var eof = false

        func fill() throws {
            if eof { return }
            let chunk = try handle.read(upToCount: chunkSize) ?? Data()
            if chunk.isEmpty { eof = true } else { buffer.append(chunk) }
        }

        func drop(_ count: Int) {
            if count <= 0 { return }
            if count >= buffer.count {
                buffer = Data()
            } else {
                buffer = Data(buffer.dropFirst(count))
            }
        }

        var files: [DropFileMultipartFile] = []
        var currentURL: URL?
        var currentHandle: FileHandle?
        var currentSize: Int64 = 0
        var currentName = ""
        var currentField = ""
        var partCount = 0

        func closeCurrent() {
            if let writer = currentHandle {
                try? writer.close()
            }
            currentHandle = nil
            currentURL = nil
            currentSize = 0
            currentName = ""
            currentField = ""
        }

        func cleanup() {
            closeCurrent()
            for file in files {
                try? FileManager.default.removeItem(at: file.tempURL)
            }
            files.removeAll()
        }

        func writeCurrent(_ data: Data) throws {
            guard !data.isEmpty, let writer = currentHandle else { return }
            currentSize += Int64(data.count)
            if currentSize > maxFileSize {
                let error = DropFileError(
                    status: 413,
                    code: "FILE_TOO_LARGE",
                    key: "fileTooLarge",
                    params: ["limit": limitText]
                )
                throw error
            }
            try writer.write(contentsOf: data)
        }

        do {
            try fill()

            // 1. Find the opening boundary (skipping any preamble).
            while true {
                if let range = buffer.range(of: boundaryMarker) {
                    drop(range.lowerBound - buffer.startIndex)
                    break
                }
                if eof { throw uploadError() }
                if buffer.count > boundaryMarker.count - 1 {
                    let keep = boundaryMarker.count - 1
                    buffer = Data(buffer.suffix(keep))
                }
                try fill()
            }

            partsLoop: while true {
                while buffer.count < boundaryMarker.count + 2 && !eof {
                    try fill()
                }
                guard buffer.count >= boundaryMarker.count + 2, buffer.starts(with: boundaryMarker) else {
                    throw uploadError()
                }
                let b0 = buffer[buffer.startIndex + boundaryMarker.count]
                let b1 = buffer[buffer.startIndex + boundaryMarker.count + 1]
                if b0 == 0x2D && b1 == 0x2D { // "--" closing boundary
                    drop(boundaryMarker.count + 2)
                    break partsLoop
                }
                if !(b0 == 0x0D && b1 == 0x0A) {
                    throw uploadError()
                }
                drop(boundaryMarker.count + 2)

                // 2. Headers of this part.
                var headersData: Data?
                while true {
                    if let range = buffer.range(of: headerSeparator) {
                        headersData = Data(buffer[buffer.startIndex..<range.lowerBound])
                        drop(range.upperBound - buffer.startIndex)
                        break
                    }
                    if eof { throw uploadError() }
                    if buffer.count > 64 * 1024 { throw uploadError() }
                    try fill()
                }
                guard let headersBytes = headersData else { throw uploadError() }
                let headerText = decodeHeaderText(headersBytes)
                var disposition: Disposition?
                for line in headerText.components(separatedBy: "\r\n") where !line.isEmpty {
                    let lower = line.lowercased()
                    if lower.hasPrefix("content-disposition:") {
                        let value = String(line.dropFirst("content-disposition:".count))
                        disposition = parseDisposition(value)
                    }
                }
                guard let disp = disposition, let fieldName = disp.name else {
                    throw uploadError()
                }
                partCount += 1
                if partCount > maxFiles + 4 {
                    throw DropFileError(status: 400, code: "TOO_MANY_FILES", key: "tooManyFiles")
                }

                let isFilePart = fieldName == "files" && disp.filename != nil
                if isFilePart, let filename = disp.filename {
                    if files.count >= maxFiles {
                        throw DropFileError(status: 400, code: "TOO_MANY_FILES", key: "tooManyFiles")
                    }
                    let url = tempDir.appendingPathComponent(UUID().uuidString)
                    _ = FileManager.default.createFile(atPath: url.path, contents: nil)
                    guard let writer = try? FileHandle(forWritingTo: url) else {
                        try? FileManager.default.removeItem(at: url)
                        throw uploadError()
                    }
                    currentURL = url
                    currentHandle = writer
                    currentSize = 0
                    currentName = filename
                    currentField = fieldName

                    // 3. Stream this part's content until the next boundary.
                    while true {
                        if let range = buffer.range(of: nextBoundary) {
                            try writeCurrent(Data(buffer[buffer.startIndex..<range.lowerBound]))
                            // Keep the boundary marker ("--boundary") at the start.
                            let markerStart = range.lowerBound + 2
                            drop(markerStart - buffer.startIndex)
                            let finishedName = currentName
                            let finishedField = currentField
                            let finishedSize = currentSize
                            let finishedURL = currentURL
                            closeCurrent()
                            if let finishedURL = finishedURL {
                                files.append(DropFileMultipartFile(
                                    fieldName: finishedField,
                                    originalName: finishedName,
                                    tempURL: finishedURL,
                                    size: finishedSize
                                ))
                            }
                            continue partsLoop
                        }
                        let keep = nextBoundary.count - 1
                        if buffer.count > keep {
                            let writeCount = buffer.count - keep
                            try writeCurrent(Data(buffer[buffer.startIndex..<(buffer.startIndex + writeCount)]))
                            drop(writeCount)
                        }
                        if eof { throw uploadError() }
                        try fill()
                    }
                } else {
                    // Non-file field: skip its content.
                    while true {
                        if let range = buffer.range(of: nextBoundary) {
                            let markerStart = range.lowerBound + 2
                            drop(markerStart - buffer.startIndex)
                            continue partsLoop
                        }
                        let keep = nextBoundary.count - 1
                        if buffer.count > keep {
                            drop(buffer.count - keep)
                        }
                        if eof { throw uploadError() }
                        try fill()
                    }
                }
            }

            return files
        } catch {
            cleanup()
            throw error
        }
    }
}
