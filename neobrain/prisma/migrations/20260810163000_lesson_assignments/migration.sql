-- Interactive lesson assignments (starter files + automated checks)
ALTER TABLE "lessons" ADD COLUMN IF NOT EXISTS "starterFiles" JSONB;
ALTER TABLE "lessons" ADD COLUMN IF NOT EXISTS "checks" JSONB;
