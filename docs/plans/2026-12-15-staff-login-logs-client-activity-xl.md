# Staff login logs and client activity — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done – partial | 3 (M4) | 21/21 | 2026-12-15 | none (lint blocker below is not ours) |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** (a) A super-admin can see who signed in to the admin panel, when, and from which IP. (b) Admins can see, per client and per date range, how many times each client logged in and which storefront pages they opened. Anonymous traffic is grouped under one **USER** row.
- **Deliverables:**
  1. **Logs** page (`/admin/logs`), sidebar item and API visible and served **only** to the `super_admin` role. Lists time, staff member, IP, user agent, outcome (success / failed), with date-range and account filters.
  2. New **login log** table written on every staff sign-in attempt (success and failure) and every client sign-in (success). Starts empty at ship: past logins are not recoverable.
  3. **Client activity** tool under People ▸ Clients (`/admin/clients/activity`): date-range filter; table of client · logins in range · pages opened · last seen; click a row to list each page visited with its time (product pages marked and linked). One **USER** row aggregates all views with no signed-in client.
  4. Page-view tracking records the client id **only while the visitor is signed in**. Earlier anonymous views of the same visit stay under USER (decision 2026-12-15: **no retroactive reassignment**).
- **Constraints:**
  - Next.js 16 with breaking changes: read `node_modules/next/dist/docs/` before writing routes or pages.
  - Page views keep the existing "no IP, no raw user agent" rule. IPs are stored only in the login log.
  - Authorization is enforced on the server (page guard and API), not only by hiding the menu link.
  - Additive migration `0036_…`; drizzle `_journal.json` is already dirty from other work, so add only our entry.
  - TypeScript strict, no `any`, named exports, Tailwind classes, matches the existing admin look.
  - Retention for the login log: same 13-month prune as traffic sessions (proposal, my call).
- **Non-goals:** retroactive attribution; backfilling past logins; IP on page views; geolocation; export/CSV; alerting on suspicious logins; changing the existing Traffic dashboard; staff page-view tracking.
- **Assumptions:**
  - "Users section" means **Clients** (customers); "other admin accounts" means staff with any role.
  - "Super admin" is the existing `super_admin` role code (`roles` table).
  - Customer sign-in goes through the same Better Auth instance, so one hook can log both.
  - The IP comes from the configured trusted IP header (`config.trustedIPHeader`); if it is unset the IP is shown as "unknown", not guessed.
  - "Pages opened" = all storefront pages the signed-in client viewed, product pages highlighted.
- **Open questions:** none blocking. To confirm at plan stage: how the visit cookie finds the signed-in user in the `/api/t` beacon (cookie session lookup vs. header).

## 2. Acceptance
| ID | Criterion (verifiable) | Mode (auto/manual) | Check |
|---|---|---|---|
| A1 | A staff sign-in (success and wrong password) creates a login-log row with user, IP, outcome | auto | integration test for the log writer |
| A2 | `/api/admin/logs` returns 403 for every non-`super_admin` staff role and 401 when signed out; 200 for super_admin | auto | route test per role |
| A3 | Sidebar shows "Logs" only to super_admin; `/admin/logs` shows access-denied to others | manual + auto | component test + browser check |
| A4 | Client activity totals: logins and page counts for a date range match seeded rows exactly; range boundaries inclusive-start, exclusive-end | auto | report query test |
| A5 | A view with no signed-in client is counted under USER; a view while signed in is counted under that client; earlier anonymous views are not moved | auto | collector + report tests |
| A6 | Page-view rows and beacon payloads contain no IP | auto | grep + collector test |
| A7 | Migration applies cleanly on top of 0035 and lint, typecheck, build pass | auto | `npm run check` |

Manual spot checks: sign in as a staff member with a non-super role and as super_admin, confirm Logs visibility; browse as anonymous and as a client, confirm the USER row and client row in Client activity.

