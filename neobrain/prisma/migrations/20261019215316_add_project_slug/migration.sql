-- AlterTable: добавить slug (уникальный, генерируется из name)
ALTER TABLE "projects" ADD COLUMN "slug" TEXT;

-- CreateIndex: уникальный индекс (без NULL-ов, чтобы можно было несколько проектов без slug)
CREATE UNIQUE INDEX "projects_slug_key" ON "projects"("slug") WHERE "slug" IS NOT NULL;
