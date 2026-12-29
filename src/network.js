'use strict';

const os = require('os');
const dgram = require('dgram');

const VIRTUAL_ADAPTER_RE = /(virtual|vmware|virtualbox|vbox|hyper-v|vethernet|wsl|docker|loopback|tailscale|zerotier|wireguard|hamachi|radmin|bluetooth|npcap|tun\d|tap\d|utun)/i;

let routeCache = { value: null, expiresAt: 0 };

function detectDefaultRouteAddress() {
  return new Promise((resolve) => {
    let settled = false;
    let socket;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      try {
        if (socket) socket.close();
      } catch {
        // Ignore close errors on an unconnected socket.
      }
      resolve(value || null);
    };

    try {
      socket = dgram.createSocket('udp4');
      socket.once('error', () => finish(null));
      socket.once('connect', () => {
        try {
          const address = socket.address().address;
          finish(address && address !== '0.0.0.0' ? address : null);
        } catch {
          finish(null);
        }
      });
      socket.connect(53, '8.8.8.8');
      setTimeout(() => finish(null), 400).unref();
    } catch {
      finish(null);
    }
  });
}

async function getDefaultRouteAddress() {
  const now = Date.now();
  if (routeCache.expiresAt > now) return routeCache.value;
  const value = await detectDefaultRouteAddress();
  routeCache = { value, expiresAt: now + 15_000 };
  return value;
}

function isVirtualAdapter(name) {
  return VIRTUAL_ADAPTER_RE.test(String(name || ''));
}

function isPrivateIPv4(ip) {
  return (
    /^192\.168\./.test(ip) ||
    /^10\./.test(ip) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
  );
}

function addressScore(ip, virtual, preferredIp) {
  let score;
  if (/^192\.168\./.test(ip)) score = 100;
  else if (/^10\./.test(ip)) score = 95;
  else if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score = 90;
  else if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) score = 60;
  else if (/^169\.254\./.test(ip)) score = 5;
  else score = 70;

  if (virtual) score = Math.min(score, 25) - 5;
  if (preferredIp && ip === preferredIp) score += 20;
  return score;
}

/**
 * Lists usable IPv4 addresses of this machine, best candidate first.
 * Virtual adapters (Docker, WSL, VPNs...) are included but ranked last.
 */
async function getAddresses(port) {
  const nets = os.networkInterfaces();
  const preferredIp = await getDefaultRouteAddress();
  const seen = new Set();
  const addresses = [];

  for (const [name, entries] of Object.entries(nets)) {
    for (const net of entries || []) {
      const family = typeof net.family === 'string' ? net.family : `IPv${net.family}`;
      if (family !== 'IPv4' || net.internal) continue;
      const ip = net.address;
      if (!ip || seen.has(ip)) continue;
      seen.add(ip);
      const virtual = isVirtualAdapter(name);
      addresses.push({
        name,
        address: ip,
        url: `http://${ip}:${port}`,
        virtual,
        private: isPrivateIPv4(ip),
        score: addressScore(ip, virtual, preferredIp)
      });
    }
  }

  addresses.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return addresses.map((item, index) => ({ ...item, recommended: index === 0 }));
}

function isLoopbackHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0' || host.endsWith('.localhost');
}

function hostnameFromHostHeader(hostHeader) {
  const raw = String(hostHeader || '').trim();
  if (!raw) return '';
  if (raw.startsWith('[')) return raw.slice(1, raw.indexOf(']'));
  return raw.replace(/:\d+$/, '');
}

function isLocalOnlyUrl(url) {
  try {
    return isLoopbackHost(new URL(url).hostname);
  } catch {
    return true;
  }
}

/**
 * Picks the origin that the other device should open (the QR / join URL).
 * - PUBLIC_URL wins when configured.
 * - If the room creator is browsing via localhost, the best LAN address is used.
 * - If the room creator already opened the app through a LAN address/hostname,
 *   that same origin is reused.
 */
async function pickBaseUrl(req, config, port) {
  if (config.publicUrl) return config.publicUrl;

  const hostHeader = req.get('host') || '';
  const hostname = hostnameFromHostHeader(hostHeader);
  const localRequest = !hostname || isLoopbackHost(hostname);

  if (!localRequest) return `${req.protocol}://${hostHeader}`;

  const addresses = await getAddresses(port);
  if (addresses.length) return addresses[0].url;
  return `http://localhost:${port}`;
}

module.exports = {
  getAddresses,
  pickBaseUrl,
  isLocalOnlyUrl,
  isLoopbackHost,
  isVirtualAdapter
};
