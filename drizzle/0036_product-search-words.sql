-- Migration 0036_product-search-words (smart search M2, owner 2026-12-04; additive and idempotent): admin "Search words"
-- per product and language, {en?: string[], ru?: string[], kk?: string[]} (at most 30 words per language, each at most
-- 40 characters, enforced by the admin save). The in-memory search index matches them; nothing else reads them.
-- Rollback: the previous image ignores the column; drop it only after that image is live.
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "search_words" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "products_search_words_object";--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_search_words_object" CHECK (jsonb_typeof("search_words")='object');
