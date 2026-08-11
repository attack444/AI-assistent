-- Real deploy status for Project (replaces the fake worker stub result).
-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "DeployStatus" AS ENUM ('idle', 'deploying', 'live', 'error');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "status" "DeployStatus" NOT NULL DEFAULT 'idle';
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "deployUrl" TEXT;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "lastDeployedAt" TIMESTAMP(3);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "lastError" TEXT;
