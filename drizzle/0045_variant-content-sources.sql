-- Migration 0045_variant-content-sources (additive/idempotent): a variant block (specs|overview|box) can follow
-- another variant's content. content_sources = { specs?|overview?|box?: <source variant uuid> }.
-- Resolution (src/lib/catalog/variant-content.ts): own override key wins (Custom); else the linked source variant's OWN
-- override for that block, else the SOURCE variant's product block; else the main (parent product) block.
-- There is deliberately no foreign key: a link to a deleted variant falls back to the main block.
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "content_sources" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "product_variants" DROP CONSTRAINT IF EXISTS "product_variants_content_sources_object";
--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_content_sources_object" CHECK (jsonb_typeof("product_variants"."content_sources")='object');
