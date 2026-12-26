-- Шеринг-ссылка на проект: превью /p/<id>/?share=<token> без входа.
-- Одна активная ссылка на проект; revoke — через revokedAt.
CREATE TABLE IF NOT EXISTS "project_share_links" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "project_share_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "project_share_links_projectId_key" ON "project_share_links"("projectId");
CREATE UNIQUE INDEX IF NOT EXISTS "project_share_links_token_key" ON "project_share_links"("token");

ALTER TABLE "project_share_links" ADD CONSTRAINT "project_share_links_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
