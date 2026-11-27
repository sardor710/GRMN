-- Migration 0035_standard-staff-roles (owner 2026-11-27, additive and idempotent): the standard e-commerce staff roles
-- store_manager, order_manager, marketing and accountant, with their permissions (the same lists as
-- src/server/auth/bootstrap.ts). Permissions are linked only when the permission catalog exists (a store that has run
-- staff bootstrap); bootstrap and ops:staff-add add any missing links. Existing roles and their permissions are unchanged.
-- Rollback: the previous image ignores these roles; remove their user_roles rows first to take the access away.
ALTER TABLE "roles" DROP CONSTRAINT IF EXISTS "roles_code_valid";--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_code_valid" CHECK ("code" IN ('super_admin','owner','editor','product_manager','support','store_manager','order_manager','marketing','accountant'));--> statement-breakpoint
INSERT INTO "roles"("id","code") SELECT gen_random_uuid(),c FROM unnest(ARRAY['store_manager','order_manager','marketing','accountant']) AS c ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint
INSERT INTO "role_permissions"("role_id","permission_id")
SELECT r."id",p."id" FROM (VALUES
  ('store_manager','catalog:read'),('store_manager','catalog:write'),('store_manager','inventory:write'),('store_manager','content:write'),
  ('store_manager','customers:read'),('store_manager','customers:write'),('store_manager','orders:read'),('store_manager','orders:fulfill'),
  ('store_manager','payments:confirm'),('store_manager','payments:refund'),('store_manager','exports:create'),
  ('order_manager','catalog:read'),('order_manager','orders:read'),('order_manager','orders:fulfill'),('order_manager','inventory:write'),
  ('marketing','catalog:read'),('marketing','catalog:write'),('marketing','content:write'),('marketing','customers:read'),('marketing','customers:write'),('marketing','orders:read'),
  ('accountant','orders:read'),('accountant','customers:read'),('accountant','payments:confirm'),('accountant','payments:refund'),('accountant','exports:create')
) AS v(role_code,permission_code) JOIN "roles" r ON r."code"=v.role_code JOIN "permissions" p ON p."code"=v.permission_code
ON CONFLICT DO NOTHING;
