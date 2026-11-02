-- Логи выполнения AgentTask для терминала IDE.
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "terminalLogs" JSONB;
