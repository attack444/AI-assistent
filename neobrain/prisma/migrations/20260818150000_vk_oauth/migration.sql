-- VK OAuth: вход через VK без email/пароля.
-- email/passwordHash становятся опциональными (обычный вход по-прежнему работает),
-- добавляем vkId для сопоставления аккаунта с профилем VK.
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "users" ADD COLUMN "vkId" TEXT;
CREATE UNIQUE INDEX "users_vkId_key" ON "users"("vkId");
