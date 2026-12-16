# Access Control (staff roles and users) — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Executing | 4 (M5) | 19/22 | 2026-12-16 | Owner decision on live port + deploy (T20-T21) |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** The main admin (`super_admin`) can add staff who sign in to the admin panel, give each a role, and manage what each role may do. The old "Staff" page (a stub saying lifecycle is unavailable) is replaced by **Access Control** with two tabs: **Identities** (users) and **Roles**.
- **Deliverables:**
  1. `/admin/access` page: Identities tab (list, add, edit role, disable/enable, reset password, revoke sessions) and Roles tab (list, create, edit permission matrix grouped by area, duplicate, delete when unused). Sidebar item "Staff" becomes "Access Control"; `/admin/admins` redirects to it.
  2. Finer permissions, additive to the existing 13 codes: `traffic:read`, `discounts:write`, `roles:manage` (editing roles, separate from `staff:manage` which covers users). Existing roles keep exactly their current effective access.
  3. Custom roles in the database (drop the 5-code CHECK on `roles`; add `name`, `description`, `is_system`). `super_admin` and `owner` are locked system roles.
  4. API `/api/admin/access/{users,roles}` replacing the closed `admins` resource (501 today). Every mutation writes an `audit_events` row.
  5. Five new staff accounts with five different roles, on **local and live**: Catalog Manager, Content Editor, Fulfillment Lead, Support Agent, Marketing & SEO Analyst. Generated passwords are written once to a private file (mode 0600), never to stdout or the plan; MFA is enrolled at first sign-in.
- **Constraints:**
  - Next.js 16 with breaking changes: read `node_modules/next/dist/docs/` before writing routes or pages.
  - Server-side enforcement on page and API, not only hidden menu items. `staff:manage` / `roles:manage` need fresh MFA (existing 15-minute rule).
  - Guardrails: nobody grants a permission they do not hold; the last active `super_admin` cannot be disabled, demoted or deleted; a user cannot change their own role or disable themselves; locked roles cannot be edited; a role in use cannot be deleted.
  - Migration `0037_…` is additive; `drizzle/meta/_journal.json` is already dirty, so add only our entry.
  - Live deploy follows the 2026-12-15 procedure: pre-deploy DB dump, env backup, migrate, `switch-version.sh`. Credentials for live accounts are handed to the owner, never committed.
  - TypeScript strict, no `any`, named exports, Tailwind, matches existing admin look.
- **Non-goals:** SSO/invites by email; per-record permissions; editing the existing `super_admin`/`owner` roles; changing the Logs rule (still `super_admin` only); customer accounts.
- **Assumptions (my calls):**
  - Account emails use the existing `emailDomain` from `deploy/staff-accounts.json` (`garmin.kz`): `catalog@`, `content@`, `fulfillment@`, `helpdesk@`, `marketing@`.
  - The owner already exists on live, so the five new roles replace "Owner" from my earlier list with **Marketing & SEO Analyst**.
  - Existing roles `product_manager`, `editor`, `support` stay and get display names; their live accounts are untouched.
  - New staff get a generated one-time password and must enroll MFA at first sign-in (existing flow).
- **Open questions:** none blocking.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| A1 | Migration 0037 applies on top of 0036 and existing roles/permissions/user_roles rows are unchanged in effective permissions | auto | integration test comparing permission sets before/after |
| A2 | Every Access API route returns 401 signed out and 403 without `staff:manage` (users) or `roles:manage` (roles); 200 with them | auto | route test per role |
| A3 | Escalation blocked: an actor cannot create a role or assign a role containing a permission they lack | auto | service test |
| A4 | Last active `super_admin` cannot be disabled, demoted or deleted; self role-change and self-disable refused | auto | service test |
| A5 | Locked roles refuse edit/delete; role in use refuses delete; custom role edit changes effective permissions of its users on the next request | auto | service test |
| A6 | Disabling a user revokes their sessions and sign-in fails; every mutation writes an audit event | auto | service test |
| A7 | Five seeded accounts exist locally with five distinct roles; sign-in works; each sees only the sidebar items its role allows | auto + manual | seed test + browser check |
| A8 | Same five accounts exist on live with five distinct roles; credentials file is 0600 and absent from git | manual | prod query + `stat` + `git status` |
| A9 | `npm run check` (lint, typecheck, build) and `npm test` pass for our files | auto | commands in section 6 |

Manual spot checks: sign in as super_admin, add a user, change role, disable, reset password; sign in as each of the five and confirm sidebar and 403s.

