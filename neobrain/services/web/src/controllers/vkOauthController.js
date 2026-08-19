// =============================================================================
//  VK OAuth-контроллер: вход на neobrain.site / 5mb2.ru через ВКонтакте.
//
//  Два маршрута (см. routes/neobrain.js):
//    GET /api/vk/auth-url  — публичный (пользователь ЕЩЁ НЕ вошёл): отдаёт
//                            { url } на oauth.vk.com для страницы входа;
//    GET /api/vk/callback  — публичный OAuth-колбэк: VK редиректит браузер
//                            сюда с code+state. Сервер находит или создаёт
//                            пользователя по vkId, ставит SSO-сессию и
//                            редиректит в кабинет.
//
//  Новый пользователь создаётся как client со стартовым балансом 100 ₽ —
//  ровно как при обычной регистрации по email (см. authController.register).
//  Если VK не отдал email — аккаунт живёт по vkId (email/пароль опциональны).
// =============================================================================
const vk = require("../vk-oauth");
const prisma = require("../db");
const auth = require("../middleware/auth");
const { sendAdminAlert } = require("../notify");
const { publicUser } = require("./authController");

// --- Ссылка на OAuth-авторизацию VK (страница входа) -------------------------
async function authUrl(_req, res) {
  if (!vk.oauthConfigured()) {
    return res.status(400).json({ error: "Вход через VK не настроен на сервере." });
  }
  res.json({ url: vk.authUrl() });
}

// --- OAuth-колбэк VK (публичный) ---------------------------------------------
async function callback(req, res) {
  const { code, state, error } = req.query;
  if (error || !code || !state) return res.redirect("/neobrain/login?vk=error");
  const stateOk = await vk.consumeState(String(state));
  if (!stateOk) return res.redirect("/neobrain/login?vk=error");
  try {
    const { userId: vkId, accessToken, email } = await vk.exchangeCode(String(code));
    if (!vkId) return res.redirect("/neobrain/login?vk=error");

    let user = await prisma.user.findUnique({ where: { vkId } });
    if (!user) {
      // Профиль нужен только для нового аккаунта (имя/фото для displayName).
      const profile = await vk.getProfile(accessToken, vkId);
      const displayName =
        [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim() ||
        `vk_${profile.screenName || vkId}`;
      user = await prisma.user.create({
        data: {
          vkId,
          email: email || null,
          displayName,
          role: "client",
          balanceRub: 100,
        },
      });
      // Уведомление админу о новом входе — тем же каналом, что работает.
      await sendAdminAlert(`🎉 Новый вход через VK: ${displayName} (id ${vkId})`);
    }

    await auth.createSession(user, req, res);
    // ?vk=1 — маркер для кабинета: фронт засчитает цель пикселя "login"
    // (VK OAuth редиректит сюда целиком, клиентский auth.js не участвует).
    res.redirect("/neobrain/cabinet?vk=1");
  } catch (e) {
    console.error("[vk] callback:", e.message);
    res.redirect("/neobrain/login?vk=error");
  }
}

module.exports = { authUrl, callback };
