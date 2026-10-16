// =============================================================================
//  Регистрация / вход / выход / профиль ИГРОКА 5mb2.
//  Отдельно от authController.js (клиенты neobrain). Пароли bcrypt.
//  Сессии — middleware/authGame.js.
// =============================================================================
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const prisma = require("../db");
const authGame = require("../middleware/authGame");
const { recordEvent } = require("../utils/analytics");

// Схемы валидации. DisplayName — как показывать в таблице рекордов.
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6, "пароль минимум 6 символов"),
  displayName: z.string().trim().min(1).max(40).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// Регистрация по email/паролю.
async function register(req, res) {
  const { email, password, displayName } = req.body;
  // Нормализуем email в нижний регистр (как в neobrain — user_email_ci_unique).
  const normalizedEmail = email.toLowerCase();

  const exists = await prisma.gameUser.findFirst({
    where: { email: { equals: normalizedEmail, mode: "insensitive" } },
  });
  if (exists) return res.status(409).json({ error: "email уже занят" });

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.gameUser.create({
    data: { email: normalizedEmail, passwordHash, displayName: displayName || null },
  });

  await authGame.createSession(user, req, res);
  recordEvent(req, res, "game_register", { method: "email" });
  res.json({ ok: true, user: publicUser(user) });
}

// Вход по email/паролю.
async function login(req, res) {
  const { email, password } = req.body;
  const user = await prisma.gameUser.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
  });
  // passwordHash может быть null (аккаунт создан через OAuth без пароля).
  if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "неверный email или пароль" });
  }
  await authGame.createSession(user, req, res);
  recordEvent(req, res, "game_login", {});
  res.json({ ok: true, user: publicUser(user) });
}

// Выход.
async function logout(req, res) {
  await authGame.destroySession(req, res);
  res.json({ ok: true });
}

// Текущий игрок (для игры и кабинета).
async function me(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });
  res.json({ user: publicUser(req.gameUser) });
}

// Никогда не отдаём наружу хэш пароля.
function publicUser(u) {
  return {
    id: u.id,
    email: u.email || null,
    displayName: u.displayName || null,
    vkId: u.vkId || null,
    yandexId: u.yandexId || null,
    createdAt: u.createdAt,
  };
}

module.exports = {
  register, login, logout, me, publicUser,
  registerSchema, loginSchema,
};