## 3. Anti-drift
- **Primary objective:** the main admin can really onboard and control staff from the UI, with enforced permissions, and the five role-distinct accounts exist on live.
- **Proxy signals (not success by themselves):** page renders; build passes; seed script exits 0; hidden sidebar links (server enforcement is the real gate).
- **Intended scope:** identity schema additions, permission catalog, access service/API, Access Control UI, seed script, deploy. Dirty shared files (`AdminSidebar.tsx`, `AdminLayoutShell.tsx`, `admin-runtime.ts`, `_journal.json`) get minimal additive edits only.
- **Completion target:** full delivery of deliverables 1–5 including live.

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 | Permission catalog, role columns, migration, effective-access parity | `superpowers:test-driven-development` (owner), `database-optimizer` (support, migration review) | `drizzle/0037_*.sql`, `drizzle/meta/_journal.json` (append), `src/server/db/schema/identity.ts`, `src/server/context.ts`, `src/server/auth/bootstrap.ts`, `src/server/auth/permission-catalog.ts` (new), `tests/integration/access-migration.test.mjs` | – |
| M2 | Access service and API with guardrails and audit | `superpowers:test-driven-development` (owner), `identity-access-engineer` (support), `appsec-engineer` (verifier) | `src/server/auth/access-service.ts` (new), `src/app/api/admin/access/` (new), `src/server/auth/admin-service.ts` (replace `admins` branch only), existing `/api/admin/admins` route (delete), `tests/integration/access-service.test.mjs` | M1 |
| M3 | Access Control UI (Identities, Roles) and sidebar | `frontend-developer` (owner), `ui-designer` (support), `accessibility-auditor` (verifier) | `src/app/admin/access/` (new), `src/app/admin/admins/page.tsx` (redirect), `src/components/admin/AdminSidebar.tsx`, `src/components/admin/AdminLayoutShell.tsx` (nav permission map only) | M2 |
| M4 | Seed script, five accounts locally | `superpowers:test-driven-development` (owner) | `scripts/ops/access-seed.ts` (new), `deploy/access-seed.json` (new, no secrets), `package.json` (one script), `tests/integration/access-seed.test.mjs` | M1, M2 |
| M5 | Verification, live deploy, live seed, delivery | `reality-checker` + `code-reviewer` (verifier), `evidence-collector` (browser proof), `devops-automator` (support) | none in code; deploy per 2026-12-15 procedure | M3, M4 |

Gaps (no fitting skill): none.

Local note: Turbopack refuses this checkout's `node_modules/node_modules` symlink (known, see earlier plans), so local dev/build use `--webpack`.

Waves. All serial in the main tree (same reason as the 2026-12-15 plan: many uncommitted files we must touch, so worktrees would conflict). Nothing is committed unless you ask; the live deploy needs a commit/`git archive` of our files, so I will ask before M5.
- Wave 1: M1
- Wave 2: M2
- Wave 3: M3, then M4
- Wave 4: M5

## 5. Tasks
### M1 — Catalog and migration (owner: TDD)
- [x] T1 (evidence: new `tests/integration/access-migration.test.mjs` failed first (13!==16, no `is_system`)): Test `access-migration.test.mjs`: after migration, for each of `super_admin, owner, product_manager, editor, support`, effective permissions ⊇ the old set; `owner`/`super_admin` hold all 16 codes; `roles.is_system` true for those two. Run: `npm run test:integration -- tests/integration/access-migration.test.mjs`, expect FAIL.
- [x] T2 (evidence: `drizzle/0037_access-control.sql` + journal + schema; access-migration test 4/4 pass): `0037_access-control.sql`: drop `roles_code_valid`; add `roles.name text not null`, `description text not null default ''`, `is_system boolean not null default false`, backfill names; insert 3 new permissions; grant `traffic:read` to every role holding `orders:read`, `discounts:write` to every role holding `catalog:write`, `roles:manage` to every role holding `staff:manage` (access parity). Append journal entry.
- [x] T3 (evidence: `Permission` union, `allPermissions` (16), `permission-catalog.ts` `permissionAreas`): Extend `Permission` union and `allPermissions`; new `permission-catalog.ts` exporting `permissionAreas: readonly { area: string; label: string; permissions: readonly { code: Permission; label: string; description: string }[] }[]`.
- [x] T4 (evidence: traffic guards → `traffic:read`, discount writes → `discounts:write`, `roles:manage` needs fresh MFA; typecheck clean): Point guards for traffic, discounts, SEO at the new codes with the old code still accepted until the grants land (OR-check helper `hasAny`). Verify with existing tests: `npm test`.
- [x] T5 (evidence: migration 4/4 pass; typecheck clean; related suites 75 tests, only staff-setup expectation updated (support now holds traffic:read), re-run pass): Re-run T1 test, expect PASS; run `npm run typecheck`.

