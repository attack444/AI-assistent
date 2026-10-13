// =============================================================================
//  УПРАВЛЕНИЕ API-КЛЮЧАМИ (ТЗ п.5). Ключи живут в личном кабинете:
//
//    POST /api/integrations/keys        — создать ключ (name + срок жизни);
//    GET  /api/integrations/keys        — список своих ключей (без секрета);
//    POST /api/integrations/keys/:id/revoke — отозвать ключ (мягко, revokedAt).
//
//  Секрет отдаётся ОДИН раз при создании (nb_<32 hex>), дальше хранится
//  только SHA-256. В списке показываем только префикс (nb_abc12345…).
//  Публичные эндпоинты (audit/deploy/fix) читают заголовок
//  Authorization: Bearer <key> — см. integrationController.js.
// =============================================================================
const crypto = require("crypto");
const { z } = require("zod");
const prisma = require("../db");
const { recordEvent } = require("../utils/analytics");

const createKeySchema = z.object({
  name: z.string().min(1).max(80).optional(),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

const KEY_PREFIX = "nb_";

function sha256(s) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function publicKey(k) {
  return {
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    expiresAt: k.expiresAt,
    lastUsedAt: k.lastUsedAt,
    createdAt: k.createdAt,
    revokedAt: k.revokedAt,
  };
}

// Создать ключ. Возвращаем полный секрет один раз.
async function createKey(req, res) {
  const { name, expiresInDays } = req.body || {};
  const secret = KEY_PREFIX + crypto.randomBytes(16).toString("hex"); // nb_ + 32 hex
  const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * 86400000) : null;

  const key = await prisma.apiKey.create({
    data: {
      userId: req.user.id,
      name: (name || "Интеграция").slice(0, 80),
      tokenHash: sha256(secret),
      prefix: secret.slice(0, 11), // "nb_abc12345…"
      expiresAt,
    },
  });

  res.status(201).json({ ok: true, key: publicKey(key), secret });
  recordEvent(req, res, "api_key_created", { name: name || "" });
}

// Список своих ключей (без секрета).
async function listKeys(req, res) {
  const keys = await prisma.apiKey.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: "desc" },
  });
  res.json({ keys: keys.map(publicKey) });
}

// Отозвать ключ (мягко — запись остаётся для аудита).
async function revokeKey(req, res) {
  const key = await prisma.apiKey.findFirst({
    where: { id: req.params.id, userId: req.user.id },
  });
  if (!key) return res.status(404).json({ error: "ключ не найден" });

  const updated = await prisma.apiKey.update({
    where: { id: key.id },
    data: { revokedAt: new Date() },
  });
  res.json({ ok: true, key: publicKey(updated) });
}

module.exports = { createKeySchema, createKey, listKeys, revokeKey, sha256, KEY_PREFIX };
