-- Атрибуция рекламы: UTM-метки и первый referrer на аккаунте пользователя.
-- Идемпотентно (ADD COLUMN IF NOT EXISTS), применяется deploy.sh до пересоздания контейнеров.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "utmSource" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "utmMedium" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "utmCampaign" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "utmTerm" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "utmContent" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "firstReferrer" TEXT;
