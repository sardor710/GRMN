-- Migration 0042_product-deleted-at (owner 2026-12-09, additive and idempotent).
-- products.deleted_at: set when staff delete a product that was ordered or in a checkout. Such a product cannot be
-- erased (orders and the stock ledger are immutable), so its catalog data is removed, its SKUs and product code are
-- freed for a new product, and this marker hides it from the admin; orders keep their own name/SKU/price copy.
-- Rollback: the previous image ignores the column (the product stays archived and hidden from the shop).
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone;
