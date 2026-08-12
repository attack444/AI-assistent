-- Кэш ответов моделей (MD5 от нормализованного промпта, окно дедупликации 48ч).
CREATE TABLE IF NOT EXISTS "ai_cache" (
    "id" TEXT NOT NULL,
    "promptHash" TEXT NOT NULL,
    "taskType" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "response" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_cache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_cache_promptHash_key" ON "ai_cache"("promptHash");
CREATE INDEX IF NOT EXISTS "ai_cache_createdAt_idx" ON "ai_cache"("createdAt");
