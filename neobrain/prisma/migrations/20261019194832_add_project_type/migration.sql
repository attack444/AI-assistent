-- AlterTable: добавить тип проекта (static | dynamic)
ALTER TABLE "projects" ADD COLUMN "type" TEXT NOT NULL DEFAULT 'static';
