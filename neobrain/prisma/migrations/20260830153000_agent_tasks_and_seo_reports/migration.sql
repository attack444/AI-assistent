-- =============================================================================
--  МИГРАЦИЯ: история задач ИИ-агента + сохранение отчётов SEO-аудита.
--
--  Цель — удержание (LTV) и готовый к продаже PDF-отчёт:
--    1) agent_tasks        — «что я уже сделал» в личном кабинете: текст задачи
--                            (instruction) + полный ответ агента (result) +
--                            модель/цена/кэш. Пишется в agentController.run /
--                            runStream для вошедших (userId != null).
--    2) seo_audit_reports  — результат пакетного аудита, который раньше жил
--                            только в returnvalue BullMQ-задачи (хранится до
--                            1000 задач и «испарялся»). Worker теперь пишет его
--                            в БД — отчёт доступен всегда (PDF, повторный
--                            просмотр, продажа как услуги).
--
--  Применение: положить в
--    /opt/ai-helper/neobrain/prisma/migrations/<TS>_agent_tasks_and_seo_reports/migration.sql
--  затем в /opt/ai-helper/project/deploy:
--    docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build
--  (при старте контейнер сам выполнит `npx prisma migrate deploy`).
-- =============================================================================

-- 1) История задач ИИ-агента -------------------------------------------------
CREATE TABLE "agent_tasks" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "taskType" TEXT NOT NULL DEFAULT 'agent',
    "instruction" TEXT NOT NULL,
    "result" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT '',
    "costRub" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "cached" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_tasks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "agent_tasks_userId_idx" ON "agent_tasks"("userId");
CREATE INDEX "agent_tasks_createdAt_idx" ON "agent_tasks"("createdAt");

ALTER TABLE "agent_tasks" ADD CONSTRAINT "agent_tasks_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_tasks" ADD CONSTRAINT "agent_tasks_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2) Сохранённые отчёты SEO-аудита -------------------------------------------
CREATE TABLE "seo_audit_reports" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "title" TEXT NOT NULL DEFAULT 'SEO-аудит',
    "summary" JSONB NOT NULL,
    "results" JSONB NOT NULL,
    "urlCount" INTEGER NOT NULL DEFAULT 0,
    "withIssues" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_audit_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "seo_audit_reports_userId_idx" ON "seo_audit_reports"("userId");
CREATE INDEX "seo_audit_reports_createdAt_idx" ON "seo_audit_reports"("createdAt");

ALTER TABLE "seo_audit_reports" ADD CONSTRAINT "seo_audit_reports_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_audit_reports" ADD CONSTRAINT "seo_audit_reports_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;
