// =============================================================================
//  Yandex ID OAuth-контроллер: вход на neobrain.site / 5mb2.ru через Яндекс.
//
//  Два маршрута (см. routes/neobrain.js):
//    GET /api/yandex/auth-url  — публичный (пользователь ЕЩЁ НЕ вошёл): отдаёт
//                                { url } на oauth.yandex.ru для страницы входа;
//    GET /api/yandex/callback  — публичный OAuth-колбэк: Яндекс редиректит
//                                браузер сюда с code+state. Сервер находит или
//                                создаёт пользователя ПО yandexId, ставит
//                                SSO-сессию и редиректит в кабинет.
//
//  Привязка по yandexId (в отличие от VK — тоже по vkId, а у Google был бы
//  email): у Яндекса в /info НЕТ флага подтверждения email, поэтому входить
//  по email нельзя (риск захвата аккаунта). yandexId — числовой и неизменный
//  идентификатор Яндекса:
//    — аккаунт с таким yandexId уже есть → входим в него;
//    — аккаунта нет → создаём как client со стартовым балансом 100 ₽, ровно
//      как при обычной регистрации (см. authController.register), email
//      сохраняем справочно (default_email, если Яндекс его отдал).
// =============================================================================
const yandex = require("../yandex-oauth");
const prisma = require("../db");
const auth = require("../middleware/auth");
const { sendAdminAlert } = require("../notify");

// --- Ссылка на OAuth-авторизацию Яндекса (страница входа) --------------------
async function authUrl(_req, res) {
  if (!yandex.oauthConfigured()) {
    return res.status(400).json({ error: "Вход через Яндекс не настроен на сервере." });
  }
  res.json({ url: yandex.authUrl() });
}

// --- OAuth-колбэк Яндекса (публичный) ----------------------------------------
async function callback(req, res) {
  const { code, state, error } = req.query;
  if (error || !code || !state) return res.redirect("/neobrain/login?yandex=error");
  const stateOk = await yandex.consumeState(String(state));
  if (!stateOk) return res.redirect("/neobrain/login?yandex=error");
  try {
    const { accessToken } = await yandex.exchangeCode(String(code));
    const profile = await yandex.getProfile(accessToken);
    // Страховка: без yandexId войти нельзя — без него некуда привязать аккаунт.
    if (!profile.yandexId) {
      return res.redirect("/neobrain/login?yandex=error");
    }

    const displayName =
      profile.name ||
      profile.login ||
      `yandex_${profile.yandexId.slice(0, 8)}`;

    // Находим аккаунт по yandexId (уникальная колонка, как vkId у VK).
    let user = await prisma.user.findUnique({ where: { yandexId: profile.yandexId } });
    if (!user) {
      user = await prisma.user.create({
        data: {
          yandexId: profile.yandexId,
          // default_email Яндекса НЕ подтверждён — храним справочно, не для входа.
          email: profile.email || null,
          displayName,
          role: "client",
          balanceRub: 100,
        },
      });
      await sendAdminAlert(`🎉 Новый вход через Яндекс: ${displayName} (${profile.email || profile.yandexId})`);
    } else {
      // Существующий аккаунт: обновляем пустое имя, если Яндекс его дал —
      // иначе не трогаем (пароль/VK/подписку пользователя не меняем).
      if (!user.displayName && displayName) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: { displayName },
        });
      }
    }

    await auth.createSession(user, req, res);
    // ?yandex=1 — маркер для кабинета: фронт засчитает цель пикселя "login"
    // (Yandex OAuth редиректит сюда целиком, клиентский auth.js не участвует).
    res.redirect("/neobrain/cabinet?yandex=1");
  } catch (e) {
    console.error("[yandex] callback:", e.message);
    res.redirect("/neobrain/login?yandex=error");
  }
}

module.exports = { authUrl, callback };