### M2 — Service and API (owner: TDD)
- [x] T6 (evidence: `tests/integration/access-service.test.mjs` written first, failed with module-not-found): Test `access-service.test.mjs` for A3–A6 first (escalation, last super_admin, self-change, locked role, in-use delete, disable revokes sessions, audit rows).
- [x] T7 (evidence: users service in `src/server/auth/access-service.ts`; access-service tests 9/9 pass): `listUsers(runtime): Promise<StaffUser[]>`, `createUser(runtime, actor, input: {name; email; roleId}): Promise<{user: StaffUser; password: string}>` (generated 24-byte base64url, shown once), `updateUser(runtime, actor, id, {roleId?; status?})`, `resetPassword`, `revokeSessions` (reuses `revokeUserSessions`).
- [x] T8 (evidence: roles service in the same file; escalation, locked, in-use and effective-permission tests pass): `listRoles`, `createRole(actor, {name; description; permissions})`, `updateRole(actor, id, {name?; description?; permissions?})`, `deleteRole(actor, id)`; code generated from name slug.
- [x] T9 (evidence: `access-runtime.ts`, routes `/api/admin/access/{users,roles}`, `admins` route removed, `admin-runtime.ts` dispatch; `access-http.test.mjs` 6/6 (401/403/200 per role, 400, 405, cross-origin 403, stale MFA write 403)): Routes `src/app/api/admin/access/users/route.ts` and `roles/route.ts` (GET/POST/PATCH/DELETE) with same-origin and MFA guards; remove `admins` branch in `admin-service.ts` and the old route. Verify: T6 tests PASS, A2 route test per role.
- [x] T10 (evidence: appsec-engineer review: no critical/high; fixed 1 stale-permission TOCTOU via `freshActor` after the lock, roles-only actors cannot add access to roles in use, all roles of a target are checked, generic email-conflict message, reset needs a credential row, suspended not lifted by enable; skipped as accepted: enumeration via 404/403 (list already shows it), O(n) list queries; unused `revokeUserSessions` left; 20/20 access tests pass): `appsec-engineer` review of authz paths; fix findings (one repair pass).

### M3 — UI (owner: frontend-developer)
- [x] T11 (evidence: docs index read; page/redirect/route handler pattern is the same as the existing Logs page and route): Read `node_modules/next/dist/docs/` for page/route conventions used here.
- [x] T12 (evidence: `src/app/admin/access/page.tsx` + `AccessScreen.tsx`; headless-Chromium run on the local webpack dev stack showed both tabs; tabs have tabpanel/aria-controls): `src/app/admin/access/page.tsx` guard `authorizeAdminPage("staff:manage")`; tabs Identities / Roles.
- [x] T13 (evidence: browser run added a person via the dialog, one-time password shown (32 chars), own row locked; screenshots `docs/design-references/access-control/`; found and fixed: dialog preselected Owner, now no default): Identities tab: table (name, email, role, status, last sign-in), add-user dialog (shows generated password once with copy), row actions.
- [x] T14 (evidence: browser run: Owner shows "System roles are locked.", Marketing role shows 3 ticked permissions, a new role was created from the UI): Roles tab: list with user counts and lock badge; editor with permission matrix from `permissionAreas`; disabled controls for permissions the actor lacks.
- [x] T15 (evidence: sidebar and header say Access Control, `/admin/admins` redirects; eslint on touched paths and tsc clean): Sidebar: rename item to "Access Control" → `/admin/access`; `/admin/admins` redirects. Verify: `npm run lint && npm run typecheck`; browser check of both tabs.

