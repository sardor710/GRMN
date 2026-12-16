-- Migration 0049_access-control (additive/idempotent): custom staff roles and three finer permissions.
-- 1. roles: free-form codes (was a fixed list of five), display name, description, is_system (locked roles).
-- 2. permissions: traffic:read, discounts:write, roles:manage; each is granted to every role that held the guard
--    code it was split from (orders:read, catalog:write, staff:manage) so nobody's access changes.
ALTER TABLE "roles" DROP CONSTRAINT IF EXISTS "roles_code_valid";
--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "name" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "description" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "is_system" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "roles" SET "name" = CASE "code"
  WHEN 'super_admin' THEN 'Super Admin' WHEN 'owner' THEN 'Owner' WHEN 'product_manager' THEN 'Product Manager'
  WHEN 'editor' THEN 'Editor' WHEN 'support' THEN 'Support'
  WHEN 'store_manager' THEN 'Store Manager' WHEN 'order_manager' THEN 'Order Manager' WHEN 'marketing' THEN 'Marketing' WHEN 'accountant' THEN 'Accountant' ELSE "code" END WHERE "name" = '';
--> statement-breakpoint
UPDATE "roles" SET "is_system" = ("code" IN ('super_admin','owner'));
--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_code_valid" CHECK ("roles"."code" ~ '^[a-z][a-z0-9_]{1,39}$' AND char_length("roles"."name") <= 60 AND char_length("roles"."description") <= 300);
--> statement-breakpoint
INSERT INTO "permissions" ("id", "code") SELECT gen_random_uuid(), c FROM (VALUES ('traffic:read'), ('discounts:write'), ('roles:manage')) AS v(c) ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", np."id" FROM "role_permissions" rp
JOIN "permissions" op ON op."id" = rp."permission_id"
JOIN (VALUES ('orders:read','traffic:read'), ('catalog:write','discounts:write'), ('staff:manage','roles:manage')) AS m(old_code, new_code) ON m.old_code = op."code"
JOIN "permissions" np ON np."code" = m.new_code
ON CONFLICT DO NOTHING;