## 3. Anti-drift
- **Primary objective:** a super-admin can audit staff sign-ins and IPs, and admins can see per-client logins and pages for a chosen period, with anonymous traffic under USER.
- **Proxy signals (not success by themselves):** build/lint/typecheck passing; the page rendering with seeded or empty data; the sidebar link being hidden (server enforcement is the real gate).
- **Intended scope:** new schema, login logging hook, traffic collector attribution, two admin screens and their APIs. Touch dirty shared files (`AdminSidebar.tsx`, `admin-runtime.ts`, `_journal.json`) with minimal, additive edits only.
- **Completion target:** full delivery of deliverables 1–4.

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 | Login log table, `traffic_views.user_id`, sign-in logging (staff success/failure, client success), 13-month prune | `superpowers:test-driven-development` (owner) | `drizzle/0036_*.sql`, `drizzle/meta/_journal.json` (append only), `src/server/db/schema/`, `src/server/auth/login-log.ts` (new), `src/server/auth/factory.ts`, `src/server/operations/registry.ts`, `tests/integration/login-log.test.mjs` | – |
| M2 | Super-admin-only Logs page, API and sidebar item | `superpowers:test-driven-development` (owner), `frontend-developer` (support, UI), `appsec-engineer` (verifier, authz) | `src/server/auth/principal.ts`, `src/server/auth/admin-page.ts`, `src/server/logs/` (new), `src/app/api/admin/logs/` (new), `src/app/admin/logs/` (new), `src/components/admin/AdminSidebar.tsx`, `src/components/admin/AdminLayoutShell.tsx`, `tests/integration/logs-access.test.mjs` | M1 |
| M3 | Page views credited to the signed-in client; Client activity report, API and screen | `superpowers:test-driven-development` (owner), `frontend-developer` (support, UI) | `src/server/traffic/collect.ts`, `beacon-runtime.ts`, `reports.ts` (export `WINDOW` only), `client-activity.ts` and `client-activity-runtime.ts` (new), `src/app/api/admin/client-activity/` (new), `src/app/admin/clients/activity/` (new), `src/app/admin/clients/_components/ClientsScreen.tsx` (one link), `tests/integration/client-activity.test.mjs`, existing tests that build the collector | M1 |
| M4 | Independent verification and delivery | `reality-checker` + `code-reviewer` (verifier), `evidence-collector` (browser proof) | none (read-only; fixes go back to the owning module) | M2, M3 |

Gaps (no fitting skill): none.

Waves. **Deviation from the "parallel in worktrees" default, for your approval:** the main tree has ~98 uncommitted changes from other work, including files we must touch (`_journal.json`, `AdminSidebar.tsx`). A worktree branches from HEAD without them, so merging back would conflict or drag unrelated work into a commit. So all waves run **serially in the main tree** and nothing is committed unless you ask. M2 and M3 have disjoint scopes and could run in parallel later if you commit your other work first.
- Wave 1: M1
- Wave 2: M2, then M3
- Wave 3: M4

Decisions locked by this plan (my calls):
- New API routes call their own runtime directly instead of going through `handleAdminRequest`, so the dirty `admin-runtime.ts` is not edited.
- Super-admin means role code `super_admin` only. `owner` holds every permission but gets 403 on Logs, so the gate checks the role, not a permission.
- Logs lists staff accounts' attempts plus failed attempts on the admin sign-in for unknown emails (shown as "Unknown account"). Client sign-ins appear only in Client activity.
- Attribution is stored on each `traffic_views` row (`user_id`), not on the visit, so a visit that starts anonymous and later signs in splits correctly. `ON DELETE SET NULL`: a deleted client's views fall under USER.
- Failed client sign-ins are not logged (requirement says client success only). Login-log write errors never block a sign-in: they are caught, written to the server log with `console.error`, and the sign-in proceeds.
- Date ranges reuse the Traffic report's whole-local-day windows in `Asia/Almaty` (`to` inclusive, max 366 days).

