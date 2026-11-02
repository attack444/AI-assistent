-- Quick start: отметка посещения Справки/Обучения.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "helpVisitedAt" TIMESTAMP(3);

-- AgentTask: выбранная роль агента (slug из agent-roles.json).
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "agentRole" TEXT NOT NULL DEFAULT 'developer';

CREATE INDEX IF NOT EXISTS "agent_tasks_agentRole_idx" ON "agent_tasks"("agentRole");
