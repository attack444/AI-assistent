-- =============================================================================
--  Игровой контур 5MB2: отдельные аккаунты, сессии и платежи игроков.
--  См. комментарий в schema.prisma — почему отдельно от User/neobrain.
-- =============================================================================

-- CreateTable
CREATE TABLE "game_users" (
    "id" TEXT NOT NULL,
    "email" TEXT,
    "passwordHash" TEXT,
    "displayName" TEXT,
    "vkId" TEXT,
    "yandexId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "game_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_sessions" (
    "id" TEXT NOT NULL,
    "gameUserId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "userAgent" TEXT,
    "ip" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_payments" (
    "id" TEXT NOT NULL,
    "gameUserId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerPaymentId" TEXT,
    "invId" INTEGER,
    "productType" TEXT NOT NULL,
    "productMeta" JSONB,
    "amountRub" DECIMAL(12,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "game_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "game_users_email_key" ON "game_users"("email");
CREATE UNIQUE INDEX "game_users_vkId_key" ON "game_users"("vkId");
CREATE UNIQUE INDEX "game_users_yandexId_key" ON "game_users"("yandexId");

-- CreateIndex
CREATE UNIQUE INDEX "game_sessions_token_key" ON "game_sessions"("token");
CREATE INDEX "game_sessions_gameUserId_idx" ON "game_sessions"("gameUserId");

-- CreateIndex
CREATE UNIQUE INDEX "game_payments_providerPaymentId_key" ON "game_payments"("providerPaymentId");
CREATE UNIQUE INDEX "game_payments_invId_key" ON "game_payments"("invId");
CREATE INDEX "game_payments_gameUserId_idx" ON "game_payments"("gameUserId");
CREATE INDEX "game_payments_status_idx" ON "game_payments"("status");

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_gameUserId_fkey"
  FOREIGN KEY ("gameUserId") REFERENCES "game_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "game_payments" ADD CONSTRAINT "game_payments_gameUserId_fkey"
  FOREIGN KEY ("gameUserId") REFERENCES "game_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
