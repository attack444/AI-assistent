-- =============================================================================
--  Начисления жемчуга игрокам (web-версия 5mb2, оплата Robokassa).
--  См. модель GameGrant в schema.prisma.
-- =============================================================================

CREATE TABLE "game_grants" (
    "id" TEXT NOT NULL,
    "gameUserId" TEXT NOT NULL,
    "pearls" INTEGER NOT NULL,
    "paymentId" TEXT,
    "consumed" BOOLEAN NOT NULL DEFAULT false,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_grants_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "game_grants_gameUserId_consumed_idx" ON "game_grants"("gameUserId", "consumed");

ALTER TABLE "game_grants" ADD CONSTRAINT "game_grants_gameUserId_fkey"
  FOREIGN KEY ("gameUserId") REFERENCES "game_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
