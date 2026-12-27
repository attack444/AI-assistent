// =============================================================================
//  Регистрация / вход / выход / профиль. Пароли хэшируем bcrypt.
//  После входа создаётся SSO-сессия (см. middleware/auth.js).
//  Восстановление пароля — см. forgotPassword/resetPassword внизу файла.
// =============================================================================
const crypto = require("crypto");
const config = require("../config");
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const prisma = require("../db");
const redis = require("../redis");
const auth = require("../middleware/auth");
const twoFactor = require("../utils/twoFactor");
const webauthn = require("./webauthnController");
const mailer = require("../mailer");
const { sendAdminAlert } = require("../notify");
const referral = require("../utils/referral");
const onboardingMail = require("../onboardingMail");
const { recordEvent } = require("../utils/analytics");
const audit = require("../utils/audit");

// Схемы валидации (zod) — понятные правила для входных данных.
// ref — необязательный реф-код пригласившего (см. utils/referral.js).
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(10, "пароль минимум 10 символов"),
  displayName: z.string().min(1).max(80).optional(),
  ref: z.string().max(32).optional(),
  // 152-ФЗ: активное согласие. HTML-чекбокс приходит как "on" или true.
  consent: z.preprocess(
    (v) => v === true || v === "on" || v === "true" || v === "1",
    z.literal(true, { errorMap: () => ({ message: "Необходимо согласие на обработку персональных данных" }) })
  ),
});
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
const forgotPasswordSchema = z.object({
  email: z.string().email(),
});
const resetPasswordSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(10, "пароль минимум 10 символов"),
});
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(10, "пароль минимум 10 символов"),
});
const changeEmailSchema = z.object({
  newEmail: z.string().trim().toLowerCase().email("некорректный email").max(200),
  password: z.string().min(1, "нужен текущий пароль"),
});
const deleteAccountSchema = z.object({
  password: z.string().min(1, "нужен текущий пароль"),
});

