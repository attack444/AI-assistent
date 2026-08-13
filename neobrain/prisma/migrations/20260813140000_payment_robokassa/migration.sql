-- Robokassa: тип продукта, метаданные и уникальный InvId для сверки вебхука.
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "productType" TEXT NOT NULL DEFAULT 'subscription';
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "productMeta" JSONB;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "invId" INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS "payments_invId_key" ON "payments"("invId");

CREATE SEQUENCE IF NOT EXISTS robokassa_inv_id_seq START WITH 10001;
