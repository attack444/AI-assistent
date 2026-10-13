-- =============================================================================
--  МИГРАЦИЯ: своя событийная аналитика (без внешних сервисов).
--
--  Таблица analytics_events — журнал событий обоих сайтов (neobrain.site и
--  5mb2.ru): просмотры страниц (page_view, пишутся middleware автоматически),
--  регистрации, входы, лиды, платежи, SEO-аудиты, задачи ИИ-агента.
--
--  Приватность: userId опционален (NULL у гостей), sessionId — анонимная
--  случайная кука nb_uid (не персональные данные). IP не храним.
--
--  Идемпотентность: CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS,
--  чтобы миграцию можно было прогнать повторно без ошибок.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "analytics_events" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,           -- page_view | register | login | lead_created | payment_success | seo_audit_enqueued | agent_task
    "site" TEXT NOT NULL DEFAULT 'neobrain', -- "neobrain" | "games"
    "userId" TEXT,
    "sessionId" TEXT,
    "path" TEXT,
    "referrer" TEXT,
    "props" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analytics_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "analytics_events_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "analytics_events_name_createdAt_idx" ON "analytics_events"("name", "createdAt");
CREATE INDEX IF NOT EXISTS "analytics_events_site_createdAt_idx" ON "analytics_events"("site", "createdAt");
CREATE INDEX IF NOT EXISTS "analytics_events_sessionId_idx" ON "analytics_events"("sessionId");
CREATE INDEX IF NOT EXISTS "analytics_events_userId_idx" ON "analytics_events"("userId");
