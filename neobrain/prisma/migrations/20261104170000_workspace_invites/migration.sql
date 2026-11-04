-- Single-use invite links for workspaces.
CREATE TABLE IF NOT EXISTS "workspace_invites" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "email" TEXT,
  "role" "WorkspaceRole" NOT NULL DEFAULT 'editor',
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_invites_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "workspace_invites_tokenHash_key" ON "workspace_invites"("tokenHash");
CREATE INDEX IF NOT EXISTS "workspace_invites_workspaceId_idx" ON "workspace_invites"("workspaceId");
ALTER TABLE "workspace_invites" DROP CONSTRAINT IF EXISTS "workspace_invites_workspaceId_fkey";
ALTER TABLE "workspace_invites" ADD CONSTRAINT "workspace_invites_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
