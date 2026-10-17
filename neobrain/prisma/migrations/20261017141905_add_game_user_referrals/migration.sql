-- =============================================================================
--  Реферальная программа для игроков.
--  См. GameUser.referralCode / referralCount / referredById в schema.prisma.
-- =============================================================================

ALTER TABLE "game_users" ADD COLUMN "referralCode" TEXT;
ALTER TABLE "game_users" ADD COLUMN "referralCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "game_users" ADD COLUMN "referredById" TEXT;

CREATE UNIQUE INDEX "game_users_referralCode_key" ON "game_users"("referralCode");

ALTER TABLE "game_users" ADD CONSTRAINT "game_users_referredById_fkey"
  FOREIGN KEY ("referredById") REFERENCES "game_users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