async function register(req, res) {
  const { email, password, displayName } = req.body;
  // ref приходит в теле запроса (auth.js шлёт его из ?ref=), но страховочный
  // источник — httpOnly-кука nb_ref, которую сервер ставит при загрузке
  // /neobrain/login?ref=КОД (см. routes/neobrain.js). Так код не теряется,
  // даже если регистрируешься после перехода по реф-ссылке.
  const ref = req.body.ref || (req.cookies ? req.cookies.nb_ref : null);
  // E6: email хранится в нижнем регистре (см. миграцию user_email_ci_unique),
  // поэтому при регистрации нормализуем, а проверку занятости делаем
  // регистро-независимо (старые аккаунты могли быть созданы с заглавными).
  const normalizedEmail = email.toLowerCase();
  const exists = await prisma.user.findFirst({
    where: { email: { equals: normalizedEmail, mode: "insensitive" } },
  });
  if (exists) return res.status(409).json({ error: "email уже занят" });

  const passwordHash = await bcrypt.hash(password, 10);
  // Новичок по умолчанию — client (может пользоваться SaaS). Роль admin
  // назначаем вручную/сидом. Дадим стартовый баланс на пробу.
  //
  // Реф-программа (§4.3): если пришли по ссылке ?ref=КОД — привязываем к
  // пригласившему и начисляем ему бонус. Базу URL берём из запроса, чтобы
  // персональная ссылка вела на тот же домен, где человек регистрируется.
  const refData = await referral.referralDataForCreate(
    `${config.baseUrl}`
  );
  const referrer = await referral.findReferrer(ref);
  // Атрибуция рекламы: UTM-метки и первый referrer из куки nb_utm.
  const attribution = require("../utils/attribution").attributionFromRequest(req);

  let user;
  await prisma.$transaction(async (tx) => {
    user = await tx.user.create({
      data: {
        email: normalizedEmail, passwordHash, displayName,
        role: "client", balanceRub: 0, freeAttemptsLeft: 3,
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

  await auth.createSession(user, req, res);
  // Кука nb_ref одноразовая: после успешной регистрации её роль сыграна.
  // Удаляем, чтобы тот же браузер не приписывал последующие регистрации
  // одному и тому же пригласившему.
  res.clearCookie("nb_ref", { httpOnly: true, sameSite: "lax", secure: req.secure });
  // Онбординг-цепочка писем (ТЗ п.2): welcome — сразу, nudge/upsell — по
  // расписанию. Планируем в фоне, не ломая регистрацию (почта без SMTP ждёт).
  onboardingMail.scheduleWelcome(user.id).catch(() => {});
  onboardingMail.scheduleFollowups(user.id).catch(() => {});
  recordEvent(req, res, "register", { method: "email" });
  audit.recordAsync(req, {
    kind: "security",
    action: "user_register",
    actorType: "user",
    actorId: user.id,
    details: { email: user.email, method: "email" },
  });
  // 152-ФЗ: фиксируем факт согласия (доказательство для проверки РКН).
  audit.recordAsync(req, {
    kind: "security",
    action: "consent_given",
    actorType: "user",
    actorId: user.id,
    details: { source: "register", policy_url: "/neobrain/privacy" },
  });

  res.json({ ok: true, user: publicUser(user) });
}

async function login(req, res) {
  const { email, password } = req.body;
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
  });
  if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    audit.recordAsync(req, {
      kind: "security",
      action: "login_failed",
      actorType: "user",
      actorId: user ? user.id : null,
      details: { email: String(email || "").slice(0, 120) },
      result: "failure",
    });
    return res.status(401).json({ error: "неверный email или пароль" });
  }

  // Пароль верный, но включена 2FA: сессию пока не создаём, выдаём
  // одноразовый challenge на 5 минут. Код проверяется в /auth/login/2fa.
  if (user.twoFactorEnabled) {
    const challenge = crypto.randomBytes(24).toString("hex");
    await redis.set(`2fa:login:${challenge}`, user.id, "EX", 300);
    let wa = null;
    try {
      wa = await webauthn.loginOptionsForUser(user, req, challenge);
    } catch (e) {
      console.error("[auth] webauthn options:", e.message);
    }
    audit.recordAsync(req, {
      kind: "security",
      action: "login_2fa_challenge",
      actorType: "user",
      actorId: user.id,
      details: { method: "email" },
    });
    return res.json({ ok: true, twoFactorRequired: true, challenge, expiresIn: 300, webauthn: wa });
  }

  await auth.createSession(user, req, res);
  recordEvent(req, res, "login", {});
  audit.recordAsync(req, {
    kind: "security",
    action: "login_success",
    actorType: "user",
    actorId: user.id,
    details: { method: "email" },
  });
  res.json({ ok: true, user: publicUser(user) });
}

async function logout(req, res) {
  const user = req.user;
  await auth.destroySession(req, res);
  if (user) {
    audit.recordAsync(req, {
      kind: "security",
      action: "logout",
      actorType: "user",
      actorId: user.id,
    });
  }
  res.json({ ok: true });
}

async function me(req, res) {
  if (!req.user) return res.status(401).json({ error: "нужен вход" });
  // Довыдаём реф-ссылку, если её ещё нет (старые аккаунты / OAuth).
  const user = await referral.ensureReferral(req.user, `${config.baseUrl}`);
  res.json({ user: publicUser(user) });
}

// Никогда не отдаём наружу хэш пароля.
function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    workspaceName: u.workspaceName || "Моё пространство",
    notifyTaskResults: u.notifyTaskResults !== false,
    notifyNews: !!u.notifyNews,
    role: u.role,
    balanceRub: Number(u.balanceRub),
    reservedRub: Number(u.reservedRub || 0),
    freeAttemptsLeft: Number(u.freeAttemptsLeft || 0),
    monthlyQuota: u.monthlyQuota,
    // Реф-программа: ссылка и счётчик приглашённых — для кабинета.
    referralUrl: u.referralUrl || null,
    referralCount: u.referralCount || 0,
    twoFactorEnabled: !!u.twoFactorEnabled,
  };
}

