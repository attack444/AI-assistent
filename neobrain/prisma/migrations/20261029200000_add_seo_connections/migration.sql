-- OAuth-подключения SEO-сайтов + снимки GSC/Вебмастера.
ALTER TABLE "seo_sites" ADD COLUMN "gscJson" TEXT;
ALTER TABLE "seo_sites" ADD COLUMN "gscSyncedAt" TIMESTAMP(3);
ALTER TABLE "seo_sites" ADD COLUMN "yandexJson" TEXT;
ALTER TABLE "seo_sites" ADD COLUMN "yandexSyncedAt" TIMESTAMP(3);

CREATE TABLE "seo_site_connections" (
  "id" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "accessToken" TEXT NOT NULL,
  "refreshToken" TEXT,
  "expiresAt" TIMESTAMP(3),
  "scope" TEXT,
  "externalId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "seo_site_connections_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "seo_site_connections_siteId_provider_key" ON "seo_site_connections"("siteId", "provider");
CREATE INDEX "seo_site_connections_siteId_idx" ON "seo_site_connections"("siteId");
ALTER TABLE "seo_site_connections" ADD CONSTRAINT "seo_site_connections_siteId_fkey"
  FOREIGN KEY ("siteId") REFERENCES "seo_sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;
