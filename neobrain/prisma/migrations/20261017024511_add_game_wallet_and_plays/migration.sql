-- =============================================================================
--  Кошелёк 5MB2 кредитов + история партий.
--  См. GameWallet / GameWalletTransaction / GamePlay в schema.prisma.
-- =============================================================================

-- Кошелёк кредитов (1:1 с game_users)
CREATE TABLE "game_wallets" (
    "id" TEXT NOT NULL,
    "gameUserId" TEXT NOT NULL,
    "balanceCoins" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "game_wallets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "game_wallets_gameUserId_key" ON "game_wallets"("gameUserId");

ALTER TABLE "game_wallets" ADD CONSTRAINT "game_wallets_gameUserId_fkey"
  FOREIGN KEY ("gameUserId") REFERENCES "game_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- История операций кошелька
CREATE TABLE "game_wallet_transactions" (
    "id" TEXT NOT NULL,
    "gameUserId" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amountCoins" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "paymentId" TEXT,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_wallet_transactions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "game_wallet_transactions_gameUserId_createdAt_idx" ON "game_wallet_transactions"("gameUserId", "createdAt");
CREATE INDEX "game_wallet_transactions_kind_idx" ON "game_wallet_transactions"("kind");

ALTER TABLE "game_wallet_transactions" ADD CONSTRAINT "game_wallet_transactions_gameUserId_fkey"
  FOREIGN KEY ("gameUserId") REFERENCES "game_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "game_wallet_transactions" ADD CONSTRAINT "game_wallet_transactions_walletId_fkey"
  FOREIGN KEY ("walletId") REFERENCES "game_wallets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- История партий (для статистики в кабинете)
CREATE TABLE "game_plays" (
    "id" TEXT NOT NULL,
    "gameUserId" TEXT NOT NULL,
    "gameSlug" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "mode" TEXT NOT NULL DEFAULT 'classic',
    "durationSec" INTEGER,
    "playedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_plays_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "game_plays_gameUserId_playedAt_idx" ON "game_plays"("gameUserId", "playedAt");
CREATE INDEX "game_plays_gameSlug_playedAt_idx" ON "game_plays"("gameSlug", "playedAt");

ALTER TABLE "game_plays" ADD CONSTRAINT "game_plays_gameUserId_fkey"
  FOREIGN KEY ("gameUserId") REFERENCES "game_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
