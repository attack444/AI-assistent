-- =============================================================================
--  МИГРАЦИЯ: вход через Яндекс ID (OAuth).
--
--  Добавляет колонку users.yandexId — числовой id пользователя Яндекса из
--  GET https://login.yandex.ru/info. Привязка OAuth-входа идёт по нему
--  (у Яндекса в /info НЕТ подтверждения email, поэтому по email входить
--  нельзя — риск захвата аккаунта). Ровно как vkId у VK.
--
--  Применение на сервере: положить в
--    /opt/ai-helper/neobrain/prisma/migrations/<TS>_yandex_oauth/migration.sql
--  (TS = текущая метка вида 20260818160000), затем в /opt/ai-helper/project/deploy:
--    docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build neobrain-web
--  (при старте контейнер сам выполнит `npx prisma migrate deploy`).
--
--  Либо вручную в контейнере/psql:
--    ALTER TABLE "users" ADD COLUMN "yandexId" TEXT;
--    CREATE UNIQUE INDEX "users_yandexId_key" ON "users"("yandexId");
--  (поле nullable + уникальный индекс — несколько NULL в Postgres разрешены).
-- =============================================================================

ALTER TABLE "users" ADD COLUMN "yandexId" TEXT;
CREATE UNIQUE INDEX "users_yandexId_key" ON "users"("yandexId");
