// =============================================================================
//  SSRF-защита для исходящих запросов (SEO-аудит и т.п.).
//
//  Проблема: если разрешить fetch любого URL, пользователь может заставить
//  сервер стучаться во внутреннюю сеть (127.0.0.1:3000, 172.17.0.1:5432,
//  Docker network и т.д.) и читать метаданные/внутренние сервисы (SSRF).
//
//  Защита:
//   1. Только http/https (блокируем file:, gopher:, ftp: и т.п.).
//   2. Только публичные хосты: блокируем localhost, *.local, *.internal
//      и все частные/loopback/link-local/multicast IP (v4 и v6).
//   3. Хост-имя резолвится самостоятельно, и проверяется КАЖДЫЙ адрес
//      (защита от DNS-rebinding, когда имя даёт публичный IP, но потом
//      переключится на приватный).
//   4. Редиректы обрабатываются вручную — каждый следующий URL проверяется
//      той же функцией, поэтому "прыжок" на внутренний адрес блокируется.
// =============================================================================
const dns = require("dns").promises;
const net = require("net");

// Приводит IPv4-mapped IPv6 к IPv4. Node нормализует
// http://[::ffff:127.0.0.1]/ в ::ffff:7f00:1, поэтому одной dotted-формы мало.
function toV4(ip) {
  if (net.isIP(ip) === 4) return ip;
  const dotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(ip);
  if (dotted) return dotted[1];
  const hex = /^::ffff:(?:0:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return null;
}

// true, если IP приватный/loopback/link-local/multicast/резервированный.
function isPrivateIp(ip) {
  if (net.isIP(ip) === 0) return true; // не IP — считаем небезопасным
  if (ip === "0.0.0.0" || ip === "::" || ip === "::0") return true;

  const v4 = toV4(ip);
  if (!v4) {
    const s = ip.toLowerCase();
    // Любой ::ffff: — mapped IPv4; dotted/hex разобраны выше, остальные
    // (например ::ffff:0:0:0) тоже не публичны.
    if (s.startsWith("::ffff:")) return true;
    // Глобальный unicast — только 2000::/3; всё остальное (::1, fe80, fc/fd,
    // ff, NAT64 64:ff9b, 6to4 2002) запрещаем.
    if (!/^[23]/.test(s)) return true;
    if (s.startsWith("2001:db8")) return true; // документация
    if (s.startsWith("2001:10") || s.startsWith("2001:20")) return true; // ORCHID
    if (s.startsWith("2002:")) return true; // 6to4
    return false;
  }

  const [a, b, c] = v4.split(".").map(Number);
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 bench
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a >= 224) return true; // multicast 224/4 + резерв
  return false;
}

// Проверяет URL и возвращает нормализованный URL или бросает Error.
async function assertPublicUrl(rawUrl) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error("недопустимый URL");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error(`протокол ${u.protocol.replace(":", "")} запрещён (только http/https)`);
  }
  const host = (u.hostname || "").replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) throw new Error("нет хоста в URL");

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localdomain") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa")
  ) {
    throw new Error("локальный хост запрещён");
  }

  if (net.isIP(host) === 4 || net.isIP(host) === 6) {
    if (isPrivateIp(host)) throw new Error(`приватный адрес запрещён: ${host}`);
    return u;
  }

  // hostname — резолвим все A/AAAA и проверяем каждый (DNS-rebinding guard).
  let addrs;
  try {
    addrs = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error(`не удалось разрешить хост: ${host}`);
  }
  if (!addrs.length) throw new Error(`нет адресов у хоста: ${host}`);
  for (const a of addrs) {
    if (isPrivateIp(a.address)) {
      throw new Error(`хост ${host} указывает на приватный адрес ${a.address} — запрещено`);
    }
  }
  return u;
}

// fetch с SSRF-защитой: ручные редиректы, каждый переход проверяется.
async function fetchPublic(url, { redirects = 5, timeoutMs = 15000, headers = {} } = {}) {
  let current = url;
  for (let i = 0; i <= redirects; i++) {
    const safe = await assertPublicUrl(current);
    const resp = await fetch(safe, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "NeoBrain-Audit/1.0", ...headers },
    });
    if ([301, 302, 303, 307, 308].includes(resp.status)) {
      const loc = resp.headers.get("location");
      if (!loc) return resp;
      current = new URL(loc, safe).toString();
      continue;
    }
    return resp;
  }
  throw new Error("слишком много редиректов");
}

module.exports = { assertPublicUrl, isPrivateIp, fetchPublic };
