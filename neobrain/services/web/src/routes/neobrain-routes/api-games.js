// =============================================================================
//  API: игры 5MB2 — лидерборды (Фаза D2 плана усиления).
// =============================================================================
const { express, leaderboardC, rateLimit, ah } = require("./_shared");
const router = express.Router();

// Публичная таблица рекордов для pixel-quest / ocean-2048. GET — читают все
// (JS игр грузит топ при старте), POST — под CSRF-проверкой (api.use в главном)
// и rate-limit по IP/пользователю против флуда ботами.
router.get("/games/leaderboard/:gameSlug", ah(leaderboardC.top));
router.post(
  "/games/leaderboard/:gameSlug",
  rateLimit({ windowSec: 60, max: 20 }),
  ah(leaderboardC.submit)
);

module.exports = router;
