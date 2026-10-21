-- CreateTable: журнал деплоев проекта (Phase 8)
CREATE TABLE "deploy_logs" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "durationMs" INTEGER,
    "trigger" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deploy_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "deploy_logs_projectId_createdAt_idx" ON "deploy_logs"("projectId", "createdAt");

ALTER TABLE "deploy_logs" ADD CONSTRAINT "deploy_logs_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
