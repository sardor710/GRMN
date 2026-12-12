-- Migration 0043_preview-links (additive): unguessable preview tokens for draft products and blog posts.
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

--> statement-breakpoint
-- A link must not outlive the draft state it was made for: whenever a product or page leaves 'draft' (publish, archive,
-- any code path), its live links are revoked. Setting it back to draft later therefore never revives a link that may
-- already have been shared; the editor simply gets a new one.
CREATE OR REPLACE FUNCTION "grmn_revoke_preview_links"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_TABLE_NAME = 'products' THEN
    UPDATE preview_links SET revoked_at = now() WHERE product_id = NEW.id AND revoked_at IS NULL;
  ELSE
    UPDATE preview_links SET revoked_at = now() WHERE page_id = NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END $fn$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "products_revoke_preview_links" ON "products";
--> statement-breakpoint
CREATE TRIGGER "products_revoke_preview_links" AFTER UPDATE OF "status" ON "products" FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status" AND NEW."status" <> 'draft') EXECUTE FUNCTION "grmn_revoke_preview_links"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "pages_revoke_preview_links" ON "pages";
--> statement-breakpoint
CREATE TRIGGER "pages_revoke_preview_links" AFTER UPDATE OF "status" ON "pages" FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status" AND NEW."status" <> 'draft') EXECUTE FUNCTION "grmn_revoke_preview_links"();
