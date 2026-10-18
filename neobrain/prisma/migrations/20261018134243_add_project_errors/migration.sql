-- CreateTable
CREATE TABLE "project_errors" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "stack" TEXT,
    "url" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_errors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_errors_projectId_idx" ON "project_errors"("projectId");

-- AddForeignKey
ALTER TABLE "project_errors" ADD CONSTRAINT "project_errors_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
