// dropFile Host — enumerates the iPhone's LAN IPv4 addresses (Wi-Fi, Personal
// Hotspot bridge, etc.) and ranks them for the QR / join URL.

import Foundation
import Darwin

enum DropFileNetworkInfo {
    private static let virtualPatterns = [
        "virtual", "vmware", "vbox", "docker", "wsl", "loopback", "tailscale",
        "zerotier", "wireguard", "hamachi", "radmin", "bluetooth", "utun", "tun", "tap", "awdl", "llw"
    ]

    private static func isExcludedInterface(_ name: String) -> Bool {
        let lower = name.lowercased()
        if lower == "lo0" { return true }
        if lower.hasPrefix("pdp_ip") { return true } // cellular: unreachable from the LAN
        if lower.hasPrefix("awdl") || lower.hasPrefix("llw") { return true }
        if lower.hasPrefix("utun") || lower.hasPrefix("ipsec") || lower.hasPrefix("gif") || lower.hasPrefix("stf") { return true }
        return false
    }

    private static func isVirtual(_ name: String) -> Bool {
        let lower = name.lowercased()
        return virtualPatterns.contains { lower.contains($0) }
    }

    private static func isPrivateIPv4(_ ip: String) -> Bool {
        let parts = ip.split(separator: ".").compactMap { Int($0) }
        guard parts.count == 4 else { return false }
        if parts[0] == 10 { return true }
        if parts[0] == 192 && parts[1] == 168 { return true }
        if parts[0] == 172 && parts[1] >= 16 && parts[1] <= 31 { return true }
        return false
    }

    private static func addressScore(_ ip: String, virtual: Bool) -> Int {
        var score: Int
        if ip.hasPrefix("192.168.") {
            score = 100
        } else if ip.hasPrefix("10.") {
            score = 95
        } else if isPrivateIPv4(ip) {
            score = 90
        } else if ip.hasPrefix("169.254.") {
            score = 5
        } else {
            score = 70
        }
        if virtual { score = min(score, 25) - 5 }
        return score
    }

    /// Usable IPv4 addresses of this device, best candidate first.
    static func addresses(port: UInt16) -> [DropFileAddress] {
        var entries: [(name: String, address: String, virtual: Bool, score: Int)] = []
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return [] }
        defer { freeifaddrs(ifaddr) }

        var seen = Set<String>()
        var cursor: UnsafeMutablePointer<ifaddrs>? = first
        while let current = cursor {
            defer { cursor = current.pointee.ifa_next }
            let flags = Int32(current.pointee.ifa_flags)
            guard (flags & IFF_UP) != 0, (flags & IFF_LOOPBACK) == 0 else { continue }
            guard let addr = current.pointee.ifa_addr, addr.pointee.sa_family == UInt8(AF_INET) else { continue }
            let name = String(cString: current.pointee.ifa_name)
            if isExcludedInterface(name) { continue }

            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            let result = getnameinfo(
                addr,
                socklen_t(addr.pointee.sa_len),
                &host,
                socklen_t(host.count),
                nil,
                0,
                NI_NUMERICHOST
            )
            guard result == 0 else { continue }
            let ip = String(cString: host)
            guard !ip.isEmpty, !seen.contains(ip) else { continue }
            let virtual = isVirtual(name)
            seen.insert(ip)
            entries.append((name: name, address: ip, virtual: virtual, score: addressScore(ip, virtual: virtual)))
        }

        entries.sort { lhs, rhs in
            if lhs.score != rhs.score { return lhs.score > rhs.score }
            return lhs.name < rhs.name
        }
        return entries.enumerated().map { index, entry in
            DropFileAddress(
                name: entry.name,
                address: entry.address,
                url: "http://\(entry.address):\(port)",
                recommended: index == 0,
                virtual: entry.virtual
            )
        }
    }
}
