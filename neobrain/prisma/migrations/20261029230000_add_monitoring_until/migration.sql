-- Платный мониторинг SEO-сайта: срок действия.
ALTER TABLE "seo_sites" ADD COLUMN "monitoringUntil" TIMESTAMP(3);
