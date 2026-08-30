-- =============================================================================
--  МИГРАЦИЯ: лидерборды игр 5MB2 (Фаза D2 плана усиления).
--
--  Цель — ретеншн: простая таблица рекордов для pixel-quest / ocean-2048.
--  JSON API (/api/games/leaderboard/*) + таблица в БД. Храним ЛУЧШИЙ счёт
--  на игрока (уникальный ключ gameSlug+playerKey, при сабмите апдейтим,
--  только если новый счёт выше сохранённого).
--
--  Поля:
--    gameSlug    TEXT  — "pixel-quest" | "ocean-2048";
--    playerKey   TEXT  — анонимный ключ браузера (uuid в localStorage)
--                        или "user:<id>" при входе в SSO;
--    playerName  TEXT  — ник, который показывает игрок (по умолчанию "Гость");
--    score       INT   — набранные очки (чем больше, тем лучше);
--    level       INT   — уровень/этап на момент конца игры;
--    createdAt   TIMESTAMP(3) — когда впервые записали счёт;
--    updatedAt   TIMESTAMP(3) — когда последний раз обновили рекорд.
--
--  Применение: положить в
--    /opt/ai-helper/neobrain/prisma/migrations/<TS>_add_game_scores/migration.sql
--  затем в /opt/ai-helper/project/deploy:
--    docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build neobrain-web
--  (при старте контейнер сам выполнит `npx prisma migrate deploy`).
-- =============================================================================

CREATE TABLE "game_scores" (
    "id"         TEXT NOT NULL,
    "gameSlug"   TEXT NOT NULL,
    "playerKey"  TEXT NOT NULL,
    "playerName" TEXT NOT NULL DEFAULT 'Гость',
    "score"      INTEGER NOT NULL,
    "level"      INTEGER NOT NULL DEFAULT 1,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"  TIMESTAMP(3) NOT NULL,

    CONSTRAINT "game_scores_pkey" PRIMARY KEY ("id")
);

-- Лучший счёт на игрока: один рекорд на пару (игра, игрок).
CREATE UNIQUE INDEX "game_scores_gameSlug_playerKey_key" ON "game_scores"("gameSlug", "playerKey");

-- Быстрая выдача топа: orderBy [gameSlug, score DESC].
CREATE INDEX "game_scores_gameSlug_score_idx" ON "game_scores"("gameSlug", "score");
