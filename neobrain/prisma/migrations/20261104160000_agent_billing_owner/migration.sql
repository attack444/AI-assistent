-- Billing owner for tasks in shared workspaces.
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "billingUserId" TEXT;
CREATE INDEX IF NOT EXISTS "agent_tasks_billingUserId_idx" ON "agent_tasks"("billingUserId");
