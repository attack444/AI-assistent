-- Append-only ledger денежных движений (hold/debit/release/refund/topup/bonus).
-- balanceRub/reservedRub пока остаются источником истины; ledger пишется
-- рядом идемпотентно (UNIQUE idempotencyKey) для аудита и сверки.
CREATE TABLE IF NOT EXISTS "billing_entries" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "taskId" TEXT,
  "kind" TEXT NOT NULL,
  "amountRub" DECIMAL(12,4) NOT NULL DEFAULT 0,
  "idempotencyKey" TEXT NOT NULL,
  "meta" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "billing_entries_idempotencyKey_key"
  ON "billing_entries"("idempotencyKey");

CREATE INDEX IF NOT EXISTS "billing_entries_userId_createdAt_idx"
  ON "billing_entries"("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "billing_entries_taskId_idx"
  ON "billing_entries"("taskId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'billing_entries_userId_fkey'
  ) THEN
    ALTER TABLE "billing_entries"
      ADD CONSTRAINT "billing_entries_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'billing_entries_taskId_fkey'
  ) THEN
    ALTER TABLE "billing_entries"
      ADD CONSTRAINT "billing_entries_taskId_fkey"
      FOREIGN KEY ("taskId") REFERENCES "agent_tasks"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