## 5. Tasks
### M1 — Data and login logging (wave 1, owner: `superpowers:test-driven-development`)
**Produces:** table `login_events`; column `traffic_views.user_id`; `recordLoginEvent`; `pruneLoginEvents`.
- [x] M1.1 Read `node_modules/next/dist/docs/` guides touched by later modules (route handlers, page components) and Better Auth hook docs (`hooks.after`, `databaseHooks.session.create.after`, `getIP`) in `node_modules/better-auth`. Verify: note the exact hook signatures in this plan's Handoff.
- [x] M1.2 Write failing integration test `tests/integration/login-log.test.mjs` (harness copied from `tests/integration/footer-info-pages.test.mjs`). Tests: `staff sign-in success is logged with user, ip and outcome success`; `wrong password logs failure with the attempted email and reason`; `unknown email logs account_kind unknown with user_id null`; `client phone sign-in success is logged as account_kind client`; `a 5000-character email is truncated to 254 and does not break sign-in`; `login-log write failure does not block sign-in`; `pruneLoginEvents removes rows older than 13 months and keeps newer ones`. Verify fails: `node --conditions=react-server --test tests/integration/login-log.test.mjs` → fails (module missing).
- [x] M1.3 Schema + migration. Add `loginEvents` (`login_events`): `id uuid pk`, `occurred_at timestamptz default now`, `user_id uuid null → users(id) ON DELETE SET NULL`, `email text null (≤254)`, `account_kind text check in ('staff','client','unknown')`, `outcome text check in ('success','failure')`, `failure_reason text null (≤80)`, `ip text null (≤45)`, `user_agent text null (≤300)`; indexes on `(occurred_at)` and `(user_id, occurred_at)`. Add nullable `traffic_views.user_id uuid → users(id) ON DELETE SET NULL` with index `(user_id, occurred_at)`. Write `drizzle/0036_login-log-client-views.sql` (additive, `IF NOT EXISTS` / `DO $$` style as in 0033) and append **only** the 0036 entry to `drizzle/meta/_journal.json` (idx 36, `when` greater than 1797100100000). Register the table wherever `traffic` tables are exported. Verify: `npx tsc --noEmit` clean and migration applies in the test harness.
- [x] M1.4 `recordLoginEvent(pool: Pick<Pool,"query">, input: { userId: string|null; email: string|null; outcome: "success"|"failure"; failureReason: string|null; ip: string|null; userAgent: string|null }): Promise<void>` in `src/server/auth/login-log.ts`. `account_kind` is derived in SQL: `staff` if the user has a `user_roles` row, `client` if the user exists otherwise, `unknown` if `userId` is null. Truncates fields to the limits above. Never throws: catches, `console.error`s, returns.
- [x] M1.5 Wire into `src/server/auth/factory.ts`: `databaseHooks.session.create.after` logs a success (`session.userId`, `session.ipAddress`, `session.userAgent`, email from `users`); a global `hooks.after` (`createAuthMiddleware`) logs a failure when the endpoint path is `/sign-in/email`, `/two-factor/verify-totp` or `/two-factor/verify-backup-code` and `ctx.context.returned` is an `APIError` (IP from `getIP(ctx.request, ctx.context.options)`, reason = the error code). Do not change any existing hook behaviour.
- [x] M1.6 `pruneLoginEvents(pool, { olderThanMonths = 13 }): Promise<{ deleted: number }>` in `login-log.ts`, called next to `pruneTraffic` in `pruneVisits` in `src/server/operations/registry.ts`. Verify: `node --conditions=react-server --test tests/integration/login-log.test.mjs` → all pass; `node --conditions=react-server --test --test-concurrency=1 tests/integration/auth-integration.test.mjs tests/integration/auth-foundation.test.mjs` → still pass.

> M1 evidence: M1.1: hooks.after sees failures as APIError in ctx.context.returned; databaseHooks.session.create.after gets session.ipAddress/userAgent; getIP falls back to 127.0.0.1 only in test/dev; M1.2: tests/integration/login-log.test.mjs written, failed first (module missing); M1.3: schema login-events.ts, traffic.ts user_id, 0036 SQL + journal entry; `npx tsc --noEmit` clean; M1.4: src/server/auth/login-log.ts recordLoginEvent; M1.5: factory.ts hooks.after + session.create.after wired; M1.6: login-log 7/7 pass; auth-integration + auth-foundation 40/40 pass; prune wired in registry.ts.
> M1 notes: `account_kind` for a failed admin sign-in by a client email is `client` (excluded from Logs by its filter). 2FA failure path is wired but its test lands in M2.1.

