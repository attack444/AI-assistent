// =============================================================================
//  ЕДИНАЯ АВТОРИЗАЦИЯ (SSO) между neobrain и 5mb2.
//
//  Как работает:
//   - при логине создаём случайный token, кладём данные сессии в Redis (TTL),
//     дублируем «якорь» сессии в БД (для аудита/отзыва);
//   - token отдаём в куки с Domain = COOKIE_DOMAIN (напр. ".neobrain.local").
//     Такая куки видна на ВСЕХ поддоменах/сайтах этого домена → залогинился
//     на одном сайте — залогинен на другом.
//   - на каждом запросе loadUser читает куки, достаёт сессию из Redis и
//     прикрепляет req.user.
// =============================================================================
const crypto = require("crypto");
const redis = require("../redis");
const prisma = require("../db");
const config = require("../config");

const COOKIE = "nb_sess";
const rkey = (token) => `sess:${token}`;
// В БД и Redis ключом служит SHA-256 от cookie-токена. Сырой токен знает
// только браузер; дамп БД больше не даёт готовых живых сессий.
const tokenHash = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

// Создать сессию и поставить куки (вызывается после успешного логина).
async function createSession(user, req, res) {
  const token = crypto.randomBytes(32).toString("hex");
  const hash = tokenHash(token);
  const expiresAt = new Date(Date.now() + config.sessionTtlSec * 1000);

  // Данные сессии в Redis — быстрый доступ на каждом запросе.
  await redis.set(
    rkey(hash),
    JSON.stringify({ userId: user.id, role: user.role }),
    "EX",
    config.sessionTtlSec
  );

  // Якорь в БД — чтобы админ видел активные сессии и мог отозвать.
  // В token лежит хэш, не сырой cookie-токен.
  await prisma.session.create({
    data: {
      userId: user.id,
      token: hash,
      userAgent: req.headers["user-agent"]?.slice(0, 250),
      ip: req.ip,
      expiresAt,
    },
  });

  res.cookie(COOKIE, token, {
    httpOnly: true, // недоступна из JS → защита от XSS-кражи сессии
    sameSite: "lax", // разумный баланс между безопасностью и SSO
    secure: config.nodeEnv === "production", // только https в проде
    domain: config.cookieDomain, // ключ к SSO между доменами
    maxAge: config.sessionTtlSec * 1000,
    path: "/",
  });
  return token;
}

// Удалить сессию (логаут): чистим Redis, БД и куки.
async function destroySession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) {
    const hash = tokenHash(token);
    await redis.del(rkey(hash));
    // legacy-сессии, созданные до хэширования
    await redis.del(rkey(token));
    await prisma.session.deleteMany({ where: { token: hash } });
    await prisma.session.deleteMany({ where: { token } });
  }
  res.clearCookie(COOKIE, { domain: config.cookieDomain, path: "/" });
}

// Отозвать ВСЕ сессии пользователя (напр. после смены пароля через сброс —
// если аккаунт был скомпрометирован, старые сессии не должны жить дальше).
// Важно чистить и Redis, и БД: loadUser() проверяет только Redis, запись в
// БД — просто аудит-якорь; удалить только её и оставить активный токен в
// Redis означало бы, что "отозванная" сессия продолжает работать все 7 дней TTL.
async function revokeAllSessions(userId) {
  const sessions = await prisma.session.findMany({ where: { userId }, select: { token: true } });
  if (sessions.length) await redis.del(...sessions.map((s) => rkey(s.token)));
  await prisma.session.deleteMany({ where: { userId } });
}

// Middleware: подгрузить пользователя из сессии (или оставить гостя).
async function loadUser(req, _res, next) {
  req.user = null;
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  try {
    const hash = tokenHash(token);
    let raw = await redis.get(rkey(hash));
    // legacy-сессия до миграции на хэши; постепенно истечёт
    if (!raw) raw = await redis.get(rkey(token));
    if (!raw) return next(); // сессия истекла
    const { userId } = JSON.parse(raw);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (user) req.user = user;
  } catch (e) {
    console.error("[auth] loadUser:", e.message);
  }
  next();
}

// Требовать вход. Для API — 401, для страниц — редирект на /login.
// req.originalUrl (не req.path!) — иначе внутри вложенного роутера api
// (смонтирован на /api) req.path относителен к точке монтирования и
// проверка "/api/" не срабатывает, отдавая редирект вместо JSON 401.
function requireAuth(req, res, next) {
  if (req.user) return next();
  if ((req.originalUrl || "").startsWith("/api/")) return res.status(401).json({ error: "нужен вход" });
  const target = String(req.originalUrl || "");
  const nextQuery = target.startsWith("/") && !target.startsWith("//")
    ? `?next=${encodeURIComponent(target)}`
    : "";
  return res.redirect("/neobrain/login" + nextQuery);
}

// Требовать роль (например, только admin к дашборду).
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "нужен вход" });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: "нет прав" });
    next();
  };
}

module.exports = { createSession, destroySession, revokeAllSessions, loadUser, requireAuth, requireRole, COOKIE };