// -----------------------------------------------------------------------------
//  ВОССТАНОВЛЕНИЕ ПАРОЛЯ.
//  Раньше отсутствовало полностью — если пользователь забыл пароль, у него
//  не было ни одного способа попасть в свой аккаунт снова.
//
//  Ссылка уходит на email через SMTP (см. mailer.js), ЕСЛИ он настроен
//  владельцем в .env. Если нет — ссылка уходит админу в Telegram/VK (см.
//  notify.js), чтобы функция работала уже сейчас, пусть и с ручной
//  пересылкой, а не только после того, как выбран email-провайдер.
//  Ответ клиенту ВСЕГДА одинаковый (существует email или нет) — иначе форма
//  превращается в способ проверить, зарегистрирован ли конкретный адрес.
// -----------------------------------------------------------------------------
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 час

async function forgotPassword(req, res) {
  const { email } = req.body;
  const genericMsg = "Если такой email зарегистрирован, мы отправили инструкцию по восстановлению пароля.";
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
  });
  if (!user) return res.json({ ok: true, message: genericMsg });

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
  });

  const resetUrl = `${config.baseUrl}/neobrain/reset-password?token=${rawToken}`;
  // Красивое письмо через shell() из onboardingMail.js — единый стиль с welcome/nudge/upsell.
  const { shell } = require("../onboardingMail");
  const name = user.displayName || "";
  const resetInner =
    '<h1 style="font-size:22px;line-height:1.3;margin:16px 0 8px;">' +
    (name ? name + ", " : "") + "восстановление пароля" +
    "</h1>" +
    '<p style="font-size:15px;line-height:1.6;color:#c9d1d9;margin:0 0 12px;">' +
    "Кто-то (надеемся, вы) запросил сброс пароля для аккаунта NeoBrain.</p>" +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;"><tr><td style="border-radius:8px;background:#8b5cf6;">' +
    '<a href="' + resetUrl + '" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">' +
    "Придумать новый пароль</a></td></tr></table>" +
    '<p style="font-size:13px;color:#8b949e;margin:14px 0 0;">Ссылка действует 1 час. Если вы не запрашивали сброс — просто игнорируйте это письмо, пароль не изменится.</p>';
  const html = shell("Восстановление пароля — NeoBrain", resetInner);
  const { sent } = await mailer.sendMail({
    to: user.email,
    subject: "Восстановление пароля — NeoBrain",
    html,
  });
  if (!sent) {
    // SMTP не настроен — не оставляем пользователя без единого шанса войти:
    // шлём ссылку админу тем же каналом, что уже работает (Telegram/VK).
    await sendAdminAlert(
      `🔑 Восстановление пароля для ${user.displayName || user.email} (email: ${user.email})\n` +
        `Ссылка (1 час): ${resetUrl}\n` +
        `SMTP не настроен — перешлите пользователю вручную.`
    );
  }
  res.json({ ok: true, message: genericMsg });
}

async function resetPassword(req, res) {
  const { token, password } = req.body;
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    return res.status(400).json({ error: "Ссылка недействительна или уже использована — запросите новую." });
  }
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
    prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
  ]);
  // Отдельно от транзакции — трогает Redis, не только БД (см. revokeAllSessions).
  await auth.revokeAllSessions(record.userId);
  audit.recordAsync(req, {
    kind: "security",
    action: "password_reset",
    actorType: "user",
    actorId: record.userId,
    details: { method: "email_token" },
  });
  res.json({ ok: true });
}

// Смена пароля из личного кабинета (уже вошедшим пользователем) — самый
// частый случай на практике проще и безопаснее восстановления по email:
// не нужен токен/письмо, достаточно знать текущий пароль.
async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return res.status(400).json({ error: "текущий пароль указан неверно" });
  }
  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
  // Как и при сбросе пароля: старые сессии (в т.ч. на других устройствах /
  // украденные) не должны переживать смену пароля. Текущему устройству сразу
  // выдаём новую сессию, чтобы пользователя не выбрасывало из кабинета.
  await auth.revokeAllSessions(user.id);
  await auth.createSession(user, req, res);
  audit.recordAsync(req, {
    kind: "security",
    action: "password_changed",
    actorType: "user",
    actorId: user.id,
  });
  res.json({ ok: true });
}