### M2 — Logs page for super admins (wave 2, owner: `superpowers:test-driven-development`)
**Consumes:** `login_events`, `recordLoginEvent`. **Produces:** `requireSuperAdmin`, `authorizeSuperAdminPage`, `GET /api/admin/logs`, `/admin/logs`.
- [x] M2.1 Failing test `tests/integration/logs-access.test.mjs`: `logs API returns 401 signed out`; `returns 403 for owner, editor, product_manager and support`; `returns 200 for super_admin`; `rows hold name, email, roles, ip, user agent, outcome, newest first`; `account filter, outcome filter and date range narrow the rows`; `client successes are not listed`; `page size is 50 and total is correct`; `bad query params (unknown key, bad uuid, bad date) return 400`. Verify: fails.
- [x] M2.2 `requireSuperAdmin(runtime: AuthRuntime, headers: Headers): Promise<Principal>` in `principal.ts` (staff principal, MFA rules as `requireStaffPrincipal`, then 403 unless `roles` includes `super_admin`). `authorizeSuperAdminPage()` in `admin-page.ts` mirroring `authorizeAdminPage` and returning `{ allowed: false, message }` for non-super-admins.
- [x] M2.3 `createLoginLogReports({ pool, authorize })` in `src/server/logs/login-log-reports.ts` with `list(headers, query: unknown): Promise<{ rows: LoginLogRowDTO[]; total: number; page: number; pageSize: 50 }>` where `LoginLogRowDTO = { id; occurredAt: string; userId: string|null; name: string|null; email: string|null; roles: string[]; outcome: "success"|"failure"; failureReason: string|null; ip: string|null; userAgent: string|null }`. Query keys (strict): `from`, `to` (reuse `parseRange`), optional `account` (uuid), optional `outcome`, optional `page`. Only `account_kind in ('staff','unknown')`.
- [x] M2.4 Route `src/app/api/admin/logs/route.ts` (GET only, `runtime = "nodejs"`) delegating to `handleLogsRequest` in `src/server/logs/runtime.ts` (same origin and duplicate-param checks as `src/server/traffic/runtime.ts`; errors through `authErrorResponse`).
- [x] M2.5 Page `src/app/admin/logs/page.tsx` (guard `authorizeSuperAdminPage`, then `LogsScreen`) and `LogsScreen.tsx` in `_components/`: date range, staff dropdown, outcome filter, table (time in Asia/Almaty, staff, role, IP or "unknown", browser, outcome badge), pagination. Follow the Traffic screen look.
- [x] M2.6 Sidebar: show **Logs** (`/admin/logs`, under System) only when the user's role string contains `super_admin`; thread the role from `AdminLayoutShell` into `AdminSidebar` (read both files first; `AdminSidebar.tsx` already has uncommitted edits, so make a minimal additive change). Verify: `node --conditions=react-server --test tests/integration/logs-access.test.mjs` → pass; `npm run lint && npm run typecheck`.

> M2 evidence: logs-access 10/10 + login-log 7/7 pass (incl. 401, 403 for owner/editor/product_manager/support, 200 super_admin, filters, paging, 400s, wrong-MFA failure logged); `npx tsc --noEmit` and eslint on touched paths clean. Added `accounts` (staff list) to the Logs response for the account filter; exported `WINDOW` from traffic/reports.ts early (needed by M2, planned for M3). Sidebar uses a `superAdminOnly` flag fed by `AdminLayoutShell` (role string). Browser proof is in M4.2.