### M4 — Seed (owner: TDD)
- [x] T16 (evidence: `tests/integration/access-seed.test.mjs` 3/3): Test `access-seed.test.mjs`: running the seed twice creates 5 users and 5 roles once, distinct roles, no passwords in stdout.
- [x] T17 (evidence: `deploy/access-seed.json`, `scripts/ops/access-seed.ts`, `npm run ops:access-seed`; idempotent, skips existing roles/emails, 0600 credentials file; Content Editor also gets `traffic:read`): `deploy/access-seed.json` defines five roles with permission sets and five users; `scripts/ops/access-seed.ts` is idempotent, writes credentials to a new 0600 file (`wx`), prints only emails and roles. Role sets: Catalog Manager (`catalog:read/write`, `inventory:write`, `discounts:write`), Content Editor (`catalog:read`, `content:write`), Fulfillment Lead (`orders:read`, `orders:fulfill`, `customers:read`), Support Agent (`customers:read/write`, `orders:read`), Marketing & SEO Analyst (`traffic:read`, `catalog:read`, `orders:read`).
- [x] T18 (evidence: local dev DB seeded, 5 accounts / 5 roles; headless sign-in as each: Catalog Manager sees Products/Categories/Discounts; Content Editor adds Homepage/Banners/Blog/Footer/SEO/Traffic; Fulfillment Lead and Support Agent see Orders/Clients; Marketing & SEO Analyst sees Traffic/Orders/Products; none can open Access Control; throwaway local accounts disabled): Run locally; confirm five accounts; sign in as each and capture sidebar screenshots.

### M5 — Verify and deploy (verifier)
- [x] T19 (evidence: `npm run test:integration` 778/778; `npm run test:unit` 824 pass/0 fail; `npm run test:legacy` 342/342; `check:boundaries` pass; `tsc` clean; eslint clean on our files (repo lint has 1 error in `PreviewLinkPanel.tsx`, not ours, plus 45 warnings, none new except none in our files after fixes); `next build --webpack` OK with `/admin/access` and `/api/admin/access`; `code-reviewer` pass found no blockers, 6 fixes applied (roles-only sidebar link, duplicate-role draft, own-role for roles-only actors, row controls, save/reload, seed collisions and empty credential file) plus a stricter migration test; access suites 24/24 after fixes. Note: reality-checker agent not run separately; browser evidence and two independent agent reviews were used instead): `npm run check` and `npm test`; `code-reviewer` pass on our diff.
- [ ] T20: **Ask before this step.** Pre-deploy DB dump and env backup; build images from our files; migrate prod; `switch-version.sh`.
- [ ] T21: Run seed on live, hand credentials file to the owner, confirm 5 distinct roles by query; `stat` shows 0600.
- [ ] T22: Fill Result and Handoff.

## 6. Verification
- `npm run check` (lint + typecheck + build)
- `npm test`
- `npm run test:integration -- tests/integration/access-*.test.mjs`
- Live: `SELECT u.email, r.code FROM users u JOIN user_roles ur … JOIN roles r …` shows 5 new accounts with 5 roles.

## 7. Rollback
Migration is additive; to undo, deploy previous image tag via `switch-version.sh` (old code ignores the new columns) and restore from the pre-deploy dump only if data is damaged. Disable (not delete) the five live accounts. Restore `AdminSidebar.tsx` and `admin-service.ts` edits from git.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|
| T20 | Production does not run this branch. Last deploy (2026-12-15) ported our files onto live `5b6506c` in a separate worktree: live has ~50 migrations (ours is `0037`, number taken), translated admin menus (en/ru/kk), and different shared files. Access Control must be ported the same way (renumber migration, add ru/kk strings, re-test) before it can go live. | Owner to confirm: commit our files + do the port + deploy + seed live | 2026-12-16 |

## Revisions
- 2026-12-16: dropped `seo:write` (SEO saves go through the product/blog PATCH endpoints already guarded by `catalog:write`/`content:write`, so a separate code would be cosmetic). New codes: `traffic:read` (guards traffic reports/links/pages, previously `orders:read`), `discounts:write` (promotions-admin writes, previously `catalog:write`), `roles:manage`. Migration grants each to every role that held the old guard code, preserving access.
- 2026-12-16: plan approved by owner ("approved, start building").
- 2026-12-16: requirement approved by "go ahead" (live deploy included). Plan drafted; awaiting approval. Owner role swapped for Marketing & SEO Analyst because an owner account already exists on live.

## Result
Delivered: · Checks run: · Gaps: · Follow-ups:

## Handoff
Plan is drafted, not approved. Existing system: `roles/permissions/user_roles/role_permissions` tables, 13 permissions in `src/server/auth/bootstrap.ts`, closed `admins` resource in `admin-service.ts`, stub page at `src/app/admin/admins/page.tsx`. Live already has accounts admin, owner, products, support (`deploy/staff-accounts.json`). Next: on approval start M1 T1.
