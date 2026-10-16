// =============================================================================
//  Яндекс ID OAuth для игрового контура 5mb2.
//
//  Роуты (см. routes/games.js):
//    GET /games-api/auth/yandex/auth-url  → { url } для кнопки «Войти через Яндекс»
//    GET /games/oauth/yandex/callback     → Яндекс редиректит сюда с code+state
//
//  Отличия от yandexOauthController (neobrain):
//   - find-or-create по GameUser (не User);
//   - сессия через middleware/authGame (кука nb_game_session);
//   - редирект в /games/cabinet, а не /neobrain/cabinet;
//   - использует game-yandex-oauth.js (свой redirectUri).
//
//  Привязка по yandexId — единственный безопасный способ: у Яндекса в /info
//  нет email_verified, email может быть чужой/неподтверждённый.
// =============================================================================
const yandexGame = require("../game-yandex-oauth");
const prisma = require("../db");
const authGame = require("../middleware/authGame");
const { recordEvent } = require("../utils/analytics");
const audit = require("../utils/audit");

// Найти или создать GameUser по профилю Яндекса.
async function findOrCreateByProfile(profile) {
  const displayName =
    profile.name ||
    profile.login ||
    `yandex_${profile.yandexId.slice(0, 8)}`;

  let user = await prisma.gameUser.findUnique({ where: { yandexId: profile.yandexId } });
  if (!user) {
    user = await prisma.gameUser.create({
      data: {
        yandexId: profile.yandexId,
        // default_email — справочно, не для входа.
        email: profile.email || null,
        displayName,
      },
    });
  } else if (!user.displayName && displayName) {
    // Обновляем пустое имя, если Яндекс его дал.
    user = await prisma.gameUser.update({
      where: { id: user.id },
      data: { displayName },
    });
  }
  return user;
}

// GET /games-api/auth/yandex/auth-url — фронт получает { url } и редиректит.
async function authUrl(_req, res) {
  if (!yandexGame.oauthConfigured()) {
    return res.status(400).json({ error: "Вход через Яндекс не настроен на сервере." });
  }
  res.json({ url: yandexGame.authUrl() });
}

// GET /games/oauth/yandex/callback — Яндекс редиректит сюда.
async function callback(req, res) {
  const { code, state, error } = req.query;
  if (error || !code || !state) return res.redirect("/games/login?yandex=error");

  const stateOk = await yandexGame.consumeState(String(state));
  if (!stateOk) return res.redirect("/games/login?yandex=error");

  try {
    const { accessToken } = await yandexGame.exchangeCode(String(code));
    const profile = await yandexGame.getProfile(accessToken);
    if (!profile.yandexId) return res.redirect("/games/login?yandex=error");

    const user = await findOrCreateByProfile(profile);
    await authGame.createSession(user, req, res);

    recordEvent(req, res, "game_register_or_login", { method: "yandex" });
    audit.recordAsync(req, {
      kind: "security",
      action: "game_login_success",
      actorType: "game_user",
      actorId: user.id,
      details: { method: "yandex" },
    });
    res.redirect("/games/cabinet?yandex=1");
  } catch (e) {
    console.error("[yandexGame] callback:", e.message);
    res.redirect("/games/login?yandex=error");
  }
}

module.exports = { authUrl, callback };
