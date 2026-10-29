-- SEO-сайты клиентов: добавление, верификация, baseline-аудит.
CREATE TABLE "seo_sites" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "domain" TEXT NOT NULL,
  "name" TEXT,
  "verificationToken" TEXT NOT NULL,
  "verificationMethod" TEXT NOT NULL DEFAULT 'dns',
  "verifiedAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'pending',
  "projectId" TEXT,
  "lastAuditAt" TIMESTAMP(3),
  "lastAuditJson" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "seo_sites_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "seo_sites_verificationToken_key" ON "seo_sites"("verificationToken");
CREATE UNIQUE INDEX "seo_sites_ownerId_domain_key" ON "seo_sites"("ownerId", "domain");
CREATE INDEX "seo_sites_ownerId_idx" ON "seo_sites"("ownerId");
ALTER TABLE "seo_sites" ADD CONSTRAINT "seo_sites_ownerId_fkey"
  FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
