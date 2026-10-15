// =============================================================================
//  ЛИДЕРБОРДЫ игр 5MB2 (Фаза D2 плана усиления).
//
//  Простая таблица рекордов для pixel-quest / ocean-2048. Без входа — по
//  анонимному ключу браузера (uuid в localStorage), при входе в SSO можно
//  слать playerKey вида "user:<id>". Храним ЛУЧШИЙ счёт на игрока: повторный
//  сабмит обновляет рекорд, только если новый результат выше сохранённого.
//  Публичный топ — GET /api/games/leaderboard/:gameSlug, сабмит — POST.
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { recordEvent } = require("../utils/analytics");

// Допустимые игры, для которых принимаем рекорды (белый список).
const GAME_SLUGS = ["pixel-quest", "ocean-2048"];

// playerKey: uuid из localStorage ("xxxxxxxx-xxxx-...") или "user:<id>".
const playerKeySchema = z
  .string()
  .min(8)
  .max(80)
  .regex(/^[a-zA-Z0-9:_-]+$/, "недопустимые символы в ключе игрока");

const submitSchema = z.object({
  gameSlug: z.enum(GAME_SLUGS),
  playerKey: playerKeySchema,
  playerName: z.string().trim().min(1).max(24).optional(),
  score: z.coerce.number().int().min(0).max(1_000_000_000),
  level: z.coerce.number().int().min(0).max(10_000).optional(),
});

// POST /api/games/leaderboard/:gameSlug — сохранить/улучшить рекорд.
async function submit(req, res) {
  const parsed = submitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "неверные данные",
      details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  const { gameSlug, playerKey, score, level } = parsed.data;
  const playerName = (parsed.data.playerName || "Гость").slice(0, 24);

  const existing = await prisma.gameScore.findUnique({
    where: { gameSlug_playerKey: { gameSlug, playerKey } },
  });

  let row;
  if (existing) {
    // Обновляем, только если новый счёт выше сохранённого (или уровень лучше
    // при равном счёте). Иначе просто возвращаем текущий рекорд.
    const better =
      score > existing.score || (score === existing.score && (level || 0) > (existing.level || 0));
    if (!better) {
      return res.json({
        ok: true,
        improved: false,
        record: {
          score: existing.score,
          level: existing.level,
          playerName: existing.playerName,
          updatedAt: existing.updatedAt,
        },
      });
    }
    row = await prisma.gameScore.update({
      where: { id: existing.id },
      data: { score, level: level ?? existing.level, playerName },
    });
  } else {
    row = await prisma.gameScore.create({
      data: { gameSlug, playerKey, playerName, score, level: level ?? 1 },
    });
  }

  res.status(201).json({
    ok: true,
    improved: true,
    record: { score: row.score, level: row.level, playerName: row.playerName, updatedAt: row.updatedAt },
  });
  recordEvent(req, res, "game_score_submitted", { gameSlug, score });
}

// GET /api/games/leaderboard/:gameSlug — топ-10 по счёту (публично).
// query: ?limit=10&playerKey=... — если передан playerKey, дополнительно
// возвращаем личный рекорд (для подсветки "это вы" в таблице).
async function top(req, res) {
  const gameSlug = String(req.params.gameSlug || "");
  if (!GAME_SLUGS.includes(gameSlug)) {
    return res.status(400).json({ error: "игра не поддерживает лидерборд" });
  }
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 50);

  const [entries, personalRaw] = await Promise.all([
    prisma.gameScore.findMany({
      where: { gameSlug },
      orderBy: [{ score: "desc" }, { updatedAt: "asc" }],
      take: limit,
      select: { playerKey: true, playerName: true, score: true, level: true, createdAt: true },
    }),
    req.query.playerKey
      ? prisma.gameScore.findUnique({
          where: { gameSlug_playerKey: { gameSlug, playerKey: String(req.query.playerKey) } },
          select: { playerName: true, score: true, level: true, updatedAt: true },
        })
      : Promise.resolve(null),
  ]);

  // B3: место игрока среди всех (не только в топ-5). Правила те же, что
  // в orderBy: сначала по score desc, при равенстве — по updatedAt asc.
  let personalRank = null;
  if (personalRaw) {
    const betterCount = await prisma.gameScore.count({
      where: {
        gameSlug,
        OR: [
          { score: { gt: personalRaw.score } },
          { score: personalRaw.score, updatedAt: { lt: personalRaw.updatedAt } },
        ],
      },
    });
    personalRank = betterCount + 1;
  }

  res.json({
    gameSlug,
    entries: entries.map((e, i) => ({
      rank: i + 1,
      playerName: e.playerName,
      score: e.score,
      level: e.level,
      isYou: !!personalRaw && e.playerKey === String(req.query.playerKey),
    })),
    personal: personalRaw
      ? {
          playerName: personalRaw.playerName,
          score: personalRaw.score,
          level: personalRaw.level,
          rank: personalRank,
        }
      : null,
  });
}

module.exports = { submit, top, submitSchema, GAME_SLUGS };
