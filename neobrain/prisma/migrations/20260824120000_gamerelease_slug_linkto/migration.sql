-- =============================================================================
--  МИГРАЦИЯ: отдельные страницы статей блога 5mb2 (Волна 7, контент-база).
--
--  Раньше у GameRelease НЕ было отдельного URL: блог и релизы рендерились
--  одной страницей, все записи подряд. Для SEO-контента это плохо — у каждой
--  новости должен быть свой адрес (/games/blog/:slug), чтобы:
--    1) краулеры индексировали каждую статью отдельно (title/description/canonical);
--    2) статьи можно было перелинковывать с курсами NeoBrain Learn (linkTo);
--    3) появлялись вложенные точки входа (каждая статья = потенциальный запрос).
--
--  Добавляем:
--    slug    TEXT — уникальный транслитерированный адрес статьи (в пределах kind='news');
--    linkTo  TEXT — необязательный slug курса NeoBrain Learn для перелинковки
--                   статья → курс (напр. "capacitor"). NULL = без перелинковки.
--
--  Применение на сервере: положить в
--    /opt/ai-helper/neobrain/prisma/migrations/<TS>_gamerelease_slug_linkto/migration.sql
--  затем в /opt/ai-helper/project/deploy:
--    docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build neobrain-web
--  (при старте контейнер сам выполнит `npx prisma migrate deploy`).
-- =============================================================================

ALTER TABLE "game_releases" ADD COLUMN "slug" TEXT;
ALTER TABLE "game_releases" ADD COLUMN "linkTo" TEXT;
CREATE UNIQUE INDEX "game_releases_kind_slug_key" ON "game_releases"("kind", "slug");
