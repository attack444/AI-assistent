-- CreateTable
CREATE TABLE "game_achievements" (
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "game_achievements_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "game_user_achievements" (
    "id" TEXT NOT NULL,
    "gameUserId" TEXT NOT NULL,
    "achievementCode" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_user_achievements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "game_user_achievements_gameUserId_idx" ON "game_user_achievements"("gameUserId");

-- CreateIndex
CREATE UNIQUE INDEX "game_user_achievements_gameUserId_achievementCode_key" ON "game_user_achievements"("gameUserId", "achievementCode");

-- AddForeignKey
ALTER TABLE "game_user_achievements" ADD CONSTRAINT "game_user_achievements_gameUserId_fkey" FOREIGN KEY ("gameUserId") REFERENCES "game_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed Achievements
INSERT INTO "game_achievements" ("code", "title", "description", "icon", "order") VALUES
('first_play', 'Первая партия', 'Сыграйте свою первую партию', '🎮', 1),
('tile_1024', 'Плитка 1024', 'Достигните плитки 1024 в любой игре', '🏆', 2),
('plays_10', '10 партий', 'Сыграйте 10 партий', '🔥', 3),
('first_exchange', 'Первый обмен', 'Обменяйте кредиты на жемчуг', '💎', 4),
('first_referral', 'Пригласи друга', 'Пригласите друга по реферальной ссылке', '🤝', 5)
ON CONFLICT ("code") DO NOTHING;
