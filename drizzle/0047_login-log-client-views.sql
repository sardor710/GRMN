-- Migration 0047_login-log-client-views (additive/idempotent): the sign-in log and per-client page views.
-- 1. login_events: one row per sign-in (staff successes and failures, client successes). Holds the IP address.
-- 2. traffic_views.user_id: the signed-in client for that single view (null = anonymous). No back-fill.
CREATE TABLE IF NOT EXISTS "login_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid,
	"email" text,
	"account_kind" text NOT NULL,
	"outcome" text NOT NULL,
	"failure_reason" text,
	"ip" text,
	"user_agent" text,
	CONSTRAINT "login_events_valid" CHECK ("login_events"."account_kind" IN ('staff','client','unknown') AND "login_events"."outcome" IN ('success','failure')
    AND ("login_events"."email" IS NULL OR char_length("login_events"."email") <= 254) AND ("login_events"."failure_reason" IS NULL OR char_length("login_events"."failure_reason") <= 80)
    AND ("login_events"."ip" IS NULL OR char_length("login_events"."ip") <= 45) AND ("login_events"."user_agent" IS NULL OR char_length("login_events"."user_agent") <= 300))
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "login_events" ADD CONSTRAINT "login_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "login_events_occurred_idx" ON "login_events" USING btree ("occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "login_events_user_occurred_idx" ON "login_events" USING btree ("user_id","occurred_at");
--> statement-breakpoint
ALTER TABLE "traffic_views" ADD COLUMN IF NOT EXISTS "user_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "traffic_views" ADD CONSTRAINT "traffic_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "traffic_views_user_occurred_idx" ON "traffic_views" USING btree ("user_id","occurred_at");
