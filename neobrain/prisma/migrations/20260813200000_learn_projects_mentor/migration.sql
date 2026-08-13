-- Реальные проекты: тип урока + гайд для ИИ-наставника.
ALTER TABLE "lessons" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'lesson';
ALTER TABLE "lessons" ADD COLUMN IF NOT EXISTS "mentorGuide" TEXT NOT NULL DEFAULT '';
