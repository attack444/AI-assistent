-- Серверный ledger VK-донатов: клиентский VK Storage больше не источник истины.
CREATE TABLE IF NOT EXISTS "vk_grants" (
    "id" TEXT NOT NULL,
    "vkUserId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "pearls" INTEGER NOT NULL,
    "consumed" BOOLEAN NOT NULL DEFAULT false,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vk_grants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "vk_grants_orderId_key" ON "vk_grants" ("orderId");
CREATE INDEX IF NOT EXISTS "vk_grants_vkUserId_consumed_idx" ON "vk_grants" ("vkUserId", "consumed");
