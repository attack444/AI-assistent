// =============================================================================
//  Регистрация / вход / выход / профиль. Пароли хэшируем bcrypt.
//  После входа создаётся SSO-сессия (см. middleware/auth.js).
//  Восстановление пароля — см. forgotPassword/resetPassword внизу файла.
// =============================================================================
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const prisma = require("../db");
const auth = require("../middleware/auth");
const mailer = require("../mailer");
const { sendAdminAlert } = require("../notify");

// Схемы валидации (zod) — понятные правила для входных данных.
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6, "пароль минимум 6 символов"),
  displayName: z.string().min(1).max(80).optional(),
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
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) return res.status(409).json({ error: "email уже занят" });

  const passwordHash = await bcrypt.hash(password, 10);
  // Новичок по умолчанию — client (может пользоваться SaaS). Роль admin
  // назначаем вручную/сидом. Дадим стартовый баланс на пробу.
  const user = await prisma.user.create({
    data: { email, passwordHash, displayName, role: "client", balanceRub: 100 },
  });
  await auth.createSession(user, req, res);
  res.json({ ok: true, user: publicUser(user) });
}

async function login(req, res) {
  const { email, password } = req.body;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "неверный email или пароль" });
  }
  await auth.createSession(user, req, res);
  res.json({ ok: true, user: publicUser(user) });
}

async function logout(req, res) {
  await auth.destroySession(req, res);
  res.json({ ok: true });
}

async function me(req, res) {
  if (!req.user) return res.status(401).json({ error: "нужен вход" });
  res.json({ user: publicUser(req.user) });
}

// Никогда не отдаём наружу хэш пароля.
function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    role: u.role,
    balanceRub: Number(u.balanceRub),
    monthlyQuota: u.monthlyQuota,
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
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return res.json({ ok: true, message: genericMsg });

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
  });

  const resetUrl = `${req.protocol}://${req.get("host")}/neobrain/reset-password?token=${rawToken}`;
  const { sent } = await mailer.sendMail({
    to: user.email,
    subject: "Восстановление пароля — NeoBrain",
    html: `<p>Здравствуйте!</p><p>Кто-то (надеемся, вы) запросил восстановление пароля для аккаунта NeoBrain.</p>
      <p><a href="${resetUrl}">Придумать новый пароль</a> — ссылка действует 1 час.</p>
      <p>Если это не вы — просто игнорируйте это письмо, пароль не изменится.</p>`,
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
  res.json({ ok: true });
}

module.exports = {
  register, login, logout, me, publicUser,
  registerSchema, loginSchema,
  forgotPassword, resetPassword, forgotPasswordSchema, resetPasswordSchema,
  changePassword, changePasswordSchema,
};
