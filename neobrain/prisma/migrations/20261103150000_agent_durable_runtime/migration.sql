-- Durable Agent Runtime: события задачи и поля состояния очереди.
ALTER TABLE "agent_tasks"
  ADD COLUMN IF NOT EXISTS "queuedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "finishedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelRequested" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "agent_tasks_status_idx" ON "agent_tasks"("status");

CREATE TABLE IF NOT EXISTS "agent_task_events" (
  "id" SERIAL NOT NULL,
  "taskId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "agent_task_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "agent_task_events_taskId_id_idx"
  ON "agent_task_events"("taskId", "id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'agent_task_events_taskId_fkey'
  ) THEN
    ALTER TABLE "agent_task_events"
      ADD CONSTRAINT "agent_task_events_taskId_fkey"
      FOREIGN KEY ("taskId") REFERENCES "agent_tasks"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
