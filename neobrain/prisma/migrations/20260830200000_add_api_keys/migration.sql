-- =============================================================================
--  МИГРАЦИЯ: API-ключи для интеграций (ТЗ п.5).
--
--  Публичный REST API (/api/integrations/audit|deploy|fix) аутентифицируется
--  заголовком Authorization: Bearer <key> вместо куки/CSRF. Секрет храним
--  ТОЛЬКО в виде SHA-256 (tokenHash) — утечка БД не даёт злоумышленнику ключ.
--  Владелец (userId) видит ключи в личном кабинете и может их отозвать.
--
--  Безопасность:
--    - tokenHash UNIQUE — коллизия практически невозможна;
--    - revokedAt — мягкий отзыв без удаления (аудит);
--    - expiresAt — срок действия (null = бессрочный);
--    - lastUsedAt — для дашборда «когда пользовались интеграциями».
-- =============================================================================

CREATE TABLE "api_keys" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Интеграция',
    "tokenHash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,          -- первые 8 символов ключа (nb_abc12345…)
    "expiresAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "api_keys_tokenHash_key" UNIQUE ("tokenHash")
);

CREATE INDEX "api_keys_userId_idx" ON "api_keys"("userId");

ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
