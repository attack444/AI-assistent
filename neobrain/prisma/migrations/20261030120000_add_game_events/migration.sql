-- =============================================================================
--  МИГРАЦИЯ: анонимная аналитика игр (5mb2 / Океан 2048).
--
--  ЗАЧЕМ: POST /api/game/events (routes/gameAnalytics.js) писал сырым SQL в
--  таблицу game_events, которой не было НИ в schema.prisma, НИ в миграциях.
--  На проде это давало 500 «relation "game_events" does not exist» на каждое
--  событие игры — вся игровая телеметрия молча терялась.
--
--  ЧТО ХРАНИМ: имя события, площадку (web/vk/yandex/crazygames), анонимный
--  id игрока из localStorage, id запуска, версию сборки, режим/уровень/счёт и
--  остальные параметры в JSONB (чтобы не терять поля новых событий).
--  Персональных данных нет, IP не пишем.
--
--  Идемпотентность: IF NOT EXISTS на таблице и индексах — миграцию можно
--  прогнать повторно без ошибок (правило проекта).
--
--  ВНИМАНИЕ: имена колонок snake_case (created_at), потому что их задаёт
--  INSERT в gameAnalytics.js, а не Prisma-клиент.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "game_events" (
    "id"         TEXT NOT NULL,
    "name"       TEXT NOT NULL,
    "platform"   TEXT NOT NULL DEFAULT 'web',
    "player"     TEXT,
    "session"    TEXT,
    "version"    TEXT,
    "mode"       TEXT,
    "level"      INTEGER,
    "score"      INTEGER,
    "params"     JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_events_pkey" PRIMARY KEY ("id")
);

-- Отчёты по конкретному событию за период.
CREATE INDEX IF NOT EXISTS "game_events_name_created_at_idx" ON "game_events"("name", "created_at");
-- Срез по площадке (web/vk/yandex/crazygames) — сравнение воронок.
CREATE INDEX IF NOT EXISTS "game_events_platform_created_at_idx" ON "game_events"("platform", "created_at");
-- Общая лента последних событий / ретеншн-графики.
CREATE INDEX IF NOT EXISTS "game_events_created_at_idx" ON "game_events"("created_at");
