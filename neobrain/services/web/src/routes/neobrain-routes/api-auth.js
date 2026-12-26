// =============================================================================
//  API: аутентификация (email + VK ID + Yandex ID).
//  GitHub OAuth — отдельный модуль (api-github.js).
// =============================================================================
const { express, authC, webauthnC, vkC, vkAppC, yandexC, validate, rateLimit, requireAuth, ah } = require("./_shared");
const router = express.Router();

// --- Email/пароль ---
router.post("/auth/register", rateLimit({ windowSec: 60, max: 10 }), validate(authC.registerSchema), ah(authC.register));
router.post("/auth/login", rateLimit({ windowSec: 60, max: 10 }), validate(authC.loginSchema), ah(authC.login));
router.post("/auth/login/2fa", rateLimit({ windowSec: 60, max: 10 }), validate(authC.login2faSchema), ah(authC.login2fa));
router.post("/auth/login/webauthn", rateLimit({ windowSec: 60, max: 10 }), ah(webauthnC.loginVerify));
router.get("/auth/webauthn/credentials", requireAuth, ah(webauthnC.listCredentials));
router.post(
  "/auth/webauthn/register/options",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 10 }),
  ah(webauthnC.registerOptions)
);
router.post(
  "/auth/webauthn/register/verify",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 10 }),
  ah(webauthnC.registerVerify)
);
router.delete(
  "/auth/webauthn/credentials/:id",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 20 }),
  ah(webauthnC.deleteCredential)
);
router.post("/auth/logout", ah(authC.logout));
router.get("/auth/me", ah(authC.me));
router.put("/auth/profile", requireAuth, validate(authC.updateProfileSchema), ah(authC.updateProfile));
router.post("/auth/logout-all", requireAuth, ah(authC.logoutAll));
// Смена email и удаление аккаунта — с подтверждением текущим паролем.
router.post("/auth/email", requireAuth, rateLimit({ windowSec: 3600, max: 5 }), validate(authC.changeEmailSchema), ah(authC.changeEmail));
router.delete("/auth/account", requireAuth, rateLimit({ windowSec: 3600, max: 5 }), validate(authC.deleteAccountSchema), ah(authC.deleteAccount));

// 2FA: статус/настройка/включение/отключение. Все — только для вошедших.
router.get("/auth/2fa/status", requireAuth, ah(authC.twoFactorStatus));
router.post(
  "/auth/2fa/setup",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 10 }),
  validate(authC.twoFactorSetupSchema),
  ah(authC.twoFactorSetup)
);
router.post(
  "/auth/2fa/enable",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 10 }),
  validate(authC.twoFactorCodeSchema),
  ah(authC.twoFactorEnable)
);
router.post(
  "/auth/2fa/disable",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 10 }),
  validate(authC.twoFactorDisableSchema),
  ah(authC.twoFactorDisable)
);

// Восстановление пароля — жёсткий rate-limit против перебора чужих email
// и спама письмами/алертами админу.
router.post(
  "/auth/forgot-password",
  rateLimit({ windowSec: 3600, max: 5 }),
  validate(authC.forgotPasswordSchema),
  ah(authC.forgotPassword)
);
router.post(
  "/auth/reset-password",
  rateLimit({ windowSec: 3600, max: 10 }),
  validate(authC.resetPasswordSchema),
  ah(authC.resetPassword)
);
router.post(
  "/auth/change-password",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 10 }),
  validate(authC.changePasswordSchema),
  ah(authC.changePassword)
);

// --- VK ID (OAuth 2.1) ---
// Пользователь ЕЩЁ НЕ авторизован → без requireAuth. Виджет SDK присылает
// code+device_id+state+code_verifier → сервер с секретом делает POST
// id.vk.com/oauth2/auth и ставит сессию.
router.post("/vk/token", rateLimit({ windowSec: 60, max: 20 }), ah(vkC.token));
// Клиентский вход мини-приложения (vk-bridge): подпись MD5 проверяется на сервере.
router.post("/vk/mini-login", rateLimit({ windowSec: 60, max: 20 }), ah(vkAppC.miniLogin));

// --- Yandex ID (OAuth 2.0) ---
// Публичная ссылка для страницы входа + публичный колбэк (редиректит браузер).
router.get("/yandex/auth-url", ah(yandexC.authUrl));
router.get("/yandex/callback", ah(yandexC.callback));
// Легаси: приём access_token от виджета YaAuthSuggest (Яндекс снял с поддержки).
router.post(
  "/yandex/token",
  rateLimit({ windowSec: 60, max: 10 }),
  ah(yandexC.tokenLogin)
);

module.exports = router;
