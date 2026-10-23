-- Онбординг: поздравление «первый сайт готов».
-- firstSiteCelebrated = false → модалка покажется после первого деплоя.
-- Ставится в true через POST /api/onboarding/celebrate-first-site (идемпотентно).

ALTER TABLE "users" ADD COLUMN "firstSiteCelebrated" BOOLEAN NOT NULL DEFAULT false;
