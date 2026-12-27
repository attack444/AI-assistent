// =============================================================================
//  VK OAuth-контроллер: вход на neobrain.site / 5mb2.ru через VK ID.
//
//  Единственный маршрут (см. routes/neobrain.js):
//    POST /api/vk/token  — публичный (пользователь ЕЩЁ НЕ вошёл): виджет VK ID
//                          SDK в LOGIN_SUCCESS присылает code+device_id+state,
//                          фронтенд добавляет PKCE code_verifier. Сервер обменивает
//                          код на токен через id.vk.com/oauth2/auth (по документации),
//                          находит или создаёт пользователя по vkId и ставит SSO-сессию.
//
//  Новый пользователь создаётся как client со стартовым балансом 100 ₽ —
//  ровно как при обычной регистрации по email (см. authController.register).
//  Если VK не отдал email — аккаунт живёт по vkId (email/пароль опциональны).
// =============================================================================
const vk = require("../vk-oauth");
const prisma = require("../db");
const auth = require("../middleware/auth");
const { sendAdminAlert } = require("../notify");
const referral = require("../utils/referral");
const audit = require("../utils/audit");

// --- Обмен кода на токен через сервер (VK ID, PKCE) --------------------------
// Клиент (виджет VK ID SDK) в обработчике LOGIN_SUCCESS присылает сюда
// code + device_id + state + code_verifier (PKCE, сгенерирован на фронтенде).
// Сервер с VK_ID_CLIENT_SECRET / VK_ID_SERVICE_TOKEN делает POST
// id.vk.com/oauth2/auth (по документации), находит/создаёт пользователя по
// vkId и ставит SSO-сессию. Секреты в браузер не уходят.
async function token(req, res) {
  const { code, device_id: deviceId, state, code_verifier: codeVerifier } = req.body || {};
  if (!code || !deviceId || !state || !codeVerifier) {
    return res.status(400).json({ error: "Не хватает параметров обмена VK ID (code, device_id, state, code_verifier)." });
  }
  try {
    const { userId: vkId, accessToken, email } = await vk.exchangeVkIdCode({
      code: String(code),
      device_id: String(deviceId),
      state: String(state),
      code_verifier: String(codeVerifier),
    });
    if (!vkId) {
      return res.status(400).json({ error: "VK не вернул идентификатор пользователя." });
    }

    let user = await prisma.user.findUnique({ where: { vkId } });
    if (!user) {
      // Профиль нужен только для нового аккаунта (имя/фото для displayName).
      const profile = await vk.getProfile(accessToken, vkId);
      const displayName =
        [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim() ||
        `vk_${profile.screenName || vkId}`;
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
            vkId,
            email: email || null,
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
      await sendAdminAlert(`🎉 Новый вход через VK: ${displayName} (id ${vkId})`);
    }

    if (user.twoFactorEnabled) {
      return res.status(403).json({
        ok: false,
        twoFactorRequired: true,
        error: "Для аккаунта включена 2FA. Войдите по email и паролю, затем введите код.",
      });
    }

    await auth.createSession(user, req, res);
    // Кука nb_ref одноразовая — очищаем после учёта реф-связи.
    res.clearCookie("nb_ref", { httpOnly: true, sameSite: "lax", secure: req.secure });
    audit.recordAsync(req, {
      kind: "security",
      action: "login_success",
      actorType: "user",
      actorId: user.id,
      details: { method: "vk" },
    });
    res.json({ ok: true });
  } catch (e) {
    console.error("[vk] token:", e.message);
    res.status(400).json({ error: "Не удалось войти через VK. Попробуйте ещё раз." });
  }
}

module.exports = { token };
