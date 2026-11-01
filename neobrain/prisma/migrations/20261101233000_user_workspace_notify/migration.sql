-- Профиль: рабочее пространство и серверные настройки email-уведомлений.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "workspaceName" TEXT NOT NULL DEFAULT 'Моё пространство';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyTaskResults" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyNews" BOOLEAN NOT NULL DEFAULT false;
