-- =============================================================================
--  МИГРАЦИЯ: реф-программа «Приведи друга — получи 100 задач» (Волна 10, §4.3).
--
--  Цель — дешёвый канал привлечения для SaaS: зарегистрированный клиент
--  получает персональную ссылку, друг по ней — стартовый бонус на баланс,
--  а пригласивший — начисление (100 ₽) и счётчик приглашённых.
--
--  Добавляем на users:
--    referredById   TEXT — кто пригласил (FK → users.id, SetNull при удалении);
--    referralCode   TEXT — короткий код, по умолчанию генерируется при
--                          регистрации (см. authController.register);
--    referralUrl    TEXT — готовая ссылка вида /?ref=КОД;
--    referralCount  INT  — сколько друзей уже пришло по ссылке (для кабинета).
--
--  Применение: положить в
--    /opt/ai-helper/neobrain/prisma/migrations/<TS>_add_referrals/migration.sql
--  затем в /opt/ai-helper/project/deploy:
--    docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build neobrain-web
--  (при старте контейнер сам выполнит `npx prisma migrate deploy`).
-- =============================================================================

ALTER TABLE "users" ADD COLUMN "referredById" TEXT;
ALTER TABLE "users" ADD COLUMN "referralCode" TEXT;
ALTER TABLE "users" ADD COLUMN "referralUrl" TEXT;
ALTER TABLE "users" ADD COLUMN "referralCount" INTEGER NOT NULL DEFAULT 0;

-- Уникальный код — по нему друг переходит по ссылке.
CREATE UNIQUE INDEX "users_referralCode_key" ON "users"("referralCode");

-- Связь «кто пригласил» — индексация по пригласившему (счётчик приглашённых).
CREATE INDEX "users_referredById_idx" ON "users"("referredById");

-- Внешний ключ: если пригласившего удалят — просто отвязываем, не каскадим.
ALTER TABLE "users" ADD CONSTRAINT "users_referredById_fkey"
  FOREIGN KEY ("referredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