// -----------------------------------------------------------------------------
//  2FA TOTP: setup → enable (показать recovery-коды один раз) → login/disable.
//  Секрет в БД зашифрован, recovery-коды — только хеши.
// -----------------------------------------------------------------------------
const TWO_FA_TTL_SEC = 300;

// Один TOTP-код нельзя использовать повторно в окне ±30 секунд.
async function consumeTotpOnce(userId, code) {
  const key = `2fa:totp-used:${userId}:${crypto.createHash("sha256").update(String(code)).digest("hex")}`;
  const fresh = await redis.set(key, "1", "EX", 90, "NX");
  return fresh === "OK";
}
const TWO_FA_MAX_TRIES = 5;

async function login2fa(req, res) {
  const challenge = String(req.body.challenge || "");
  const code = String(req.body.code || "").trim();
  const key = `2fa:login:${challenge}`;
  const userId = await redis.get(key);
  if (!userId) return res.status(400).json({ error: "код истёк, войдите заново" });

  const tryKey = `2fa:try:${challenge}`;
  const tries = Number((await redis.get(tryKey)) || 0);
  if (tries >= TWO_FA_MAX_TRIES) {
    await redis.del(key);
    return res.status(429).json({ error: "слишком много попыток, войдите заново" });
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.twoFactorEnabled) {
    await redis.del(key);
    return res.status(400).json({ error: "2FA не включена" });
  }

  let ok = false;
  let usedRecovery = false;
  try {
    ok = twoFactor.verifyTotp(twoFactor.decryptSecret(user.twoFactorSecret), code);
  } catch (e) {
    // Повреждённый секрет не должен блокировать вход по recovery-коду.
  }
  if (!ok) {
    const idx = twoFactor.verifyRecoveryCode(code, user.twoFactorRecoveryCodes || []);
    if (idx >= 0) {
      const left = user.twoFactorRecoveryCodes.filter((_, i) => i !== idx);
      await prisma.user.update({ where: { id: user.id }, data: { twoFactorRecoveryCodes: left } });
      ok = true;
      usedRecovery = true;
    }
  }

  if (!ok) {
    const n = await redis.incr(tryKey);
    if (n === 1) await redis.expire(tryKey, TWO_FA_TTL_SEC);
    audit.recordAsync(req, {
      kind: "security",
      action: "login_2fa_failed",
      actorType: "user",
      actorId: user.id,
      result: "failure",
    });
    return res.status(400).json({ error: "неверный код" });
  }

  if (!usedRecovery) {
    if (!(await consumeTotpOnce(user.id, code))) {
      return res.status(400).json({ error: "код уже использован, дождитесь следующего" });
    }
  }

  await Promise.all([
    redis.del(key),
    redis.del(tryKey),
    redis.del(`webauthn:login:${challenge}`),
  ]);
  await auth.createSession(user, req, res);
  recordEvent(req, res, "login", { twoFactor: true });
  audit.recordAsync(req, {
    kind: "security",
    action: "login_success",
    actorType: "user",
    actorId: user.id,
    details: { method: usedRecovery ? "recovery_code" : "totp" },
  });
  res.json({ ok: true, user: publicUser(user) });
}

async function twoFactorStatus(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  res.json({
    ok: true,
    enabled: !!user.twoFactorEnabled,
    hasPassword: !!user.passwordHash,
    recoveryCodesLeft: (user.twoFactorRecoveryCodes || []).length,
    webauthnCount: await prisma.webAuthnCredential.count({ where: { userId: user.id } }),
  });
}

