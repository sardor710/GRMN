-- Migration 0046_translation-jobs (additive/idempotent): background auto-translate. The editor queues a job, the
-- worker translates the saved record into RU/KZ and stores it; this table is what the editor shows (status, counts).
-- Execution itself (leases, retries) is the durable job_runs queue; at most one active job per product.
CREATE TABLE IF NOT EXISTS "translation_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"target_id" uuid NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"filled" integer DEFAULT 0 NOT NULL,
	"remaining" integer,
	"error" text,
	"requested_by" uuid,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "translation_jobs_fields_valid" CHECK ("translation_jobs"."kind" IN ('product') AND "translation_jobs"."status" IN ('queued','running','done','failed') AND "translation_jobs"."filled">=0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "translation_jobs_one_active" ON "translation_jobs" ("kind","target_id") WHERE "status" IN ('queued','running');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "translation_jobs_target_idx" ON "translation_jobs" ("kind","target_id","created_at" DESC);
