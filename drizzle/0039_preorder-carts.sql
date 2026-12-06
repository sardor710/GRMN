-- Migration 0039_preorder-carts (owner 2026-12-06, additive and idempotent). Plan
-- docs/plans/2026-12-06-preorder-checkout-admin-i18n-xl.md (M1).
-- A pre-order is bought on its own: the shopper's one-product pre-order cart is a separate carts row with
-- status 'preorder' (the regular cart keeps status 'active'). The CHECK only gains the new value and the new
-- partial unique index allows one pre-order cart per account. Rollback: the previous image only ever selects
-- status='active' carts, so it never sees a pre-order cart.
ALTER TABLE "carts" DROP CONSTRAINT IF EXISTS "carts_fields_valid";--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_fields_valid" CHECK ("carts"."currency"='KZT' AND length(btrim("carts"."market"))>0 AND "carts"."version">0 AND "carts"."line_epoch">=0 AND "carts"."expires_at">"carts"."created_at" AND "carts"."status" IN ('active','converted','merged','expired','preorder'));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "carts_preorder_user_unique" ON "carts" USING btree ("user_id","market","currency") WHERE "carts"."status"='preorder' AND "carts"."user_id" IS NOT NULL;