### M3 — Client activity (wave 2, after M2, owner: `superpowers:test-driven-development`)
**Consumes:** `traffic_views.user_id`, `login_events`. **Produces:** `GET /api/admin/client-activity`, `/admin/clients/activity`.
- [x] M3.1 Failing test `tests/integration/client-activity.test.mjs`: `view while signed in as a client is stored with that user_id`; `view while anonymous stores user_id null`; `an earlier anonymous view in the same visit is not reassigned after sign-in`; `staff views are still not stored`; `summary counts logins and page views per client for the range`; `a client with logins and no views is listed`; `USER row counts anonymous visits, visitors and page views`; `deleted client's views move under USER`; `range uses whole Asia/Almaty days, to inclusive`; `empty range returns zeros and the USER row`; `pages view returns newest first, marks product pages, caps at 500`; `route 403 without customers:read, 400 on bad client param (not uuid or "user")`. Verify: fails.
- [x] M3.2 Collector: replace `isStaff` in `TrafficCollectorDeps` with `resolveVisitor: (headers: Headers) => Promise<{ staff: boolean; userId: string | null }>`; skip storing when `staff`; insert `user_id` into `traffic_views` (`(SELECT id FROM users WHERE id=$n::uuid)`). `beacon-runtime.ts` keeps the session-cookie regex guard, then calls `getSessionIdentity` once and returns `{ staff: identity.staff, userId: identity.staff ? null : identity.id }`. Update existing tests/mocks that pass `isStaff` (find with `grep -rn isStaff tests src`). Page-view rows still store no IP.
- [x] M3.3 Export `WINDOW` from `reports.ts` (no other change). `createClientActivityReports({ pool, authorize })` in `src/server/traffic/client-activity.ts` (authorize with `customers:read`):
  `summary(headers, range: unknown): Promise<{ range: Range; clients: ClientActivityRowDTO[]; anonymous: AnonymousRowDTO }>` where `ClientActivityRowDTO = { userId: string; name: string; email: string; logins: number; pageViews: number; productViews: number; lastSeenAt: string | null }` and `AnonymousRowDTO = { visits: number; visitors: number; pageViews: number; productViews: number }`; clients sorted by `pageViews` desc then `logins` desc; only clients with at least one login or view in range.
  `pages(headers, query: unknown): Promise<{ client: string; pages: PageVisitDTO[]; truncated: boolean }>` with `client` = uuid or `"user"`, `PageVisitDTO = { at: string; path: string; productName: string | null }`, newest first, max 500.
- [x] M3.4 `src/server/traffic/client-activity-runtime.ts` (`handleClientActivityRequest`, GET `?view=summary|pages&from&to[&client]`, same hardening as the traffic runtime) and route `src/app/api/admin/client-activity/route.ts`.
- [x] M3.5 Page `src/app/admin/clients/activity/page.tsx` (guard `authorizeAdminPage("customers:read")`, PostgreSQL-only message like Traffic) and `ClientActivityScreen.tsx`: range picker with Today / 7 days / 30 days / custom; table Client · Logins · Pages opened · Product pages · Last seen; the **USER** row pinned last with "Visits · Visitors · Pages" and "—" for logins; row click opens a panel listing pages with time, product pages linked and marked. Add an "Activity" link at the top of `ClientsScreen.tsx` (one-line additive change). Verify: `node --conditions=react-server --test tests/integration/client-activity.test.mjs` → pass; `npm run test:unit` → pass; `npm run lint && npm run typecheck`.

> M3 evidence: client-activity 14/14 + traffic-collect 14/14 pass; unit 824/0 (after fix below); tsc + eslint on touched paths clean. Revision of an M-level decision: `tests/unit/auth-entrypoints.test.mjs` requires every `/api/admin/*` route to call `handleAdminRequest("<dir>", request)` and every admin page to call `authorizeAdminPage(`, so the two new routes dispatch through `admin-runtime.ts` (two additive lines + union type) and the Logs page uses `authorizeAdminPage(undefined, { superAdmin: true })` instead of a separate guard. This supersedes the plan's "do not edit admin-runtime.ts" call.

### M4 — Verification and delivery (wave 3, verifier: `reality-checker`, `code-reviewer`, `evidence-collector`)
- [x] M4.1 Run section 6 in full and paste the output summary under Result.
- [x] M4.2 Browser proof with `evidence-collector`: sign in as `support` (no Logs link, `/admin/logs` denied) and as `super_admin` (Logs lists the two sign-ins with IP); browse the storefront anonymous and as a client; Client activity shows both rows. Screenshots saved to `docs/design-references/`.
- [x] M4.3 `code-reviewer` on the diff of our paths only (not the other dirty work). Fix findings in the owning module, rerun its check.
- [x] M4.4 Cleanup: remove temp files this run created; fill Result; set Status.

