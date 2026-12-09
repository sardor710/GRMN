-- Migration 0041_variant-model-name (owner 2026-12-09, additive and idempotent).
-- product_variants.model_name: the model's own name when one product page sells several models (garmin.com's
-- per-sku productName, e.g. Montana® 710 / 710i / 760i). The product page heading shows it for the selected
-- variant; NULL = the product name. Rollback: the previous image ignores the column.
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "model_name" text;
