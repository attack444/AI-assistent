// =============================================================================
//  Достижения игроков (кабинет).
//  Считаются на бэке по фактам в БД (game_plays, game_wallet_transactions).
//  Клиенту доверия нет — игра только шлёт события (сыграл партию, обменял).
// =============================================================================
const prisma = require("../db");

// Идемпотентная выдача: если уже есть — ничего не делаем.
async function unlockAchievement(gameUserId, code) {
  try {
    await prisma.gameUserAchievement.upsert({
      where: { gameUserId_achievementCode: { gameUserId, achievementCode: code } },
      create: { gameUserId, achievementCode: code },
      update: {}, 
    });
  } catch (e) {
    console.error(`[achievements] unlock error ${code}:`, e.message);
  }
}

// Вызывается после записи партии в gamePlayController.
async function checkPlayAchievements(gameUserId, play) {
  try {
    const count = await prisma.gamePlay.count({ where: { gameUserId } });
    if (count === 1) await unlockAchievement(gameUserId, "first_play");
    if (count >= 10) await unlockAchievement(gameUserId, "plays_10");
    
    if (play.level >= 1024) {
      await unlockAchievement(gameUserId, "tile_1024");
    }
  } catch (e) {
    console.error("[achievements] checkPlayAchievements error:", e.message);
  }
}

// Вызывается после успешного обмена ₡ → 🦪
async function checkExchangeAchievement(gameUserId) {
  try {
    await unlockAchievement(gameUserId, "first_exchange");
  } catch (e) {
    console.error("[achievements] checkExchangeAchievement error:", e.message);
  }
}

// Вызывается при регистрации друга по реф-ссылке
async function checkReferralAchievement(gameUserId) {
  try {
    await unlockAchievement(gameUserId, "first_referral");
  } catch (e) {
    console.error("[achievements] checkReferralAchievement error:", e.message);
  }
}

// GET /games-api/me/achievements
async function getMe(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });
  
  const all = await prisma.gameAchievement.findMany({ orderBy: { order: "asc" } });
  const unlocked = await prisma.gameUserAchievement.findMany({
    where: { gameUserId: req.gameUser.id },
  });
  
  const unlockedMap = new Map(unlocked.map(u => [u.achievementCode, u.unlockedAt]));
  
  const result = all.map(a => ({
    code: a.code,
    title: a.title,
    description: a.description,
    icon: a.icon,
    unlocked: unlockedMap.has(a.code),
    unlockedAt: unlockedMap.get(a.code) || null,
  }));
  
  res.json({ achievements: result });
}

module.exports = {
  unlockAchievement,
  checkPlayAchievements,
  checkExchangeAchievement,
  checkReferralAchievement,
  getMe,
};