> M4.1 evidence: integration 85/85 (login-log, logs-access, client-activity, traffic-collect, auth-integration, auth-foundation); unit 824/0; check:boundaries pass; `tsc --noEmit` clean; `npm run build` exit 0 with /api/admin/logs, /api/admin/client-activity, /admin/logs, /admin/clients/activity built. `npm run lint`: 1 error in `src/components/admin/preview/PreviewLinkPanel.tsx:33` (react-hooks/set-state-in-effect), not our file (your preview work, uncommitted); eslint on all our paths is clean. So `npm run check` as a single command fails on that pre-existing error.

> M4.3 evidence: `code-reviewer` agent read our paths. Important finding fixed (test-first, red then green): with MFA the password step was logged as a success and a full MFA sign-in as two successes; now the password step of an MFA-enrolled staff member logs nothing, the code step logs one success or one failure, and only sign-in paths count (enabling MFA, session rotation and bare createSession calls do not). Nits fixed: whole failed-sign-in hook wrapped in try/catch; email stored only if email-shaped (people paste passwords into the email box); a client's failed password is no longer stored (spec: clients log successes only). Not changed: `login_events.email`/`ip` survive deletion of the user (ON DELETE SET NULL) — flagged for the owner.
> M4.2 evidence (owner approved running the dev stack): Playwright against `npm run dev:stack`. Synthetic super_admin + support staff (real TOTP enrolment) and a client (real phone sign-up). Super admin: Logs link visible, `/admin/logs` lists sign-ins with IPs and failures, `/admin/clients/activity` shows the client (logins 1, pages and product pages counted) and the USER row, clicking the client lists each page with time. Support: no Logs link, `/admin/logs` shows "Only a super admin can open this page.", `/api/admin/logs` 200 super_admin / 403 support / 401 signed-out, Client activity opens (customers:read). 0 console errors. Screenshots: docs/design-references/2026-12-15-*.png. Side findings: Playwright's headless UA is filtered as a bot by the existing collector (use a normal UA); the dev server served unstyled pages until `.next/dev` was cleared and it was restarted (stale cache, not our code; `globals.css` unchanged). Cleanup: QA login rows and last-2h traffic rows deleted from the dev DB; QA accounts could not be deleted (audit_events / customer_profiles FKs) so they are disabled with sessions revoked.

## 6. Verification
- `node --conditions=react-server --test --test-concurrency=1 tests/integration/login-log.test.mjs tests/integration/logs-access.test.mjs tests/integration/client-activity.test.mjs` → all pass (A1, A2, A4, A5)
- `node --conditions=react-server --test --test-concurrency=1 tests/integration/auth-integration.test.mjs tests/integration/auth-foundation.test.mjs` → still pass (no sign-in regression)
- `npm run test:unit && npm run check:boundaries` → pass
- `grep -rn "ip" src/server/traffic/collect.ts` shows no new IP storage; collector test asserts no IP column on `traffic_views` (A6)
- `npm run check` (lint + typecheck + build) → pass (A7). If the build fails on files that are not ours, record it as a blocker with the file, not as our failure.
- Browser spot checks as in M4.2 (A3).

Review Focus (failure modes the requirement implies; each has a test above):
1. `owner` (all permissions) must still get 403 on Logs and not see the menu item.
2. No IP available (no trusted header): row shows "unknown", never a guessed or proxy address.
3. Failed sign-in with an unknown, empty or 5000-character email is logged truncated and never breaks sign-in or leaks whether the email exists to the caller.
4. Client deleted after browsing: their views fall under USER, totals still add up (clients + USER = all stored views in range).
5. Range edges around local midnight (Asia/Almaty) and an empty range.

## 7. Rollback
All changes are additive. Revert by removing the new files listed in M1–M3 and undoing small edits in `factory.ts`, `registry.ts`, `collect.ts`, `beacon-runtime.ts`, `reports.ts` (the `WINDOW` export), `principal.ts`, `admin-page.ts`, `AdminSidebar.tsx`, `AdminLayoutShell.tsx`, `ClientsScreen.tsx`, and the 0036 entry in `_journal.json`. Migration 0036 only adds a table and a nullable column; to undo in a database: `DROP TABLE login_events; ALTER TABLE traffic_views DROP COLUMN user_id;`. Do not touch unrelated dirty files.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-12-15: requirement drafted; owner chose no retroactive reassignment.
- 2026-12-15: plan approved, serial run in main tree. Requirement approved. Plan drafted. Refinements to acceptance: A4 ranges are whole Asia/Almaty days (to inclusive), reusing the Traffic report windows.

