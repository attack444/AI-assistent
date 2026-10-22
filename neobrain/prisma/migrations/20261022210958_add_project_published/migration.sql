-- Draft → Published для проектов.
-- Добавляем два поля:
--   published   (Boolean, default false) — черновик или опубликован
--   publishedAt (DateTime, nullable)    — когда последний раз опубликован
--
-- Обратная совместимость: все существующие проекты со status='live'
-- автоматически становятся published=true (они уже публичны сейчас).
-- Новые деплои будут создаваться как published=false (черновик).

ALTER TABLE "projects" ADD COLUMN "published" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "projects" ADD COLUMN "publishedAt" TIMESTAMP(3);

-- Существующие "live" проекты были публичны — фиксируем это.
UPDATE "projects" SET "published" = true, "publishedAt" = COALESCE("lastDeployedAt", NOW())
WHERE "status" = 'live';
