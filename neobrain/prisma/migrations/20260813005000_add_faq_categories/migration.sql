-- FAQ: group entries by category on the public /neobrain/faq page, and allow
-- hiding a draft/internal entry (published) or pinning order (sortOrder).
ALTER TABLE "support_faq" ADD COLUMN IF NOT EXISTS "category" TEXT NOT NULL DEFAULT 'general';
ALTER TABLE "support_faq" ADD COLUMN IF NOT EXISTS "published" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "support_faq" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;
