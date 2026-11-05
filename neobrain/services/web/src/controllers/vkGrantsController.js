// =============================================================================
//  VK GRANTS API: серверный ledger вместо клиентского VK Storage.
//
//  Клиент присылает launch params (vk_user_id + sign), сервер проверяет
//  подпись VK_APP_SECRET и только тогда читает/списывает гранты.
// =============================================================================
const crypto = require("crypto");
const prisma = require("../db");
const vkApp = require("../vk-app");
const vkPayments = require("./vkPaymentsController");

function parseParams(req) {
  const raw = req.body && req.body.params ? req.body.params : req.query && req.query.params;
  return vkApp.parseLaunchParams(String(raw || ""));
}

function requireVkUser(req, res, next) {
  if (!vkApp.miniAppsConfigured()) {
    return res.status(503).json({ error: "VK Mini App не настроен" });
  }
  const params = parseParams(req);
  if (!vkApp.verifyLaunchParams(params) || !params.vk_user_id) {
    return res.status(403).json({ error: "неверная подпись VK" });
  }
  req.vkUserId = String(params.vk_user_id);
  req.vkParams = params;
  next();
}

// Одноразовая миграция старых начислений из VK Storage. Вызывается только
// from server; клиентский Storage больше не является источником истины.
async function migrateLegacy(vkUserId) {
  // Клиентский VK Storage нельзя считать доказательством оплаты: его может
  // записать сам игрок. Миграция старых грантов — только осознанный флаг
  // на короткое окно, по умолчанию выключена.
  if (process.env.VK_LEGACY_STORAGE_MIGRATE !== "1") return;
  let legacy;
  try {
    legacy = await vkPayments.readGrants(vkUserId);
  } catch (_) {
    return;
  }
  if (!legacy || (Number(legacy.pearls) || 0) <= 0) return;
  const pearls = Math.min(1_000_000, Math.max(0, Math.floor(Number(legacy.pearls))));
  if (!pearls) return;
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify(legacy)).digest("hex").slice(0, 24);
  const orderId = `legacy:${vkUserId}:${fingerprint}`;
  try {
    await prisma.vkGrant.create({ data: { vkUserId, orderId, pearls } });
  } catch (e) {
    if (e && e.code === "P2002") return;
    return;
  }
  await vkPayments.writeGrants(vkUserId, { pearls: 0, orders: {} }).catch(() => {});
}

async function list(req, res) {
  await migrateLegacy(req.vkUserId);
  const rows = await prisma.vkGrant.findMany({
    where: { vkUserId: req.vkUserId, consumed: false },
    select: { id: true, orderId: true, pearls: true },
    orderBy: { createdAt: "asc" },
  });
  const pearls = rows.reduce((sum, row) => sum + row.pearls, 0);
  res.json({ ok: true, pearls, orders: rows.map((row) => row.orderId) });
}

async function claim(req, res) {
  await migrateLegacy(req.vkUserId);
  const rows = await prisma.vkGrant.findMany({
    where: { vkUserId: req.vkUserId, consumed: false },
    select: { id: true, pearls: true },
  });
  let pearls = 0;
  let consumed = 0;
  await prisma.$transaction(async (tx) => {
    for (const row of rows) {
      const updated = await tx.vkGrant.updateMany({
        where: { id: row.id, vkUserId: req.vkUserId, consumed: false },
        data: { consumed: true, consumedAt: new Date() },
      });
      if (updated.count) {
        consumed += 1;
        pearls += row.pearls;
      }
    }
  });
  res.json({ ok: true, pearls, consumed });
}

module.exports = { requireVkUser, list, claim, migrateLegacy };
