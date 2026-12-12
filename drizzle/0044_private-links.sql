-- Migration 0044_private-links (additive/idempotent): "Private link" works for any status (draft, published, archived).
-- 1. The draft-only rule is gone: drop the triggers that revoked live links when a product/page left 'draft'.
--    Existing live links are NOT revoked and keep working.
-- 2. pages.kind accepts 'info' (footer information pages, written by a later module).
DROP TRIGGER IF EXISTS "products_revoke_preview_links" ON "products";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "pages_revoke_preview_links" ON "pages";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "grmn_revoke_preview_links"();
--> statement-breakpoint
ALTER TABLE "pages" DROP CONSTRAINT IF EXISTS "pages_fields_valid";
--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_fields_valid" CHECK (length(btrim("pages"."key"))>0 AND "pages"."kind" IN ('page','blog','banner','homepage','info') AND "pages"."status" IN ('draft','published','archived') AND "pages"."version">0 AND "pages"."publication_epoch">=0 AND ("pages"."slug" IS NULL OR (length(btrim("pages"."slug"))>0 AND "pages"."slug"=btrim("pages"."slug"))));
