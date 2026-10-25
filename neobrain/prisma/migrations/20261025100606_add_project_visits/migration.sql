-- Add ProjectVisit: агрегированная аналитика клиентских сайтов (2026-10-25)
CREATE TABLE IF NOT EXISTS "project_visits" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "pageviews" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "project_visits_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "project_visits_projectId_date_key" ON "project_visits"("projectId", "date");
CREATE INDEX IF NOT EXISTS "project_visits_projectId_date_idx" ON "project_visits"("projectId", "date");
ALTER TABLE "project_visits" DROP CONSTRAINT IF EXISTS "project_visits_projectId_fkey";
ALTER TABLE "project_visits" ADD CONSTRAINT "project_visits_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
