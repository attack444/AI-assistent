// =============================================================================
//  Yandex ID OAuth-контроллер: вход на neobrain.site / 5mb2.ru через Яндекс.
//
//  Три маршрута (см. routes/neobrain.js):
//    GET  /api/yandex/auth-url  — публичный (пользователь ЕЩЁ НЕ вошёл): отдаёт
//                                 { url } на oauth.yandex.ru для страницы входа;
//    GET  /api/yandex/callback  — публичный OAuth-колбэк (authorization code):
//                                 Яндекс редиректит браузер сюда с code+state.
//                                 Сервер находит или создаёт пользователя ПО
//                                 yandexId, ставит SSO-сессию и редиректит в
//                                 кабинет;
//    POST /api/yandex/token     — публичный (легаси): раньше официальный виджет
//                                 YaAuthSuggest (implicit token flow) присылал
//                                 access_token postMessage-ом в браузер, фронт
//                                 передавал его сюда. Виджет снят Яндексом с
//                                 поддержки (SDK отдаёт 404), поэтому кнопка
//                                 входа теперь использует authorization code
//                                 flow выше. Маршрут оставлен для совместимости.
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
const referral = require("../utils/referral");
const audit = require("../utils/audit");

// --- find-or-create пользователя по профилю Яндекса --------------------------
// Общая логика для обоих потоков (колбэк с code и виджет с access_token):
// вернуть пользователя, гарантируя привязку по yandexId. req нужен для
// реф-программы (база URL + кука nb_ref).
async function findOrCreateByProfile(profile, req) {
  const displayName =
    profile.name ||
    profile.login ||
    `yandex_${profile.yandexId.slice(0, 8)}`;

  // Находим аккаунт по yandexId (уникальная колонка, как vkId у VK).
  let user = await prisma.user.findUnique({ where: { yandexId: profile.yandexId } });
  if (!user) {
    // Реф-ссылка генерируется и для OAuth-аккаунтов — как при обычной
    // регистрации (см. authController.register). База URL — из запроса.
    // Если пришёл по чужой реф-ссылке (?ref=/кука nb_ref) — привязываем к
    // пригласившему и начисляем ему бонус (как в authController.register).
    const refData = await referral.referralDataForCreate(
      `${req.protocol}://${req.get("host")}`
    );
    const referrer = await referral.findReferrer(req.cookies ? req.cookies.nb_ref : null);
    const attribution = require("../utils/attribution").attributionFromRequest(req);
    await prisma.$transaction(async (tx) => {
      user = await tx.user.create({
        data: {
          yandexId: profile.yandexId,
          // default_email Яндекса НЕ подтверждён — храним справочно, не для входа.
          email: profile.email || null,
          displayName,
          role: "client",
          balanceRub: 0,
          freeAttemptsLeft: 3,
          ...refData,
          ...attribution,
          referredById: referrer ? referrer.id : null,
        },
      });
      if (referrer) {
        await tx.user.update({
          where: { id: referrer.id },
          data: {
            balanceRub: { increment: referral.REFERRAL_BONUS },
            referralCount: { increment: 1 },
          },
        });
      }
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
  return user;
}

// --- Ссылка на OAuth-авторизацию Яндекса (страница входа) --------------------
async function authUrl(_req, res) {
  if (!yandex.oauthConfigured()) {
    return res.status(400).json({ error: "Вход через Яндекс не настроен на сервере." });
  }
  res.json({ url: yandex.authUrl() });
}

// --- OAuth-колбэк Яндекса (публичный, authorization code flow) ---------------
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

    const user = await findOrCreateByProfile(profile, req);

    // Не обходим 2FA через OAuth: аккаунт с 2FA входит только по паролю + коду.
    if (user.twoFactorEnabled) {
      return res.redirect("/neobrain/login?twofa=1");
    }

    await auth.createSession(user, req, res);
    // Кука nb_ref одноразовая — очищаем после учёта реф-связи.
    res.clearCookie("nb_ref", { httpOnly: true, sameSite: "lax", secure: req.secure });
    // ?yandex=1 — маркер для кабинета: фронт засчитает цель пикселя "login"
    // (Yandex OAuth редиректит сюда целиком, клиентский auth.js не участвует).
    audit.recordAsync(req, {
      kind: "security",
      action: "login_success",
      actorType: "user",
      actorId: user.id,
      details: { method: "yandex" },
    });
    res.redirect("/neobrain/cabinet?yandex=1");
  } catch (e) {
    console.error("[yandex] callback:", e.message);
    res.redirect("/neobrain/login?yandex=error");
  }
}

// --- Приём access_token от виджета YaAuthSuggest (публичный) ------------------
// Виджет YaAuthSuggest использует implicit token flow: Яндекс отдаёт
// access_token postMessage-ом прямо в браузер (tokenPageOrigin). Фронт шлёт
// его сюда, сервер валидирует профилем /info и ставит SSO-сессию — точно так
// же, как в callback, но без редиректа (клиентский JS сам ведёт в кабинет).
async function tokenLogin(req, res) {
  const accessToken = req.body && typeof req.body.access_token === "string"
    ? req.body.access_token.trim()
    : "";
  if (!accessToken) {
    return res.status(400).json({ error: "Нет access_token от Яндекса." });
  }
  if (!yandex.oauthConfigured()) {
    return res.status(400).json({ error: "Вход через Яндекс не настроен на сервере." });
  }
  try {
    const profile = await yandex.getProfile(accessToken);
    // Страховка: без yandexId войти нельзя.
    if (!profile.yandexId) {
      return res.status(400).json({ error: "Яндекс не вернул идентификатор пользователя." });
    }
    const user = await findOrCreateByProfile(profile, req);
    // OAuth не должен обходить 2FA. Легаси tokenLogin раньше ставил сессию
    // сразу, даже если у аккаунта включён TOTP/WebAuthn.
    if (user.twoFactorEnabled) {
      return res.status(403).json({
        error: "Для аккаунта включена 2FA — войдите по email и паролю с кодом. Вход через Яндекс для этого аккаунта недоступен.",
      });
    }
    await auth.createSession(user, req, res);
    // Кука nb_ref одноразовая — очищаем после учёта реф-связи.
    res.clearCookie("nb_ref", { httpOnly: true, sameSite: "lax", secure: req.secure });
    res.json({ ok: true });
  } catch (e) {
    console.error("[yandex] tokenLogin:", e.message);
    res.status(400).json({ error: "Не удалось войти через Яндекс: " + e.message });
  }
}

module.exports = { authUrl, callback, tokenLogin };
