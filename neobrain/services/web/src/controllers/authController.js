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
const auth = require("../middleware/auth");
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
  password: z.string().min(6, "пароль минимум 6 символов"),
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
  password: z.string().min(6, "пароль минимум 6 символов"),
});
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6, "пароль минимум 6 символов"),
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

  let user;
  await prisma.$transaction(async (tx) => {
    user = await tx.user.create({
      data: {
        email: normalizedEmail, passwordHash, displayName,
        role: "client", balanceRub: 0, freeAttemptsLeft: 3,
        ...refData,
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
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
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

  const resetUrl = `${req.protocol}://${req.get("host")}/neobrain/reset-password?token=${rawToken}`;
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
  logoutAll,
};
