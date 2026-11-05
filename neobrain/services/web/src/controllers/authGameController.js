// =============================================================================
//  Регистрация / вход / выход / профиль ИГРОКА 5mb2.
//  Отдельно от authController.js (клиенты neobrain). Пароли bcrypt.
//  Сессии — middleware/authGame.js.
// =============================================================================
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const prisma = require("../db");
const achievementsC = require("./achievementsController");
const authGame = require("../middleware/authGame");
const { GAME_SLUGS } = require("./leaderboardController");
const { recordEvent } = require("../utils/analytics");
const audit = require("../utils/audit");
const gameReferral = require("../utils/game-referral");
const gameWallet = require("./gameWalletController");

// Схемы валидации. DisplayName — как показывать в таблице рекордов.
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(10, "пароль минимум 10 символов"),
  displayName: z.string().trim().min(1).max(40).optional(),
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

// Регистрация по email/паролю.
async function register(req, res) {
  const { email, password, displayName } = req.body;
  const normalizedEmail = email.toLowerCase();

  const exists = await prisma.gameUser.findFirst({
    where: { email: { equals: normalizedEmail, mode: "insensitive" } },
  });
  if (exists) return res.status(409).json({ error: "email уже занят" });

  const passwordHash = await bcrypt.hash(password, 10);

  // === Реферальная программа ===
  // Пригласивший берётся из cookie nb_game_ref (ставится на /games/login?ref=XXX).
  // Генерируем referralCode для НОВОГО игрока заранее.
  const referralCode = await gameReferral.generateUniqueCode();
  const refCookie = req.cookies ? req.cookies[gameReferral.REF_COOKIE] : null;
  const referrer = await gameReferral.findReferrer(refCookie);

  const user = await prisma.gameUser.create({
    data: {
      email: normalizedEmail,
      passwordHash,
      displayName: displayName || null,
      referralCode,
      referredById: referrer ? referrer.id : null,
    },
  });

  // Начисляем бонусы: пригласившему +100₡, новому игроку +50₡.
  // Всё в одной транзакции — если что-то упадёт, не будет половинчатых начислений.
  if (referrer) {
    try {
      await prisma.$transaction(async (tx) => {
        // 1) Бонус пригласившему.
        await gameWallet.creditCoins(tx, referrer.id, gameReferral.BONUS_REFERRER,
          "bonus", { reason: "referral_signup", invitedUserId: user.id });
        // 2) Бонус новому игроку.
        await gameWallet.creditCoins(tx, user.id, gameReferral.BONUS_REFERRED,
          "bonus", { reason: "referral_welcome", referrerId: referrer.id });
        // 3) Счётчик приглашённых у пригласившего.
        await tx.gameUser.update({
          where: { id: referrer.id },
          data: { referralCount: { increment: 1 } },
        });
      });
    } catch (e) {
      // Не блокируем регистрацию из-за бонусов — просто логируем.
      console.error("[referral] bonus credit failed:", e.message);
    }
  }

  await authGame.createSession(user, req, res);

  // Cookie nb_game_ref одноразовая — очищаем после учёта.
  if (req.cookies && req.cookies[gameReferral.REF_COOKIE]) {
    res.clearCookie(gameReferral.REF_COOKIE, { path: "/" });
  }

  recordEvent(req, res, "game_register", { method: "email", referral: !!referrer });
  audit.recordAsync(req, {
    kind: "security",
    action: "game_register",
    actorType: "game_user",
    actorId: user.id,
    details: {
      email: user.email,
      method: "email",
      referral: referrer ? { referrerId: referrer.id, bonus: gameReferral.BONUS_REFERRER } : null,
    },
  });
  // 152-ФЗ: фиксируем факт согласия (доказательство для проверки РКН).
  audit.recordAsync(req, {
    kind: "security",
    action: "consent_given",
    actorType: "user",
    actorId: user.id,
    details: { source: "register_game", policy_url: "/games/privacy" },
  });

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
    // Аудит: неудачный логин (защита от перебора, пометка подозрительной активности).
    audit.recordAsync(req, {
      kind: "security",
      action: "game_login_failed",
      actorType: "game_user",
      actorId: user ? user.id : null,
      details: { email: String(email || "").slice(0, 120) },
      result: "failure",
    });
    return res.status(401).json({ error: "неверный email или пароль" });
  }
  await authGame.createSession(user, req, res);
  recordEvent(req, res, "game_login", {});
  audit.recordAsync(req, {
    kind: "security",
    action: "game_login_success",
    actorType: "game_user",
    actorId: user.id,
    details: { method: "email" },
  });
  res.json({ ok: true, user: publicUser(user) });
}

// Выход.
async function logout(req, res) {
  const gameUser = req.gameUser;
  await authGame.destroySession(req, res);
  if (gameUser) {
    audit.recordAsync(req, {
      kind: "security",
      action: "game_logout",
      actorType: "game_user",
      actorId: gameUser.id,
    });
  }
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

// Схема adoptAnonymous: анонимный uuid из localStorage игры.
const adoptAnonymousSchema = z.object({
  anonymousKey: z.string().min(8).max(80).regex(/^[a-zA-Z0-9:_-]+$/),
});

// Переносит анонимные рекорды в аккаунт игрока.
// Вызывается один раз при первом сабмите после логина: игрок играл анонимно
// под uuid в localStorage, теперь у него есть gameUser:<id> — надо склеить.
//
// Логика: для каждой игры из белого списка:
//   - если анонимного рекорда нет — пропускаем;
//   - если записи под gameUser:<id> ещё нет — просто переименовываем playerKey;
//   - если есть у обоих — оставляем лучший score (при равенстве — лучший level),
//     остальное удаляем.
async function adoptAnonymous(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });
  const { anonymousKey } = req.body;
  const targetKey = `gameUser:${req.gameUser.id}`;

  let moved = 0;
  for (const slug of GAME_SLUGS) {
    const anon = await prisma.gameScore.findUnique({
      where: { gameSlug_playerKey: { gameSlug: slug, playerKey: anonymousKey } },
    });
    if (!anon) continue;

    const target = await prisma.gameScore.findUnique({
      where: { gameSlug_playerKey: { gameSlug: slug, playerKey: targetKey } },
    });

    if (!target) {
      // Просто переименовываем — рекордов под аккаунтом ещё нет.
      await prisma.gameScore.update({
        where: { id: anon.id },
        data: { playerKey: targetKey },
      });
      moved += 1;
      continue;
    }

    // Есть оба — оставляем лучший, второй удаляем.
    const anonBetter =
      anon.score > target.score ||
      (anon.score === target.score && (anon.level || 0) > (target.level || 0));
    if (anonBetter) {
      await prisma.gameScore.update({
        where: { id: target.id },
        data: {
          score: anon.score,
          level: anon.level,
          playerName: anon.playerName || target.playerName,
        },
      });
    }
    await prisma.gameScore.delete({ where: { id: anon.id } });
    moved += 1;
  }

  res.json({ ok: true, moved });
}

module.exports = {
  register, login, logout, me, adoptAnonymous, publicUser,
  registerSchema, loginSchema, adoptAnonymousSchema,
};
