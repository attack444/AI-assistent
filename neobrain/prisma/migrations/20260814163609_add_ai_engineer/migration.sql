-- CreateEnum
CREATE TYPE "GenKind" AS ENUM ('game', 'page');

-- CreateEnum
CREATE TYPE "GenStatus" AS ENUM ('queued', 'running', 'verifying', 'done', 'failed', 'canceled');

-- CreateTable
CREATE TABLE "generations" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "prompt" TEXT NOT NULL,
    "kind" "GenKind" NOT NULL DEFAULT 'page',
    "status" "GenStatus" NOT NULL DEFAULT 'queued',
    "runtime" TEXT NOT NULL DEFAULT 'local',
    "previewPath" TEXT,
    "costRub" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "generations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_events" (
    "id" TEXT NOT NULL,
    "generationId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "role" TEXT,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artifacts" (
    "id" TEXT NOT NULL,
    "generationId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "generations_userId_idx" ON "generations"("userId");

-- CreateIndex
CREATE INDEX "generations_status_idx" ON "generations"("status");

-- CreateIndex
CREATE INDEX "agent_events_generationId_idx" ON "agent_events"("generationId");

-- CreateIndex
CREATE UNIQUE INDEX "agent_events_generationId_seq_key" ON "agent_events"("generationId", "seq");

-- CreateIndex
CREATE INDEX "artifacts_generationId_idx" ON "artifacts"("generationId");

-- AddForeignKey
ALTER TABLE "agent_events" ADD CONSTRAINT "agent_events_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "generations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "generations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
