-- Durable-запуск legacy /api/agent/run: вход задачи не должен теряться при
-- переходе на 202-контур (diff, вложения, история диалога, настройки запроса).
ALTER TABLE "agent_tasks"
  ADD COLUMN IF NOT EXISTS "diffText" TEXT,
  ADD COLUMN IF NOT EXISTS "attachments" JSONB,
  ADD COLUMN IF NOT EXISTS "history" JSONB,
  ADD COLUMN IF NOT EXISTS "settings" JSONB;
