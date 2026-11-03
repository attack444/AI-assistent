-- Agent Runtime hardening: transactional outbox, lease/heartbeat, idempotency.
ALTER TABLE "agent_tasks"
  ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT,
  ADD COLUMN IF NOT EXISTS "leaseUntil" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "heartbeatAt" TIMESTAMP(3);

-- Nullable clientRequestId: Postgres допускает много NULL в UNIQUE-индексе,
-- поэтому старые задачи без ключа созданию новых не мешают.
CREATE UNIQUE INDEX IF NOT EXISTS "agent_tasks_userId_clientRequestId_key"
  ON "agent_tasks"("userId", "clientRequestId");

CREATE TABLE IF NOT EXISTS "agent_task_outbox" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "jobId" TEXT NOT NULL DEFAULT '',
  "lastError" TEXT NOT NULL DEFAULT '',
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dispatchedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "agent_task_outbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "agent_task_outbox_status_createdAt_idx"
  ON "agent_task_outbox"("status", "createdAt");

CREATE INDEX IF NOT EXISTS "agent_task_outbox_taskId_idx"
  ON "agent_task_outbox"("taskId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'agent_task_outbox_taskId_fkey'
  ) THEN
    ALTER TABLE "agent_task_outbox"
      ADD CONSTRAINT "agent_task_outbox_taskId_fkey"
      FOREIGN KEY ("taskId") REFERENCES "agent_tasks"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
