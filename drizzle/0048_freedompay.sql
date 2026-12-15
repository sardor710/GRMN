-- Migration 0048_freedompay (additive/idempotent; owner 2026-12-15, FreedomPay card payments).
-- 1. `freedompay` joins the real-provider names in the payment_attempts / payment_transactions / refunds checks
--    (environment sandbox = FreedomPay test mode, live = real money). No row changes.
-- 2. payment_attempts.redirect_url: the provider's payment page for an open attempt, so a shopper who left the page
--    can be sent back to it. It is a https URL on the provider's own domain, never a secret.
ALTER TABLE "payment_attempts" DROP CONSTRAINT IF EXISTS "payment_attempts_context_valid";--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_context_valid" CHECK ((("payment_attempts"."provider"='demo' AND "payment_attempts"."environment"='demo') OR ("payment_attempts"."provider" IN ('kaspi','secondary','freedompay') AND "payment_attempts"."environment" IN ('sandbox','live')) OR ("payment_attempts"."provider"='manual' AND "payment_attempts"."environment"='live' AND "payment_attempts"."merchant_account"='manual') OR ("payment_attempts"."provider"='sandbox' AND "payment_attempts"."environment"='sandbox')) AND length(btrim("payment_attempts"."merchant_account"))>0 AND length(btrim("payment_attempts"."merchant_reference"))>0 AND ("payment_attempts"."provider_session_id" IS NULL OR length(btrim("payment_attempts"."provider_session_id"))>0));--> statement-breakpoint
ALTER TABLE "payment_transactions" DROP CONSTRAINT IF EXISTS "payment_transactions_fields_valid";--> statement-breakpoint
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_fields_valid" CHECK ("payment_transactions"."currency"='KZT' AND "payment_transactions"."amount_minor">0 AND (("payment_transactions"."provider" IN ('kaspi','secondary','freedompay') AND "payment_transactions"."environment" IN ('sandbox','live')) OR ("payment_transactions"."provider"='manual' AND "payment_transactions"."environment"='live' AND "payment_transactions"."merchant_account"='manual') OR ("payment_transactions"."provider"='demo' AND "payment_transactions"."environment"='demo' AND "payment_transactions"."merchant_account"='demo') OR ("payment_transactions"."provider"='sandbox' AND "payment_transactions"."environment"='sandbox')) AND "payment_transactions"."kind" IN ('authorization','capture','void') AND length(btrim("payment_transactions"."external_id"))>0 AND length(btrim("payment_transactions"."merchant_account"))>0 AND length(btrim("payment_transactions"."dedupe_key"))>0 AND jsonb_typeof("payment_transactions"."evidence")='object' AND "payment_transactions"."refund_epoch">=0);--> statement-breakpoint
ALTER TABLE "refunds" DROP CONSTRAINT IF EXISTS "refunds_fields_valid";--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_fields_valid" CHECK ("refunds"."currency"='KZT' AND "refunds"."amount_minor">0 AND "refunds"."version">0 AND (("refunds"."provider" IN ('kaspi','secondary','freedompay') AND "refunds"."environment" IN ('sandbox','live')) OR ("refunds"."provider"='manual' AND "refunds"."environment"='live' AND "refunds"."merchant_account"='manual') OR ("refunds"."provider"='demo' AND "refunds"."environment"='demo' AND "refunds"."merchant_account"='demo') OR ("refunds"."provider"='sandbox' AND "refunds"."environment"='sandbox')) AND length(btrim("refunds"."merchant_account"))>0 AND ("refunds"."provider_refund_id" IS NULL OR length(btrim("refunds"."provider_refund_id"))>0) AND "refunds"."idempotency_key" ~ '^[ -~]{16,128}$' AND "refunds"."request_hash" ~ '^[0-9a-f]{64}$' AND "refunds"."status" IN ('reserved','pending','unknown','succeeded','failed','cancelled'));--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD COLUMN IF NOT EXISTS "redirect_url" text;--> statement-breakpoint
ALTER TABLE "payment_attempts" DROP CONSTRAINT IF EXISTS "payment_attempts_redirect_valid";--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_redirect_valid" CHECK ("payment_attempts"."redirect_url" IS NULL OR ("payment_attempts"."redirect_url" ~ '^https://[^\s]+$' AND char_length("payment_attempts"."redirect_url")<=2048));
--> statement-breakpoint
-- 3. The attempt-identity guard (0003, 0021) refuses any change but status/session/version/time. The payment page
--    address is set once, when the session starts, so it joins the allowed columns and then stays fixed. Everything
--    else in the function is unchanged from 0021.
CREATE OR REPLACE FUNCTION payments_guard_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_mode text; v_amount bigint;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (to_jsonb(NEW)-ARRAY['status','provider_session_id','redirect_url','version','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','provider_session_id','redirect_url','version','updated_at']) OR
       (OLD.provider_session_id IS NOT NULL AND NEW.provider_session_id IS DISTINCT FROM OLD.provider_session_id) OR
       (OLD.redirect_url IS NOT NULL AND NEW.redirect_url IS DISTINCT FROM OLD.redirect_url) OR
       (OLD.status NOT IN ('created','pending','requires_action','authorized','unknown') AND NEW.status IN ('created','pending','requires_action','authorized','unknown')) THEN
      RAISE EXCEPTION 'Payment attempt identity cannot be rewritten or reopened' USING ERRCODE='23514';
    END IF;
  END IF;
  SELECT payment_mode,total_minor INTO v_mode,v_amount FROM orders WHERE id=NEW.order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown payment order' USING ERRCODE='23503'; END IF;
  IF (NEW.provider='demo')<>(v_mode='demo') OR NEW.amount_minor<>v_amount OR
     (NEW.provider='demo' AND NEW.status NOT IN ('created','pending','simulated','captured','failed','cancelled')) THEN
    RAISE EXCEPTION 'Payment attempt mode or amount does not match its order' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
