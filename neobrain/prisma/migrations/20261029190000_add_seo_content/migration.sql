-- Последний сгенерированный SEO-контент для сайта.
ALTER TABLE "seo_sites" ADD COLUMN "lastContentAt" TIMESTAMP(3);
ALTER TABLE "seo_sites" ADD COLUMN "lastContentJson" TEXT;
