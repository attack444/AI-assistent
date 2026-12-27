// =============================================================================
//  VK Mini App: страница /neobrain/vk-app (открывается внутри VK) и
//  POST /api/vk/mini-login (клиентский вход по launch params через vk-bridge,
//  когда параметры пришли не в query, а во фрагменте URL).
//
//  Безопасность: вход разрешён ТОЛЬКО после проверки MD5-подписи (VK_APP_SECRET)
//  — подделать чужой vk_user_id без секрета приложения невозможно.
// =============================================================================
const vkApp = require("../vk-app");
const prisma = require("../db");
const auth = require("../middleware/auth");
const { sendAdminAlert } = require("../notify");
const referral = require("../utils/referral");
const { publicUser } = require("./authController");

// Привести/создать пользователя по vkId (общий для page и miniLogin).
async function findOrCreateByVkId(vkUserId, baseUrl, refCode) {
  let user = await prisma.user.findUnique({ where: { vkId: vkUserId } });
  if (!user) {
    // Реф-программа (§4.3): новому аккаунту выдаём персональный реф-код/ссылку,
    // а если он пришёл по чужой ссылке (?ref=/cookie nb_ref) — привязываем к
    // пригласившему и начисляем бонус (транзакция, как в authController.register).
    const refData = await referral.referralDataForCreate(baseUrl);
    const referrer = await referral.findReferrer(refCode);
    const attribution = require("../utils/attribution").attributionFromRequest(req);
    await prisma.$transaction(async (tx) => {
      user = await tx.user.create({
        data: {
          vkId: vkUserId,
          displayName: `vk_${vkUserId}`,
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
    await sendAdminAlert(`🎮 Новый пользователь из VK: vk_${vkUserId} (id ${vkUserId})`);
  }
  return user;
}

// --- Страница VK Mini App (GET /neobrain/vk-app) -----------------------------
// Единственная страница сайта, которую разрешаем встраивать в iframe VK
// (снимаем X-Frame-Options: DENY — см. securityHeaders в app.js). Если launch
// params пришли в query и подпись верна — сразу создаём SSO-сессию и рисуем
// кабинет. Если параметров в query нет (VK шлёт их во фрагменте URL) — клиент
// (public/neobrain/js/vk-app.js) сам получит их через vk-bridge и постучится
// в /api/vk/mini-login.
async function page(req, res) {
  res.removeHeader("X-Frame-Options"); // разрешить iframe VK
  res.locals.site = "neobrain";

  if (!vkApp.miniAppsConfigured()) {
    return res.render("neobrain/vk-app", {
      title: "NeoBrain — VK Mini App",
      user: req.user,
      miniApp: { configured: false, error: "VK Mini App не настроен на сервере (нужен VK_APP_SECRET)." },
      vkUser: null,
    });
  }

  const params = vkApp.parseLaunchParams(req.originalUrl.split("?")[1] || "");
  let error = null;
  let vkUser = null;

  if (params.vk_user_id || params.sign) {
    // Параметры есть — без валидной подписи НЕ входим.
    if (!vkApp.verifyLaunchParams(params)) {
      error = "Не удалось проверить подпись VK. Откройте приложение через VK.";
    } else if (params.vk_user_id) {
      vkUser = await findOrCreateByVkId(
        params.vk_user_id,
        `${req.protocol}://${req.get("host")}`,
        req.cookies ? req.cookies.nb_ref : null
      );
      if (vkUser.twoFactorEnabled) {
        error = "Для аккаунта включена 2FA. Войдите на сайте по email и паролю.";
      } else {
        await auth.createSession(vkUser, req, res);
        // Кука nb_ref одноразовая — очищаем после учёта реф-связи.
        res.clearCookie("nb_ref", { httpOnly: true, sameSite: "lax", secure: req.secure });
      }
    }
  }
  // Если params пусты — просто ждём клиентский вход через vk-bridge.

  res.render("neobrain/vk-app", {
    title: "NeoBrain — VK Mini App",
    user: req.user,
    miniApp: { configured: true, error },
    vkUser,
  });
}

// --- Клиентский вход по launch params (POST /api/vk/mini-login) --------------
// Тело: { params: "vk_user_id=...&vk_app_id=...&sign=..." } — та же проверка
// подписи, но параметры пришли с клиента (vk-bridge), а не из URL серверу.
async function miniLogin(req, res) {
  if (!vkApp.miniAppsConfigured()) {
    return res.status(400).json({ error: "VK Mini App не настроен на сервере." });
  }
  const params = vkApp.parseLaunchParams(req.body.params);
  if (!vkApp.verifyLaunchParams(params)) {
    return res.status(400).json({ error: "Подпись VK не прошла проверку." });
  }
  if (!params.vk_user_id) {
    return res.status(400).json({ error: "Нет vk_user_id в параметрах VK." });
  }
  const user = await findOrCreateByVkId(
    params.vk_user_id,
    `${req.protocol}://${req.get("host")}`,
    req.cookies ? req.cookies.nb_ref : null
  );
  if (user.twoFactorEnabled) {
    return res.status(403).json({
      ok: false,
      twoFactorRequired: true,
      error: "Для аккаунта включена 2FA. Войдите на сайте по email и паролю.",
    });
  }
  await auth.createSession(user, req, res);
  // Кука nb_ref одноразовая — очищаем после учёта реф-связи.
  res.clearCookie("nb_ref", { httpOnly: true, sameSite: "lax", secure: req.secure });
  res.json({ ok: true, user: publicUser(user) });
}

module.exports = { page, miniLogin };
