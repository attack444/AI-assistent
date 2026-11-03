-- Полный AgentTrace в задаче: terminalLogs — короткие milestone-строки для
-- Xterm, а trace хранит все шаги (llm_call/tool_call/verify/error) для
-- отладки и метрик. Обрезается только на уровне приложения.
ALTER TABLE "agent_tasks"
  ADD COLUMN IF NOT EXISTS "trace" JSONB;
