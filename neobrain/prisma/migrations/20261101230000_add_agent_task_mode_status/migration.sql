-- AgentTask: режим задачи и статус жизненного цикла.
-- mode: build (план и реализация) | plan (только план)
-- status: pending | running | completed | failed
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "mode" TEXT NOT NULL DEFAULT 'build';
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'completed';

CREATE INDEX IF NOT EXISTS "agent_tasks_status_idx" ON "agent_tasks"("status");
