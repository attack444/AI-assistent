-- =============================================================================
--  МИГРАЦИЯ: регистро-независимая уникальность email пользователей (Фаза E6).
--
--  Проблема: `users.email` имел case-sensitive UNIQUE (users_email_key).
--  Поэтому `Slavasundukov887@gmail.com` и `slavasundukov887@gmail.com` могли
--  существовать одновременно (дубль аккаунта, см. AUDIT_NEOBRAIN_L7.md).
--
--  Решение:
--    1) Нормализуем ВСЕ существующие email к нижнему регистру (это устраняет
--       регистр-дубли на уровне данных: остаётся один аккаунт на lower(email)).
--    2) Удаляем case-sensitive unique-индекс `users_email_key`.
--    3) Создаём функциональный уникальный индекс по `LOWER(email)` — железная
--       защита от дублей на уровне БД при любом регистре ввода.
--
--  Примечание: Prisma не умеет описывать функциональные индексы в schema.prisma,
--  поэтому индекс создаётся ТОЛЬКО SQL. `@unique` в схеме остаётся как метка для
--  `findUnique({ where: { email } })` — новый индекс покрывает ту же уникальность.
--
--  Применение: при старте контейнера `npx prisma migrate deploy` выполнит
--  файл автоматически (см. Dockerfile / entrypoint neobrain-web).
-- =============================================================================

-- 1) Нормализуем существующие email (сначала в БД, чтобы lower-индекс встал).
UPDATE "users"
   SET "email" = LOWER("email")
 WHERE "email" IS NOT NULL AND "email" <> LOWER("email");

-- 2) Убираем case-sensitive unique.
DROP INDEX IF EXISTS "users_email_key";

-- 3) Регистро-независимый уникальный индекс.
CREATE UNIQUE INDEX "users_email_lower_key" ON "users" (LOWER("email"));
