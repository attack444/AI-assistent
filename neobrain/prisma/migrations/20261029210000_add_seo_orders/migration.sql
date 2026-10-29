-- Заказы SEO-услуг с оплатой с единого баланса.
CREATE TABLE "seo_orders" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "siteId" TEXT,
  "service" TEXT NOT NULL,
  "amountRub" DECIMAL(12,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'paid',
  "inputJson" TEXT,
  "resultJson" TEXT,
  "error" TEXT,
  "taskId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "seo_orders_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "seo_orders_userId_createdAt_idx" ON "seo_orders"("userId", "createdAt");
CREATE INDEX "seo_orders_siteId_idx" ON "seo_orders"("siteId");
ALTER TABLE "seo_orders" ADD CONSTRAINT "seo_orders_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_orders" ADD CONSTRAINT "seo_orders_siteId_fkey"
  FOREIGN KEY ("siteId") REFERENCES "seo_sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;
