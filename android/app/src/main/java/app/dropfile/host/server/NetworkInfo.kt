// dropFile Host (Android) — enumerates the phone's LAN IPv4 addresses (Wi-Fi,
// hotspot, etc.) and ranks them for the QR / join URL. Mirrors the iOS
// Server/NetworkInfo.swift scoring so the same network wins on both platforms.

package app.dropfile.host.server

import app.dropfile.host.core.DropFileAddress
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Collections
import java.util.Locale

object NetworkInfo {
    private val virtualPatterns = listOf(
        "virtual", "vmware", "vbox", "docker", "wsl", "loopback", "tailscale",
        "zerotier", "wireguard", "hamachi", "radmin", "bluetooth", "utun", "tun", "tap",
        "awdl", "llw", "p2p", "dummy", "bridge", "veth"
    )

    private val excludedPrefixes = listOf(
        "lo", "pdp", "rmnet", "ccmni", "radio", "dummy", "sit", "ip6tnl", "tun", "tap",
        "ppp", "p2p", "awdl", "llw", "utun", "ipsec", "gif", "stf", "clat", "v4-",
        "bridge", "docker", "veth", "ifb", "gre", "erspan", "nlmon"
    )

    private fun isExcludedInterface(name: String): Boolean {
        val lower = name.lowercase(Locale.ROOT)
        if (lower == "lo") return true
        return excludedPrefixes.any { lower == it || lower.startsWith(it) }
    }

    private fun isVirtual(name: String): Boolean {
        val lower = name.lowercase(Locale.ROOT)
        return virtualPatterns.any { lower.contains(it) }
    }

    private fun isPrivateIPv4(ip: String): Boolean {
        val parts = ip.split('.').mapNotNull { it.toIntOrNull() }
        if (parts.size != 4) return false
        if (parts[0] == 10) return true
        if (parts[0] == 192 && parts[1] == 168) return true
        if (parts[0] == 172 && parts[1] in 16..31) return true
        return false
    }

    private fun addressScore(ip: String, virtual: Boolean): Int {
        var score: Int = when {
            ip.startsWith("192.168.") -> 100
            ip.startsWith("10.") -> 95
            isPrivateIPv4(ip) -> 90
            ip.startsWith("169.254.") -> 5
            else -> 70
        }
        if (virtual) score = minOf(score, 25) - 5
        return score
    }

    private class Entry(val name: String, val address: String, val virtual: Boolean, val score: Int)

    /** Usable IPv4 addresses of this device, best candidate first. */
    fun addresses(port: Int): List<DropFileAddress> {
        val entries = ArrayList<Entry>()
        val seen = HashSet<String>()
        val interfaces = try {
            Collections.list(NetworkInterface.getNetworkInterfaces())
        } catch (e: Exception) {
            emptyList<NetworkInterface>()
        }
        for (iface in interfaces) {
            try {
                if (!iface.isUp || iface.isLoopback) continue
                val name = iface.name ?: continue
                if (isExcludedInterface(name)) continue
                val virtual = isVirtual(name)
                for (address in Collections.list(iface.inetAddresses)) {
                    if (address !is Inet4Address) continue
                    if (address.isLoopbackAddress || address.isLinkLocalAddress || address.isAnyLocalAddress || address.isMulticastAddress) continue
                    val ip = address.hostAddress ?: continue
                    if (ip.isEmpty() || seen.contains(ip)) continue
                    seen.add(ip)
                    entries.add(Entry(name, ip, virtual, addressScore(ip, virtual)))
                }
            } catch (e: Exception) {
                // Interface disappeared while enumerating — skip it.
            }
        }
        entries.sortWith(compareByDescending<Entry> { it.score }.thenBy { it.name })
        return entries.mapIndexed { index, entry ->
            DropFileAddress(
                name = entry.name,
                address = entry.address,
                url = "http://${entry.address}:$port",
                recommended = index == 0,
                virtual = entry.virtual
            )
        }
    }
}
