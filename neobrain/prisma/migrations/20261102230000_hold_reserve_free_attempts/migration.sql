-- Hold/reserve: заморозка средств под выполняющуюся AgentTask.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "reservedRub" DECIMAL(12,2) NOT NULL DEFAULT 0;
-- Онбординг без денежного бонуса: 3 бесплатные попытки.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "freeAttemptsLeft" INTEGER NOT NULL DEFAULT 3;

-- Аудит резерва/бесплатной попытки на самой задаче.
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "reservedRub" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "freeAttempt" BOOLEAN NOT NULL DEFAULT false;
