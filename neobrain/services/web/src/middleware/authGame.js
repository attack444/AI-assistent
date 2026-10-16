// =============================================================================
//  АВТОРИЗАЦИЯ ИГРОВОГО КОНТУРА 5MB2.
//
//  Отдельная от middleware/auth.js (клиенты neobrain):
//   - кука nb_game_session (host-only, без Domain) — логин на 5mb2.ru НЕ даёт
//     доступа к neobrain.site и наоборот;
//   - сессии в модели GameSession, Redis-ключ gs:<token> (у neobrain — sess:);
//   - req.gameUser вместо req.user — оба могут существовать параллельно.
//
//  Игроки в большинстве случаев НЕ логинятся (играют анонимно под playerKey
//  из localStorage). Эта auth — для тех, кто хочет сохранить рекорды в аккаунте
//  и (в будущем) поддержать студию донатом.
// =============================================================================
const crypto = require("crypto");
const redis = require("../redis");
const prisma = require("../db");
const config = require("../config");

const COOKIE = "nb_game_session";
const rkey = (token) => `gs:${token}`;

// Создать сессию игрока и поставить куку. TTL — как у neobrain (7 дней).
async function createSession(gameUser, req, res) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + config.sessionTtlSec * 1000);

  await redis.set(
    rkey(token),
    JSON.stringify({ gameUserId: gameUser.id }),
    "EX",
    config.sessionTtlSec
  );

  await prisma.gameSession.create({
    data: {
      gameUserId: gameUser.id,
      token,
      userAgent: req.headers["user-agent"]?.slice(0, 250),
      ip: req.ip,
      expiresAt,
    },
  });

  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.nodeEnv === "production",
    // НЕТ domain: host-only кука. Сайты самостоятельные, SSO не нужен.
    maxAge: config.sessionTtlSec * 1000,
    path: "/",
  });
  return token;
}

// Удалить текущую сессию (логаут).
async function destroySession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) {
    await redis.del(rkey(token));
    await prisma.gameSession.deleteMany({ where: { token } });
  }
  res.clearCookie(COOKIE, { path: "/" });
}

// Отозвать все сессии игрока (напр. после смены пароля).
async function revokeAllSessions(gameUserId) {
  const sessions = await prisma.gameSession.findMany({
    where: { gameUserId }, select: { token: true },
  });
  if (sessions.length) await redis.del(...sessions.map((s) => rkey(s.token)));
  await prisma.gameSession.deleteMany({ where: { gameUserId } });
}

// Middleware: подгрузить игрока из сессии (или оставить гостем).
async function loadGameUser(req, _res, next) {
  req.gameUser = null;
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  try {
    const raw = await redis.get(rkey(token));
    if (!raw) return next(); // сессия истекла
    const { gameUserId } = JSON.parse(raw);
    const user = await prisma.gameUser.findUnique({ where: { id: gameUserId } });
    if (user) req.gameUser = user;
  } catch (e) {
    console.error("[authGame] loadGameUser:", e.message);
  }
  next();
}

// Требовать вход игрока. Для API — 401, для страниц — редирект на /games/login.
// req.originalUrl (не req.path!) — см. комментарий в middleware/auth.js.
function requireGameAuth(req, res, next) {
  if (req.gameUser) return next();
  if ((req.originalUrl || "").startsWith("/games-api/")) {
    return res.status(401).json({ error: "нужен вход" });
  }
  return res.redirect("/games/login");
}

module.exports = {
  createSession, destroySession, revokeAllSessions,
  loadGameUser, requireGameAuth, COOKIE,
};
