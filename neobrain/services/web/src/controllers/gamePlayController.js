// =============================================================================
//  Приём партий от игр (для статистики в кабинете).
//
//  GameScore (leaderboard) хранит лучший результат, GamePlay — все партии
//  подряд. Здесь мы принимаем каждую завершённую партию от игры.
//
//  Игра вызывает POST /games-api/plays в момент Game Over/Win, если игрок
//  залогинен (иначе просто не шлёт — гость не имеет истории).
//
//  Защита от флуда: rateLimit на роуте (30/мин) + валидация через zod.
//  Дополнительный потолок: 500 партий в день на игрока (защита от ботов).
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const achievementsC = require("./achievementsController");

const playSchema = z.object({
  gameSlug: z.enum(["ocean-2048", "pixel-quest", "neon-racer", "cube-lab"]),
  score: z.coerce.number().int().min(0).max(1_000_000_000),
  level: z.coerce.number().int().min(0).max(10_000).optional(),
  mode: z.enum(["classic", "depth", "puzzle", "tournament", "duel", "challenge", "weekly"]).optional(),
  durationSec: z.coerce.number().int().min(0).max(86_400).optional(),
});

// Максимум партий в сутки на игрока — защита от накрутки.
const MAX_PLAYS_PER_DAY = 500;

// POST /games-api/plays
async function record(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });

  const parsed = playSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "неверные данные",
      details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  const { gameSlug, score, level, mode, durationSec } = parsed.data;

  // Мягкий потолок: если больше 500 партий за сутки — тихо игнорируем.
  // Не 429, чтобы игра не сыпала ошибками при баге.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const countToday = await prisma.gamePlay.count({
    where: { gameUserId: req.gameUser.id, playedAt: { gte: since } },
  });
  if (countToday >= MAX_PLAYS_PER_DAY) {
    return res.json({ ok: true, saved: false, reason: "rate_limited" });
  }

  const play = await prisma.gamePlay.create({
    data: {
      gameUserId: req.gameUser.id,
      gameSlug,
      score: Math.round(score),
      level: level ?? 1,
      mode: mode || "classic",
      durationSec: durationSec != null ? Math.floor(durationSec) : null,
    },
  });

  // Асинхронно проверяем достижения
  achievementsC.checkPlayAchievements(req.gameUser.id, play).catch(console.error);

  res.status(201).json({ ok: true, saved: true, id: play.id });
}

module.exports = { record, playSchema };
