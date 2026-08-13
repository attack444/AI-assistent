-- Направления обучения + прогресс пользователя по урокам.
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "track" TEXT NOT NULL DEFAULT 'web';
CREATE INDEX IF NOT EXISTS "courses_track_sortOrder_idx" ON "courses"("track", "sortOrder");

CREATE TABLE IF NOT EXISTS "lesson_progress" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL DEFAULT false,
    "passedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lesson_progress_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "lesson_progress_userId_lessonId_key" ON "lesson_progress"("userId", "lessonId");
CREATE INDEX IF NOT EXISTS "lesson_progress_userId_idx" ON "lesson_progress"("userId");

DO $$ BEGIN
    ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_lessonId_fkey"
      FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
