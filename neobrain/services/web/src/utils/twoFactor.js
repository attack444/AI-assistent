// =============================================================================
//  2FA TOTP (RFC 6238) без внешних зависимостей.
//
//  Секрет хранится в БД зашифрованным (AES-256-GCM, ключ из SESSION_SECRET),
//  recovery-коды — только HMAC-хеши. В API секрет отдаётся один раз при setup,
//  коды — один раз при enable; повторно их получить нельзя.
// =============================================================================
const crypto = require("crypto");
const config = require("../config");

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD = 30;
const DIGITS = 6;
const ISSUER = "NeoBrain";

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(input) {
  const clean = String(input || "").toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("некорректный base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateSecret(bytes = 20) {
  return base32Encode(crypto.randomBytes(bytes));
}

function hotp(secret, counter) {
  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24)
    | ((hmac[offset + 1] & 0xff) << 16)
    | ((hmac[offset + 2] & 0xff) << 8)
    | (hmac[offset + 3] & 0xff);
  return String(code % 10 ** DIGITS).padStart(DIGITS, "0");
}

function generateTotp(secret, now = Date.now()) {
  return hotp(secret, Math.floor(now / 1000 / PERIOD));
}

function verifyTotp(secret, token, { now = Date.now(), window = 1 } = {}) {
  const code = String(token || "").replace(/\s/g, "");
  if (!new RegExp(`^\\d{${DIGITS}}$`).test(code) || !secret) return false;
  const counter = Math.floor(now / 1000 / PERIOD);
  for (let i = -window; i <= window; i++) {
    const expected = hotp(secret, counter + i);
    if (crypto.timingSafeEqual(Buffer.from(code), Buffer.from(expected))) return true;
  }
  return false;
}

function keyUri({ account, secret, issuer = ISSUER }) {
  const label = encodeURIComponent(`${issuer}:${account || "account"}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(PERIOD),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function encryptionKey() {
  return crypto.createHash("sha256").update(String(config.sessionSecret || "dev")).digest();
}

function encryptSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(String(secret), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

function decryptSecret(payload) {
  const parts = String(payload || "").split(":");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("некорректный секрет 2FA");
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const data = Buffer.from(parts[3], "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

function generateRecoveryCodes(count = 8) {
  return Array.from({ length: count }, () => {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase();
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

function normalizeRecoveryCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function hashRecoveryCode(code) {
  return crypto
    .createHmac("sha256", String(config.sessionSecret || "dev"))
    .update(normalizeRecoveryCode(code))
    .digest("hex");
}

function verifyRecoveryCode(code, hashes = []) {
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length < 8) return -1;
  const digest = Buffer.from(hashRecoveryCode(code), "hex");
  for (let i = 0; i < hashes.length; i++) {
    const candidate = Buffer.from(String(hashes[i]), "hex");
    if (candidate.length === digest.length && crypto.timingSafeEqual(candidate, digest)) return i;
  }
  return -1;
}

function removeRecoveryCode(code, hashes = []) {
  const idx = verifyRecoveryCode(code, hashes);
  if (idx < 0) return null;
  return hashes.filter((_, i) => i !== idx);
}

module.exports = {
  generateSecret,
  generateTotp,
  verifyTotp,
  keyUri,
  encryptSecret,
  decryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  verifyRecoveryCode,
  removeRecoveryCode,
  PERIOD,
  DIGITS,
  ISSUER,
};
