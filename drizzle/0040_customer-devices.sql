-- Migration 0040_customer-devices (owner 2026-12-06, additive and idempotent). Plan
-- docs/plans/2026-12-06-preorder-checkout-admin-i18n-xl.md (M3).
-- My devices: a customer can add a device they own by hand (bought elsewhere, or before the store kept serials). It
-- is shown labelled "Added by you", carries no warranty claim, and staff see it on the client's history. The product
-- link is optional (free name when the product is not in the catalog) and is cleared if the product is purged.
-- Rollback: the previous image does not know this table.
CREATE TABLE IF NOT EXISTS "customer_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"product_id" uuid REFERENCES "products"("id") ON DELETE SET NULL,
	"variant_id" uuid REFERENCES "product_variants"("id") ON DELETE SET NULL,
	"name" text NOT NULL,
	"serial" text NOT NULL,
	"purchased_on" date,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "customer_devices_fields_valid" CHECK ("customer_devices"."name"=btrim("customer_devices"."name") AND char_length("customer_devices"."name") BETWEEN 1 AND 200
		AND "customer_devices"."serial"=btrim("customer_devices"."serial") AND char_length("customer_devices"."serial") BETWEEN 1 AND 64)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_devices_user_idx" ON "customer_devices" USING btree ("user_id","created_at" DESC);
