-- Migration 0038_preorder-eta (owner 2026-12-06, additive and idempotent). Plan
-- docs/plans/2026-12-06-preorder-eta-clients-categories-xl.md (M1).
-- product_variants.preorder_eta: when the pre-order shipment is expected (staff type DD.MM.YY); the storefront shows
-- the weeks until it. order_items.preorder_eta: that date copied onto a pre-order line at checkout (insert only).
-- Rollback: the previous image ignores both columns.
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "preorder_eta" date;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "preorder_eta" date;
