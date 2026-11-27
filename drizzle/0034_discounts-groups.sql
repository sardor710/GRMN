-- Migration 0034_discounts-groups (owner 2026-11-27, additive and idempotent): campaign codes on automatic discounts
-- (price_adjustment_rules.code), whole-product links for campaigns and promo codes, promo codes restricted to chosen
-- customers and customer groups, and customer groups (automatic rules in customer_groups.rules + manual members).
-- Plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md. The previous image (d5f53e6) ignores every new table
-- and column. Before rolling back to it, disable (status 'draft') every promo code that is customer-restricted,
-- category-scoped or linked to whole products: the old image lets anyone use a restricted code, does not reach
-- subcategories, ignores whole-product links, and its Discounts screen saves such codes as "all products" when edited.
ALTER TABLE "price_adjustment_rules" ADD COLUMN IF NOT EXISTS "code" text;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "price_adjustment_rules" ADD CONSTRAINT "price_adjustment_rules_code_valid" CHECK ("code" IS NULL OR ("code"=lower(btrim("code")) AND length("code") BETWEEN 2 AND 64));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "price_adjustment_rules_code_unique" ON "price_adjustment_rules" ("code") WHERE "code" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN IF NOT EXISTS "customer_restricted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "price_adjustment_products" (
  "rule_id" uuid NOT NULL REFERENCES "price_adjustment_rules"("id") ON DELETE RESTRICT,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT,
  PRIMARY KEY ("rule_id","product_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "price_adjustment_products_product_idx" ON "price_adjustment_products" ("product_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "promotion_products" (
  "promotion_id" uuid NOT NULL REFERENCES "promotions"("id") ON DELETE RESTRICT,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT,
  PRIMARY KEY ("promotion_id","product_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "promotion_products_product_idx" ON "promotion_products" ("product_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customer_groups" (
  "id" uuid PRIMARY KEY,
  "name" text NOT NULL,
  "kind" text NOT NULL,
  "rules" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "archived" boolean DEFAULT false NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "customer_groups_fields_valid" CHECK (length(btrim("name"))>0 AND "kind" IN ('manual','auto') AND jsonb_typeof("rules")='object' AND "version">0)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customer_group_members" (
  "group_id" uuid NOT NULL REFERENCES "customer_groups"("id") ON DELETE RESTRICT,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "added_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("group_id","user_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_group_members_user_idx" ON "customer_group_members" ("user_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "promotion_customers" (
  "promotion_id" uuid NOT NULL REFERENCES "promotions"("id") ON DELETE RESTRICT,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  PRIMARY KEY ("promotion_id","user_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "promotion_customers_user_idx" ON "promotion_customers" ("user_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "promotion_customer_groups" (
  "promotion_id" uuid NOT NULL REFERENCES "promotions"("id") ON DELETE RESTRICT,
  "group_id" uuid NOT NULL REFERENCES "customer_groups"("id") ON DELETE RESTRICT,
  PRIMARY KEY ("promotion_id","group_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "promotion_customer_groups_group_idx" ON "promotion_customer_groups" ("group_id");
