-- История аудитов SEO-сайтов.
CREATE TABLE "seo_site_audits" (
  "id" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "score" INTEGER NOT NULL DEFAULT 0,
  "grade" TEXT,
  "countsJson" TEXT,
  "issuesJson" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "seo_site_audits_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "seo_site_audits_siteId_createdAt_idx" ON "seo_site_audits"("siteId", "createdAt");
ALTER TABLE "seo_site_audits" ADD CONSTRAINT "seo_site_audits_siteId_fkey"
  FOREIGN KEY ("siteId") REFERENCES "seo_sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;
