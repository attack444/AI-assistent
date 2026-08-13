-- Геймификация NeoBrain Learn: XP, streak, последний урок.
CREATE TABLE IF NOT EXISTS "learn_profiles" (
    "userId" TEXT NOT NULL,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "streak" INTEGER NOT NULL DEFAULT 0,
    "lastActiveDay" TEXT,
    "lastCourseSlug" TEXT,
    "lastLessonSlug" TEXT,
    "lastLessonAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "learn_profiles_pkey" PRIMARY KEY ("userId")
);

DO $$ BEGIN
    ALTER TABLE "learn_profiles" ADD CONSTRAINT "learn_profiles_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
