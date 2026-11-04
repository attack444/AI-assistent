-- AI support conversations with persistent history and human escalation.
DO $$ BEGIN
  CREATE TYPE "SupportConversationStatus" AS ENUM ('ai', 'pending_admin', 'operator', 'closed');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "support_conversations" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "guestKey" TEXT,
  "status" "SupportConversationStatus" NOT NULL DEFAULT 'ai',
  "escalatedAt" TIMESTAMP(3),
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "support_conversations_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "support_conversations_userId_updatedAt_idx" ON "support_conversations"("userId", "updatedAt");
CREATE INDEX IF NOT EXISTS "support_conversations_guestKey_updatedAt_idx" ON "support_conversations"("guestKey", "updatedAt");
ALTER TABLE "support_conversations" DROP CONSTRAINT IF EXISTS "support_conversations_userId_fkey";
ALTER TABLE "support_conversations" ADD CONSTRAINT "support_conversations_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "support_messages" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "support_messages_conversationId_createdAt_idx" ON "support_messages"("conversationId", "createdAt");
ALTER TABLE "support_messages" DROP CONSTRAINT IF EXISTS "support_messages_conversationId_fkey";
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "support_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "conversationId" TEXT;
CREATE INDEX IF NOT EXISTS "support_tickets_conversationId_idx" ON "support_tickets"("conversationId");
