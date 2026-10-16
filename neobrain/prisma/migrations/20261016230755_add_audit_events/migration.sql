-- =============================================================================
--  Журнал критичных операций (audit_events).
--  См. модель AuditEvent в schema.prisma.
-- =============================================================================

CREATE TABLE "audit_events" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorType" TEXT,
    "actorId" TEXT,
    "details" JSONB,
    "ip" TEXT,
    "userAgent" TEXT,
    "result" TEXT NOT NULL DEFAULT 'success',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "audit_events_kind_createdAt_idx" ON "audit_events"("kind", "createdAt");
CREATE INDEX "audit_events_actorType_actorId_idx" ON "audit_events"("actorType", "actorId");
CREATE INDEX "audit_events_action_createdAt_idx" ON "audit_events"("action", "createdAt");
