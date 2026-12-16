-- Migration 0050_access-delete-rights (additive/idempotent): deleting identities and roles become their own permissions.
-- staff:delete / roles:delete are granted to every role that held staff:manage / roles:manage (nobody's access changes),
-- and super_admin and owner always hold every permission.
INSERT INTO "permissions" ("id", "code") SELECT gen_random_uuid(), c FROM (VALUES ('staff:delete'), ('roles:delete')) AS v(c) ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", np."id" FROM "role_permissions" rp
JOIN "permissions" op ON op."id" = rp."permission_id"
JOIN (VALUES ('staff:manage','staff:delete'), ('roles:manage','roles:delete')) AS m(old_code, new_code) ON m.old_code = op."code"
JOIN "permissions" np ON np."code" = m.new_code
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "roles" r CROSS JOIN "permissions" p WHERE r."code" IN ('super_admin','owner')
ON CONFLICT DO NOTHING;