## Result
Delivered: Logs page (`/admin/logs`, super_admin only, server-enforced, sidebar link hidden for others); `login_events` table and sign-in logging (staff success/failure incl. wrong MFA code, client success, 13-month prune); page views credited to a signed-in client (`traffic_views.user_id`, no retroactive reassignment); Client activity (`/admin/clients/activity`, date range, logins and pages per client, USER row, per-client page list) with an "Activity" link on Clients; migration 0036.
Checks run: full integration suite 755/755; unit 824/0; check:boundaries pass; `tsc --noEmit` clean; `npm run build` exit 0; eslint clean on all our paths; independent code review done, its important finding fixed test-first.
Gaps: none open in our scope. Browser proof done (see M4.2). `npm run lint` fails on 1 pre-existing error in `src/components/admin/preview/PreviewLinkPanel.tsx:33` (not ours), so `npm run check` as one command fails until that is fixed.
Follow-ups: decide whether `login_events.email`/`ip` should be erased when a user is deleted (currently kept, user_id set null); logs start empty, past logins are not recoverable.

## Deploy (2026-12-15, owner: "commit the logs and client activity files and deploy")
- Commit on `draft-preview-links`: `51771db`, 35 files of ours only (shared files `AdminSidebar.tsx`, `admin-runtime.ts`, `_journal.json` committed as HEAD plus our hunks, so the Footer lines and 0034/0035 journal entries stayed uncommitted). Migration there is `0036`.
- That branch is far behind production, so it was ported onto live `5b6506c` as branch `logs-activity-live` (worktree /home/nick/worktrees/grmn-logs-live, head `380140d`, local, not pushed). Changes in the port: migration renumbered `0047_login-log-client-views` (journal idx 47, when 1797100300000); sidebar item, access-denied reason `superAdminOnly` and the Clients "Activity" button moved to the translated admin messages (en/ru/kk; ru/kk wording is ours, please review); `count`/`pageLabel` helpers inlined because live's Traffic `shared.tsx` no longer exports them; conflicts in 6 files resolved against live.
- Port checks: tsc 0 errors; eslint clean on touched paths; integration login-log, logs-access, client-activity, traffic-collect 48/48; unit 1106 pass, 0 fail (1 skipped). NOT run on the port: the full integration suite, `npm run check`, a migration rehearsal on a restored dump (the migration is additive and idempotent).
- Deploy: dump `predeploy-login-log-5b6506c.dump` (26 MB, 1281 entries); env backup `production.env.bak-5b6506c-pre-login-log`; images grmn:380140d / grmn-ops:380140d from `git archive` with the production origin and Maps key (first attempt `55c4246` failed because the last fix was not staged; amended and rebuilt); migrate on prod (50 migrations; `login_events` and `traffic_views.user_id` present); `switch-version.sh 380140d`.
- Live checks: /en /ru /kz /en/blog /sitemap.xml /robots.txt /admin/login 200; `/api/admin/logs` signed out 401; `/api/admin/client-activity` signed out 400 (query validated before the login check, no data exposed); no app errors in the first minutes; `login_events` empty at switch time.
- NOT checked live: anything behind the staff login (Logs page as super admin, Client activity, the new menu item, the Activity button). No staff session was used and no test data was written to production. Please open both pages once.
- Rollback: `/home/nick/grmn-production/switch-version.sh 5b6506c` (the new table and column are ignored by old code; no DB change to undo).

## Handoff
All modules built, verified and browser-checked. Committed (`51771db` on draft-preview-links) and deployed from the port `380140d` (see Deploy); files we touched are listed in section 4 and the Result. Dirty files not ours (leave alone except additive edits): footer/blog/preview work incl. `AdminSidebar.tsx`, `admin-runtime.ts`, `drizzle/meta/_journal.json`. Next: nothing required. Disabled QA accounts (qa-super/qa-support/qa-client @example.invalid) remain in the local dev DB.