async function twoFactorSetup(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user.passwordHash) {
    return res.status(400).json({ error: "сначала задайте пароль аккаунта" });
  }
  if (!(await bcrypt.compare(String(req.body.password || ""), user.passwordHash))) {
    return res.status(400).json({ error: "пароль указан неверно" });
  }
  if (user.twoFactorEnabled) {
    return res.status(409).json({ error: "2FA уже включена" });
  }

  const secret = twoFactor.generateSecret();
  await prisma.user.update({
    where: { id: user.id },
    data: { twoFactorSecret: twoFactor.encryptSecret(secret), twoFactorEnabled: false },
  });
  const account = user.email || user.displayName || user.id.slice(0, 8);
  audit.recordAsync(req, {
    kind: "security",
    action: "2fa_setup_started",
    actorType: "user",
    actorId: user.id,
  });
  res.json({
    ok: true,
    secret,
    issuer: twoFactor.ISSUER,
    account,
    otpauth: twoFactor.keyUri({ account, secret }),
  });
}

async function twoFactorEnable(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (user.twoFactorEnabled) return res.status(409).json({ error: "2FA уже включена" });
  if (!user.twoFactorSecret) return res.status(400).json({ error: "сначала начните настройку 2FA" });

  let ok = false;
  try {
    ok = twoFactor.verifyTotp(twoFactor.decryptSecret(user.twoFactorSecret), String(req.body.code || ""));
  } catch (e) {
    return res.status(400).json({ error: "не удалось проверить секрет, начните заново" });
  }
  if (!ok) return res.status(400).json({ error: "неверный код" });
  if (!(await consumeTotpOnce(user.id, req.body.code))) {
    return res.status(400).json({ error: "код уже использован, дождитесь следующего" });
  }

  const recoveryCodes = twoFactor.generateRecoveryCodes(8);
  await prisma.user.update({
    where: { id: user.id },
    data: {
      twoFactorEnabled: true,
      twoFactorRecoveryCodes: recoveryCodes.map(twoFactor.hashRecoveryCode),
    },
  });
  audit.recordAsync(req, {
    kind: "security",
    action: "2fa_enabled",
    actorType: "user",
    actorId: user.id,
  });
  res.json({ ok: true, recoveryCodes });
}

async function twoFactorDisable(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user.twoFactorEnabled) return res.status(400).json({ error: "2FA не включена" });
  if (!user.passwordHash || !(await bcrypt.compare(String(req.body.password || ""), user.passwordHash))) {
    return res.status(400).json({ error: "пароль указан неверно" });
  }

  const code = String(req.body.code || "").trim();
  let ok = false;
  let usedRecovery = false;
  try {
    ok = twoFactor.verifyTotp(twoFactor.decryptSecret(user.twoFactorSecret), code);
  } catch (e) { /* recovery ниже */ }
  if (!ok) {
    ok = twoFactor.verifyRecoveryCode(code, user.twoFactorRecoveryCodes || []) >= 0;
    usedRecovery = ok;
  }
  if (!ok) return res.status(400).json({ error: "неверный код" });
  if (!usedRecovery && !(await consumeTotpOnce(user.id, code))) {
    return res.status(400).json({ error: "код уже использован, дождитесь следующего" });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorRecoveryCodes: [] },
  });
  // Ключи/биометрия — часть 2FA; при отключении они больше не должны жить.
  await prisma.webAuthnCredential.deleteMany({ where: { userId: user.id } });
  await auth.revokeAllSessions(user.id);
  await auth.createSession(user, req, res);
  audit.recordAsync(req, {
    kind: "security",
    action: "2fa_disabled",
    actorType: "user",
    actorId: user.id,
  });
  res.json({ ok: true });
}

const login2faSchema = z.object({
  challenge: z.string().min(32).max(128),
  code: z.string().trim().min(6, "введите код").max(20),
});
const twoFactorSetupSchema = z.object({ password: z.string().min(1, "введите пароль") });
const twoFactorCodeSchema = z.object({ code: z.string().trim().min(6, "введите код").max(20) });
const twoFactorDisableSchema = z.object({
  password: z.string().min(1, "введите пароль"),
  code: z.string().trim().min(6, "введите код").max(20),
});

