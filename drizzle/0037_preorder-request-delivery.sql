-- Migration 0037_preorder-request-delivery (owner 2026-12-04, additive and idempotent). Plan
-- docs/plans/2026-12-04-stock-file-delivery-preorder-request-xl.md.
-- products.delivery_mode/delivery_fee_minor: per-product delivery (free = today's store rule; fixed = fee per unit).
-- product_variants.preorder_enabled/preorder_limit/request_only: pre-order at zero stock and request-only selling.
-- order_items.supply: 'stock' lines are reserved/consumed as today; 'preorder'/'request' lines are allocated later by
-- staff (allocated = an inventory_allocations row exists). Written at insert only (order_items is snapshot-guarded).
-- cart_items.offer_id + purchase_requests: request-only models, the staff offer and its 72 h payment link.
-- Rollback: the previous image ignores every new column and table (defaults reproduce today's behaviour).
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "delivery_mode" text DEFAULT 'free' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "delivery_fee_minor" bigint;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "products" ADD CONSTRAINT "products_delivery_valid" CHECK (("delivery_mode"='free' AND "delivery_fee_minor" IS NULL) OR ("delivery_mode"='fixed' AND "delivery_fee_minor" IS NOT NULL AND "delivery_fee_minor">0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "preorder_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "preorder_limit" integer;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "request_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_preorder_valid" CHECK ("preorder_limit" IS NULL OR "preorder_limit" BETWEEN 0 AND 100000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "supply" text DEFAULT 'stock' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "order_items" ADD CONSTRAINT "order_items_supply_valid" CHECK ("supply" IN ('stock','preorder','request'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "purchase_requests" (
  "id" uuid PRIMARY KEY,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT,
  "variant_id" uuid NOT NULL,
  "user_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "contact_name" text NOT NULL,
  "contact_phone" text NOT NULL,
  "status" text DEFAULT 'new' NOT NULL,
  "staff_note" text DEFAULT '' NOT NULL,
  "offer_unit_price_minor" bigint,
  "offer_quantity" integer,
  "offer_delivery_text" text,
  "offer_token_hash" text UNIQUE,
  "offer_expires_at" timestamp with time zone,
  "offer_created_by" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "order_id" uuid REFERENCES "orders"("id") ON DELETE RESTRICT,
  "version" integer DEFAULT 1 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "purchase_requests_variant_fk" FOREIGN KEY ("variant_id","product_id") REFERENCES "product_variants"("id","product_id") ON DELETE RESTRICT,
  CONSTRAINT "purchase_requests_contact_valid" CHECK (length(btrim("contact_name")) BETWEEN 1 AND 120 AND "contact_phone" ~ '^[+][1-9][0-9]{7,14}$' AND length("staff_note")<=2000),
  CONSTRAINT "purchase_requests_status_valid" CHECK ("status" IN ('new','contacted','offered','paid','declined') AND "version">0),
  CONSTRAINT "purchase_requests_offer_valid" CHECK (
    ("offer_token_hash" IS NULL OR "offer_token_hash" ~ '^[0-9a-f]{64}$')
    AND ("offer_unit_price_minor" IS NULL OR "offer_unit_price_minor">0)
    AND ("offer_quantity" IS NULL OR "offer_quantity" BETWEEN 1 AND 99)
    AND ("offer_delivery_text" IS NULL OR length("offer_delivery_text")<=200)
    AND ("status"<>'offered' OR ("offer_token_hash" IS NOT NULL AND "offer_unit_price_minor" IS NOT NULL AND "offer_quantity" IS NOT NULL AND "offer_expires_at" IS NOT NULL))
    AND ("status"<>'paid' OR "order_id" IS NOT NULL))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "purchase_requests_queue_idx" ON "purchase_requests" ("status","created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "purchase_requests_variant_idx" ON "purchase_requests" ("variant_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "purchase_requests_order_idx" ON "purchase_requests" ("order_id");--> statement-breakpoint
ALTER TABLE "cart_items" ADD COLUMN IF NOT EXISTS "offer_id" uuid REFERENCES "purchase_requests"("id") ON DELETE RESTRICT;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cart_items_offer_idx" ON "cart_items" ("offer_id") WHERE "offer_id" IS NOT NULL;
