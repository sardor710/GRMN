-- Migration 0033_preview-links (additive): unguessable preview tokens for draft products and blog posts.
-- One live (not revoked) link per target; a link only resolves while its target is still a draft (checked in the service).
CREATE TABLE IF NOT EXISTS "preview_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid,
	"page_id" uuid,
	"token" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "preview_links_token_unique" UNIQUE("token"),
	CONSTRAINT "preview_links_one_target" CHECK (num_nonnulls("preview_links"."product_id","preview_links"."page_id")=1)
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "preview_links" ADD CONSTRAINT "preview_links_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "preview_links" ADD CONSTRAINT "preview_links_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "preview_links" ADD CONSTRAINT "preview_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "preview_links_product_live_unique" ON "preview_links" USING btree ("product_id") WHERE "preview_links"."revoked_at" IS NULL AND "preview_links"."product_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "preview_links_page_live_unique" ON "preview_links" USING btree ("page_id") WHERE "preview_links"."revoked_at" IS NULL AND "preview_links"."page_id" IS NOT NULL;