async function updateProfile(req, res) {
  const displayName = String(req.body.displayName || "").trim();
  const workspaceName = String(req.body.workspaceName || "Моё пространство").trim().slice(0, 80) || "Моё пространство";
  const data = { displayName, workspaceName };
  if (typeof req.body.notifyTaskResults === "boolean") data.notifyTaskResults = req.body.notifyTaskResults;
  if (typeof req.body.notifyNews === "boolean") data.notifyNews = req.body.notifyNews;
  const user = await prisma.user.update({
    where: { id: req.user.id },
    data,
  });
  audit.recordAsync(req, {
    kind: "account",
    action: "profile_updated",
    actorType: "user",
    actorId: user.id,
  });
  res.json({ ok: true, user: publicUser(user) });
}

async function logoutAll(req, res) {
  await auth.revokeAllSessions(req.user.id);
  await auth.createSession(req.user, req, res);
  audit.recordAsync(req, {
    kind: "security",
    action: "sessions_revoked",
    actorType: "user",
    actorId: req.user.id,
  });
  res.json({ ok: true });
}

// Смена email из кабинета: подтверждаем текущим паролем, проверяем занятость.
async function changeEmail(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user || !user.passwordHash || !(await bcrypt.compare(String(req.body.password || ""), user.passwordHash))) {
    return res.status(400).json({ error: "текущий пароль указан неверно" });
  }
  const taken = await prisma.user.findFirst({
    where: { email: req.body.newEmail, NOT: { id: user.id } },
    select: { id: true },
  });
  if (taken) return res.status(400).json({ error: "этот email уже занят" });
  await prisma.user.update({ where: { id: user.id }, data: { email: req.body.newEmail } });
  audit.recordAsync(req, {
    kind: "security",
    action: "email_changed",
    actorType: "user",
    actorId: user.id,
    meta: { newEmail: req.body.newEmail },
  });
  res.json({ ok: true, email: req.body.newEmail });
}

// Удаление аккаунта (152-ФЗ, право на забвение): подтверждаем паролем.
// Каскады в схеме удаляют проекты/задачи/сессии; папки проектов на диске
// подчищаем вручную (БД о них не знает).
async function deleteAccount(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, passwordHash: true } });
  if (!user || !user.passwordHash || !(await bcrypt.compare(String(req.body.password || ""), user.passwordHash))) {
    return res.status(400).json({ error: "пароль указан неверно" });
  }
  const projects = await prisma.project.findMany({ where: { ownerId: user.id }, select: { id: true } });
  const email = (await prisma.user.findUnique({ where: { id: user.id }, select: { email: true } }))?.email || "";
  await prisma.user.delete({ where: { id: user.id } });
  await auth.revokeAllSessions(user.id).catch(() => {});
  // destroySession асинхронный (redis/prisma) — обязательно await ДО res.json,
  // иначе clearCookie упадёт «headers already sent» после отправки ответа.
  await auth.destroySession(req, res);
  const fs = require("fs/promises");
  const path = require("path");
  for (const p of projects) {
    await fs.rm(path.join(config.sitesRoot, p.id), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(config.sitesRoot, p.id + "-stage"), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(config.sitesRoot, ".backups", p.id), { recursive: true, force: true }).catch(() => {});
  }
  recordEvent(null, null, "account_deleted", { email });
  audit.recordAsync(req, {
    kind: "security",
    action: "account_deleted",
    actorType: "user",
    actorId: user.id,
    meta: { email },
  });
  res.json({ ok: true });
}

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2, "минимум 2 символа").max(60, "максимум 60 символов"),
  workspaceName: z.string().trim().min(1).max(80).optional(),
  notifyTaskResults: z.boolean().optional(),
  notifyNews: z.boolean().optional(),
});

module.exports = {
  register, login, logout, me, publicUser,
  registerSchema, loginSchema,
  forgotPassword, resetPassword, forgotPasswordSchema, resetPasswordSchema,
  changePassword, changePasswordSchema,
  updateProfile, updateProfileSchema,
  changeEmail, changeEmailSchema,
  deleteAccount, deleteAccountSchema,
  login2fa, login2faSchema,
  twoFactorStatus, twoFactorSetup, twoFactorSetupSchema,
  twoFactorEnable, twoFactorCodeSchema,
  twoFactorDisable, twoFactorDisableSchema,
  logoutAll,
};
