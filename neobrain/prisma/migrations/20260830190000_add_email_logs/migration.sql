-- =============================================================================
--  МИГРАЦИЯ: журнал транзакционных писем (онбординг-цепочка из 3 писем).
--
--  Цель — удержание и рост LTV без «письма в никуда»:
--    1) welcome     — сразу после регистрации: 3 шага (диалог с агентом,
--                     деплой лендинга, SEO-аудит) + ссылка на тарифы;
--    2) nudge_24h   — через 24ч, если ещё ни одной задачи не запущено:
--                     готовая задача (шаблон), чтобы сделать первый шаг;
--                     отменяется, если юзер уже начал пользоваться;
--    3) upsell_3d   — через 3 дня, если юзер на Free и успел «пощупать»
--                     продукт: апселл на Starter (для кого это нужно).
--
--  Логика досылки — отдельный модуль services/web/src/onboardingMail.js,
--  который запускается из index.js (setInterval раз в 5 минут). Отправка
--  только через mailer.sendMail(): пока SMTP не настроен — письма не
--  отправляются, но «расписание» в email_logs всё равно пишется (sent=false),
--  поэтому после подключения провайдера цепочка не потеряется.
--
--  Идемпотентность: таблица хранит ПОСЛЕДНЮЮ отправленную точку цепочки
--  (kind), повторно письмо не уйдёт. Индексы — на userId+kind (уникальный,
--  «одно письмо одного типа на пользователя») и на readyAt (выборка «кого
--  пора дёрнуть»).
-- =============================================================================

CREATE TABLE "email_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,          -- welcome | nudge_24h | upsell_3d
    "readyAt" TIMESTAMP(3) NOT NULL, -- когда письмо «созрело» (now / +24h / +3d)
    "status" TEXT NOT NULL DEFAULT 'pending', -- pending | sent | failed | skipped
    "sentAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_logs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "email_logs_userId_kind_key" UNIQUE ("userId", "kind")
);

CREATE INDEX "email_logs_readyAt_status_idx" ON "email_logs"("readyAt", "status");

ALTER TABLE "email_logs" ADD CONSTRAINT "email_logs_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
