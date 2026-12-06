# Pre-order ETA, variant selling columns, series field, client history, categories editor — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

Branch `preorder-eta-clients-categories` (worktree /home/nick/worktrees/grmn-discounts-photos), off beta5 = 228939f = live 6b01ae9 code.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done | – | 7/7 modules | 2026-12-06 | Owner review; deploy only on "Deploy" |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** owner's batch of 8 GRMN updates (2026-12-06): cleaner product buy box, pre-order ETA shown in weeks (product page + order), admin ergonomics (collapsible side menu, selling settings inside the Variants table, type-ahead series), customer purchase history with serials, required email, and a Categories editor an intern can use.
- **Deliverables:** (item 3 "confirmation" = the order-received screen after checkout; cart lines also show the pre-order weeks)
  1. **Product page buy box** (`src/components/ProductTop.tsx`): remove the Customize button. No "In stock" line when the buy button is active. Keep "Out of stock" for out-of-stock and request-only variants (request-only shows "Out of stock" plus its Request button). Pre-order shows "Delivery in N–N+2 weeks" from the variant ETA (no ETA → current pre-order note).
  2. **Pre-order ETA:** new nullable `product_variants.preorder_eta` (date). Admin types `DD.MM.YY` (e.g. `10.08.27` = 10 Aug 2027); also accepts `DD.MM.YYYY`; bad/past dates refused with a clear message. Weeks = ceil((ETA − today)/7), min 1; range shown "N–N+2 weeks" (owner picked option A). ETA in the past → "Delivery in 1–3 weeks" fallback is NOT used; instead show the plain pre-order note (staff must update ETA).
  3. **Order marks pre-order:** order items with supply `preorder` keep a snapshot of the ETA (new nullable `order_items.preorder_eta`). Customer order view (account + confirmation) and admin order detail show "Pre-order · estimated delivery N–N+2 weeks" on that line (weeks counted from today at view time; if ETA passed: "Pre-order · arriving soon").
  4. **Admin side menu collapsible** (`AdminLayoutShell`): toggle to an icon-only rail; choice remembered in localStorage; mobile behaviour unchanged.
  5. **Selling settings into the Variants table:** remove the per-variant table from General ▸ Selling (delivery price/Free stay there). Add columns to the existing `VariantsTable`: Pre-order (tick), Limit, ETA (text, enabled only when pre-order ticked; required when pre-order ticked), Pre-ordered count, Request only (tick). Same save API (`catalog/selling`), extended with `preorderEta`. Bulk on/off actions move with them.
  6. **Series type-ahead** (`GeneralTab`): single text input with suggestion list filtered as you type (case/diacritic-insensitive, "marq" → MARQ); Enter/click picks one; if no exact match offer "Create series “marq”" which creates a child of `watch-series` via the existing categories API and selects it. Exactly one series per product (existing `withSeries` rule). Clear button = no series.
  7. **Client purchase history** (Admin ▸ Clients): click a client → detail panel with name, phone, email, birthday, gender, joined date; all orders (number, date, status, total, link to the order); purchased models table (product, variant/SKU, serial numbers, order number, date). Search box on Clients also matches a serial number.
  8. **Email required:** sign-up label shows `*` (server already requires it). Checkout email becomes required (label without "(optional)", client + server validation, EN/RU/KK).
  9. **Categories editor redesign** (`src/components/admin/categories/`): two panes — left foldable tree (top item / heading / link labelled by type, selection highlighted); right editing pane with breadcrumb (e.g. Wearables ▸ Products ▸ Smartwatches), type and product count, plain fields with help text (names EN/RU/KZ, what it opens, hidden, move up/down, delete), and a live preview of that top item's dropdown with the selected entry highlighted that updates before saving. Series and Accessories tabs use the same layout with simpler fields. Same backend API and stored data.
- **Constraints:** additive migration only (0038); never show `$` to customers (₸/KZT); no BIN/bank/IBAN/legal address; RU/KK translations for every new storefront string; admin is English-only; new admin HTTP handlers use `requestURL()`; `node_modules` is a tracked symlink — never `npm ci` in the worktree; verify production build in Docker; test checkouts only on staging; no deploy without owner's "Deploy".
- **Non-goals:** no change to pre-order stock allocation logic; no per-unit delivery date per order beyond ETA snapshot; no new customer-facing account fields; no change to menu data model or storefront menu rendering; no notifications/emails about ETA.
- **Assumptions:** dates are DD.MM.YY; weeks counted from the viewer's "today" (Asia/Almaty); one ETA per variant; existing pre-orders (before 0038) have no ETA and show the plain pre-order note.
- **Open questions:** none.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| A1 | No Customize button on any product page; no "In stock" text when buy button enabled; "Out of stock" shown for out-of-stock and request-only variants | auto+manual | Playwright review of a stock / out-of-stock / request / pre-order product (`/home/nick/tools/browser`) |
| A2 | Pre-order variant with ETA 8 weeks ahead shows "Delivery in 8–10 weeks" (EN/RU/KK) | auto | unit test of weeks helper + page check |
| A3 | ETA input accepts `10.08.27`, `10.08.2027`; refuses `31.02.27`, past dates, empty while pre-order ticked | auto | unit tests on parser + selling service |
| A4 | Pre-order order line shows "Pre-order" + week range in account order view and admin order detail | manual | staging/dev checkout screenshot |
| A5 | Admin side menu collapses to icons, survives reload | manual | screenshot |
| A6 | General ▸ Selling has no variant table; Variants table has Pre-order/Limit/ETA/Pre-ordered/Request-only columns that save | auto+manual | `npm run test:cms-ui` (variant block) + screenshot |
| A7 | Series: typing "marq" suggests MARQ; typing a new name offers Create and saves it; product holds one series | manual | dev screenshot |
| A8 | Client detail shows birthday, all orders, purchased models with serials; client search by serial finds the customer | auto+manual | service test + screenshot |
| A9 | Sign-up email label marked required; checkout refuses empty email (client + server) | auto | unit test + form check |
| A10 | Categories editor: breadcrumb + typed tree + live preview; edit/move/hide/delete still work | manual + existing tests | `npm run test:cms-ui` categories block + screenshots |
| A11 | Typecheck, lint, tests, Docker build pass; migration 0038 applies on a prod copy (staging) | auto | `npm run check`, `npm test`, docker build, staging migrate |

Manual spot checks: owner-style walkthrough on staging with screenshots of every deliverable; no `$` visible.

## 3. Anti-drift
- **Primary objective:** the owner (and an intern) can do these tasks easily and customers see correct availability/ETA.
- **Proxy signals (not success by themselves):** build/typecheck passes; tests green; columns exist in DB.
- **Intended scope:** the 9 deliverables above, nothing else.
- **Completion target:** full delivery on the branch with staging verification; production deploy only on owner's "Deploy".

---

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (lead, serial) and superpowers:dispatching-parallel-agents for the paired units (each agent in its own worktree off this branch; lead merges). Steps use checkbox syntax.

**Goal (plan):** ship the 9 approved deliverables on branch `preorder-eta-clients-categories`, verified on staging.
**Architecture:** one additive migration 0038 (`product_variants.preorder_eta date`, `order_items.preorder_eta date`); a pure helper module for ETA parsing and week ranges used by server and UI; the variant selling settings stay on their own immediate-save API (`/api/admin/products/selling`) but render inside the Variants table rows; a new read-only admin endpoint for one client's history; the Categories screen is rebuilt on the existing `categoryApi` with no backend change.
**Tech stack:** Next.js 16 / React 19, PostgreSQL via `pg` + drizzle migrations, zod, node:test (+ temporary Postgres for integration), next-intl EN/RU/KK.

## Global Constraints
- Customers never see `$`; prices only ₸/KZT. Never show BIN/bank/IBAN/legal address.
- Every new storefront string in `messages/en.json`, `messages/ru.json`, `messages/kk.json`. Admin is English-only.
- Migration additive only (rollback to 6b01ae9 image must still run).
- New admin HTTP handlers build URLs with `requestURL()` and check origin on non-GET (pattern: `src/server/customers/groups-runtime.ts`).
- Never `npm ci` in the worktree (`node_modules` is a tracked symlink). Local dev: `next dev --webpack`. Production build verified in Docker.
- ETA format typed by staff: `DD.MM.YY` or `DD.MM.YYYY`; stored as ISO date. Week range text: `N–M` with en dash, M = N+2.
- "Today" for week counts = calendar date in `Asia/Almaty`.

## Review Focus
1. Existing live pre-order variants have no ETA → product page must show the old pre-order note (no "NaN weeks"), admin row shows "ETA missing" in red; saving pre-order ON for a variant with no ETA is refused by the server ("Set the ETA (DD.MM.YY) to turn pre-order on"). Test: M1 integration + M3 UI.
2. ETA today or in the past → product page plain pre-order note; order line "Pre-order · arriving soon". Test: M1 unit `weeksUntil`.
3. New unsaved variant (not yet in DB) in Variants table → selling controls disabled with "Save the product first". Test: M3 component check.
4. Series typed with different case/diacritics ("Fenix" vs "fēnix") → picks existing, never creates a duplicate. Test: M4 unit on `matchSeries`.
5. Serial search typed lowercase/with spaces ("ab 12c") → finds the unit via `grmn_serial_key()`. Test: M5 integration.

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 ETA core | migration 0038, ETA helpers, selling API ETA, catalog `preorderEta`, order snapshot + DTOs | agent_direct (lead) + `superpowers:test-driven-development` (owner) | `drizzle/0038*`, `drizzle/meta/*`, `src/server/db/schema/{catalog,commerce}.ts`, `src/lib/preorder-eta.ts`, `src/server/catalog/{selling,service}.ts`, `src/server/checkout/service.ts`, `src/server/account/service.ts`, `src/server/fulfillment/service.ts`, `src/contracts/commerce.ts`, tests | – |
| M6 Categories editor | two-pane tree + breadcrumb + live preview | `frontend-developer` agent (owner, worktree) ; `ux-architect` guidance read by owner (support) | `src/components/admin/categories/**` only | – |
| M2 Storefront + email | buy box, ETA weeks on page, pre-order on order lines (account + admin), checkout email required, sign-up `*`, i18n | agent_direct (lead) + TDD | `src/components/ProductTop.tsx`, `src/components/AccountDashboard.tsx`, `src/components/CheckoutPanel.tsx`, `src/components/account/SignUpForm.tsx`, `src/app/admin/orders/_components/board/OrderPanels.tsx`, `messages/*.json`, `src/server/checkout/service.ts` (email line only) | M1 |
| M5 Client history | detail panel, orders, models + serials, serial search | `backend-architect`-style agent_direct by lead + TDD (owner) | `src/server/customers/history*.ts`, `src/app/api/admin/clients/history/route.ts`, `src/server/cms/service.ts` (client search clause), `src/app/admin/clients/_components/{ClientsScreen,ClientDetailPanel}.tsx`, tests | M1 (for order DTO shape only) |
| M3 Variant selling in table | Pre-order/Limit/ETA/Pre-ordered/Request-only inside Variants rows | `frontend-developer` (owner, lead executes) | `src/components/admin/product-editor/{VariantsTable,VariantsStep,SellingPanel,useVariantSelling}.tsx`, `ProductEditor.tsx` prop plumb | M1 |
| M4 Sidebar + Series | collapsible rail; series combobox | agent_direct (lead) | `src/components/admin/{AdminLayoutShell,AdminSidebar}.tsx`, `src/components/admin/product-editor/{tabs/GeneralTab,SeriesCombobox}.tsx`, `src/lib/series-match.ts` | – |
| M7 QA + review | full checks, Docker build, staging migrate, screenshots, code review | `superpowers:verification-before-completion` (owner), `evidence-collector` (verifier), `code-reviewer` (verifier) | `docs/plans/2026-12-06-qa-shots/`, plan file | M1–M6 |

Gaps: none.

Waves (≤2 parallel, disjoint scopes):
- Wave 1: M1 (lead) ‖ M6 (frontend-developer agent in its own worktree)
- Wave 2: M2 (lead) then M5 (lead) — serial (both touch `src/server/checkout|cms` neighbours; small)
- Wave 3: M3 (lead) then M4 (lead)
- Wave 4: M7

## 5. Tasks

### M1 — ETA core (wave 1)
**Files:** create `src/lib/preorder-eta.ts`, `drizzle/0038_preorder-eta.sql` (+ journal entry), `tests/unit/preorder-eta.test.mjs`; modify schema files, `src/server/catalog/selling.ts`, `src/server/catalog/service.ts:125-130,230`, `src/server/checkout/service.ts:306-309`, `src/server/account/service.ts:~313`, fulfillment detail items builder (where `serialRequired` is set) in `src/server/fulfillment/service.ts`, `src/contracts/commerce.ts`; tests `tests/integration/product-selling.test.mjs`, `tests/integration/preorder.test.mjs`.
**Interfaces (produces):**
- `parseEtaInput(text: string, today: string): { ok: true; iso: string } | { ok: false; error: "format" | "invalid" | "past" }` — accepts `DD.MM.YY` (20YY) / `DD.MM.YYYY`, separators `.`/`/`/`-`; today = `YYYY-MM-DD`; ETA ≤ today → `past`.
- `formatEta(iso: string): string` → `DD.MM.YY`.
- `weeksUntil(iso: string, today: string): { from: number; to: number } | null` — days = iso − today; ≤0 → null; from = max(1, ceil(days/7)); to = from+2.
- `almatyToday(now?: Date): string`.
- `VariantSellingDTO.preorderEta: string | null` (ISO); variants save input gains `preorderEta?: string | null` (ISO, validated server-side ≥ tomorrow Almaty).
- `VariantDTO.preorderEta?: string` (ISO, only when variant pre-order enabled).
- `OrderItemDTO.preorder?: { eta: string | null }` (present when supply = preorder); fulfillment detail item gains `preorderEta: string | null; supply: "stock"|"preorder"|"request"`.
- [x] Unit test `preorder-eta.test.mjs`: `parseEtaInput("10.08.27","2026-12-06")` → `{ok:true, iso:"2027-08-10"}`; `"10.08.2027"` same; `"31.02.27"` → invalid; `"05.12.26"` → past; `"06.12.26"` → past; `"abc"` → format; `weeksUntil("2027-01-31","2026-12-06")` → `{from:8,to:10}`; `weeksUntil("2026-12-07","2026-12-06")` → `{from:1,to:3}`; `weeksUntil("2026-12-06","2026-12-06")` → null; `formatEta("2027-08-10")` → `"10.08.27"`. Run `npm run test:unit -- --test-name-pattern=eta` → FAIL, implement, PASS.
- [x] Migration 0038 (checked 2026-12-06: no other local branch has migrations past 0037; `traffic-dashboard-v2` is older): `ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS preorder_eta date; ALTER TABLE order_items ADD COLUMN IF NOT EXISTS preorder_eta date;` + drizzle schema fields + journal `when` after 0037. Verify: integration suite boots temporary Postgres and migrates.
- [x] Selling service: read/write `preorder_eta`. Validation applies ONLY to what the command itself sets: a command with `preorderEnabled:true` is refused (400 "Set the ETA (DD.MM.YY) to turn pre-order on") when the resulting ETA for any targeted variant is null; a command carrying `preorderEta` is refused when that date ≤ today (Almaty). Limit / request-only / pre-order-off commands on rows that already have pre-order on with no or past ETA still save. Bulk "Pre-order on" may carry one shared `preorderEta` for all selected rows. Integration tests in `product-selling.test.mjs`: set ETA → read back; enable without ETA → 400; bulk enable where one variant lacks ETA and no shared ETA → 400, none changed; bulk enable with shared ETA → all set; limit change on a legacy enabled row without ETA → 200. Update existing fixtures in `product-selling.test.mjs` and `preorder.test.mjs` that enable pre-order without an ETA (send an ETA or seed the column directly).
- [x] Catalog: add `'preorderEta',CASE WHEN v.preorder_enabled THEN v.preorder_eta END` to variant JSON and map into `VariantDTO`.
- [x] Checkout: insert `preorder_eta` = variant's ETA when `supply='preorder'` (subselect in the INSERT). Account order DTO + fulfillment detail expose it. Integration test in `preorder.test.mjs`: pre-order checkout → `order_items.preorder_eta` equals variant ETA; account order item has `preorder.eta`.
- [x] Run `npm run typecheck && npm run test:unit && node --conditions=react-server --test tests/integration/product-selling.test.mjs tests/integration/preorder.test.mjs` → all pass. Commit `feat(preorder): ETA per variant, snapshot on order (migration 0038)`. — evidence: unit eta 5/5, test:unit 917/0, product-selling 5/0, preorder 7/0, checkout+demo+requests 49/0, tsc clean; commit 1ace090.

### M6 — Categories editor (wave 1, frontend-developer agent, own worktree)
**Files:** `src/components/admin/categories/CategoriesScreen.tsx` (split into `CategoryTree.tsx`, `CategoryEditorPane.tsx`, `MenuPreview.tsx`, `Breadcrumb.tsx`), existing dialogs reused or folded into the pane. No API/type changes in `src/components/admin/catalog/*` or server.
**Agent rules:** work only in your own worktree off this branch; NEVER run `npm ci`/`npm install` (`node_modules` is a tracked symlink to the shared folder); local dev server only via `npx next dev --webpack`; no DB or API changes; return `blocked` with questions instead of guessing.
**Contract:** same tabs (Menu / Accessories / Series). Left: foldable tree; each row has a type chip (Top item / Heading / Link / Category / Type / Series), hidden state, product count; selected row highlighted; "+ Add …" at each level. Right: breadcrumb (`Wearables ▸ Products ▸ Smartwatches`), type line ("Link in menu column 1 · 14 products"), fields with one-line help (names EN/RU/KZ, opens, hidden, column, move up/down, delete with existing blocked-delete dialog), Save / Cancel; unsaved changes are shown in the preview immediately and Cancel reverts. Menu tab: live preview of the selected top item's dropdown (headings as columns, links underneath, selected one outlined), built from the same layout data the storefront uses. Empty state when nothing selected: short "How the menu works" guide (3 lines). Works ≥1024 px two-pane, below that stacked (tree then editor).
- [x] Keep all existing behaviours (add/edit/move/hide/delete/restore original/placements/serial policy/warranty) — enumerate them from the current file before rewriting.
- [x] Verify: `npm run typecheck && npm run lint -- src/components/admin/categories`; `CMS_TEST_CHROME=… CMS_TEST_CHROME_NO_SANDBOX=1 npm run test:cms-ui` categories block passes (update selectors there only if the block targets removed markup — report it); screenshots of each tab at 1440 and 390 px via `/home/nick/tools/browser`.
- [x] Commit in its worktree; lead reviews diff, merges, reruns checks. — evidence: agent branch worktree-agent-ad369ffcc2e6f4dfa (8ef3eff, 28fe52f) merged as c2229fe; scope only src/components/admin/categories/** + categories block of tests/ui/cms-smoke.mjs; agent ran CMS_SMOKE_ONLY=categories (webpack) 4× PASS; lead: tsc + eslint clean after merge, screenshots reviewed (link editor 1440, 1366×768). Interaction changes: hide/show is a tick applied on Save; "Preview as customer" opens the saved storefront in a new tab.

### M2 — Storefront + email (wave 2)
**Files:** `src/components/ProductTop.tsx:417-468`, `src/components/AccountDashboard.tsx:~900`, `src/app/admin/orders/_components/board/OrderPanels.tsx:56`, `src/components/CheckoutPanel.tsx:195,250`, `src/server/checkout/service.ts:49`, `src/components/account/SignUpForm.tsx:120`, `messages/{en,ru,kk}.json`; tests `tests/unit/product-top*.test.mjs` (or existing ProductTop fixture test), `tests/unit/signup-form.test.mjs`, checkout unit/integration.
**Interfaces:** consumes `weeksUntil`, `almatyToday`, `VariantDTO.preorderEta`, `OrderItemDTO.preorder`. Produces `CartLineDTO.preorderEta?: string | null` (present when the line will be a pre-order; set in `src/server/cart/service.ts` where the line's offer availability is known) and `PlacedOrder.preorderEta?: string | null` (latest ETA among pre-order lines, taken from the cart in `CheckoutPanel` when placing; `src/lib/checkout-client.ts:157`).
**Messages (EN / RU / KK):**
- `Product.preorderEta`: "Pre-order · delivery in {from}–{to} weeks" / "Предзаказ · доставка через {from}–{to} нед." / "Алдын ала тапсырыс · жеткізу {from}–{to} аптада"
- `AccountPortal.order.preorderEta`: "Pre-order · estimated delivery {from}–{to} weeks" / "Предзаказ · ориентировочная доставка {from}–{to} нед." / "Алдын ала тапсырыс · болжамды жеткізу {from}–{to} апта"
- `AccountPortal.order.preorderSoon`: "Pre-order · arriving soon" / "Предзаказ · скоро поступит" / "Алдын ала тапсырыс · жақында келеді"
- `Checkout.fields.email`: "Email" / RU, KK equivalents without "(optional)"; sign-up label shows ` *`.
- [x] Remove Customize button (and its `customize` message keys if unused elsewhere).
- [x] Availability line: `available` → no line; `preorder` → `preorderEta` when `weeksUntil` non-null else existing `preorderNote`; `request`, `out_of_stock`, `preorder_full` → "Out of stock" (`availabilityOutOfStock`); legacy CMS path unchanged except no "In stock"/"Ships in" when buyable.
- [x] Cart line shows the `Product.preorderEta` text under a pre-order line; order-received screen (`OrderReceived`, `src/components/CheckoutPanel.tsx:366`) shows `Checkout.preorderReceived`: "Your order includes a pre-order. Estimated delivery: {from}–{to} weeks." / "В заказе есть предзаказ. Ориентировочная доставка: {from}–{to} нед." / "Тапсырыста алдын ала тапсырыс бар. Болжамды жеткізу: {from}–{to} апта." (soon/unknown → `preorderReceivedSoon`: "Your order includes a pre-order; we will call you when it arrives." + RU/KK).
- [x] Account order line and admin order detail line: show pre-order text under the item (admin English: "Pre-order · ETA 10.08.27 (8–10 weeks)").
- [x] Checkout: zod `contactEmail` required (form already prefills it from the signed-in profile, `CheckoutPanel.tsx:111`; `contactEmail` is only stored on the order and hashed into the idempotency key, no other fallback). Check every caller of the checkout command (request-offer link checkout, demo checkout) sends it; client blocks submit with field error `Checkout.errors.email` (add EN/RU/KK) and always sends it; integration `checkout.test.mjs` / `demo-checkout.test.mjs` fixtures updated to send an email; add test "checkout without email → 400".
- [x] Verify `npm run typecheck && npm run test:unit && node --conditions=react-server --test tests/integration/checkout.test.mjs tests/integration/demo-checkout.test.mjs tests/integration/preorder.test.mjs` and i18n test `npm run test:legacy -- tests/i18n-messages.test.mjs`. Commit. — evidence: test:unit 920/0 (new buy-box test in catalog-ui, email refusal in checkout-panel-demo), test:legacy 359/0 (i18n), 9 checkout-related integration suites 130/0 (incl. new "without an email is refused"), tsc clean; commit a7db720.

### M5 — Client history (wave 2)
**Files:** create `src/server/customers/history.ts`, `src/server/customers/history-runtime.ts`, `src/app/api/admin/clients/history/route.ts`, `src/app/admin/clients/_components/ClientDetailPanel.tsx`, `tests/integration/client-history.test.mjs`; modify `src/server/cms/service.ts:150` (client search also matches `EXISTS (order_unit_serials u JOIN orders o … WHERE o.user_id=c.user_id AND u.serial_key=grmn_serial_key($ref_raw))`), `ClientsScreen.tsx` (row click / "View" opens panel).
**Interfaces:** `GET /api/admin/clients/history?id=<customer_profiles.id>` (permission `customers:read`) → `{ client: { id, name, phone, email, birthDate: string|null, gender, createdAt }, orders: { id, number, createdAt, status, total: Money, itemCount }[], models: { orderId, orderNumber, orderedAt, productName, sku, variantName, quantity, serials: string[], supply }[] }`. Orders by `orders.user_id = profile.user_id`, newest first; serials from `order_unit_serials` excluding returned/cancelled the same way the account service does.
- [x] Integration test: customer with 2 orders (one packed with serials "AB12C", one pre-order) → history returns both orders, 2 model rows, serial listed; another customer's orders absent; no `customers:read` → 403; search `"ab 12c"` on clients list returns that customer. (Checked: `orders` has both `user_id` and `profile_id`; match `o.profile_id = $id OR o.user_id = profile.user_id`. Clients row id = `customer_profiles.id` (cms `customerSelect` = `SELECT c.* FROM customer_profiles c`). Admin order link = `/admin/orders?order=<orderId>` (FulfillmentScreen reads `order` param); `?search=` is not honoured.)
- [x] UI: right-side panel (or full-width drawer on mobile): header (name, phone, email, birthday `DD.MM.YYYY` or "—", joined), tabs "Orders" (table with link to `/admin/orders?order=<orderId>`) and "Purchased models" (product, SKU, serials mono, order number, date). Clients search placeholder: "Name, email, phone or serial number".
- [x] Verify integration test + typecheck + screenshot. Commit. — evidence: tests/integration/client-history.test.mjs 3/0, tsc + eslint clean, check:boundaries passed; commit below. Screenshots 10/11-client-* from browser QA (local QA server).

### M3 — Variant selling in the Variants table (wave 3)
**Files:** create `src/components/admin/product-editor/useVariantSelling.ts` (load/save logic moved from `SellingPanel.tsx`: GET, queued `save`, error); modify `VariantsTable.tsx` (new "Selling" cell per row, bulk bar actions: "Pre-order on…" opens a small prompt for one shared ETA, "Pre-order off", "Request only on/off"), `VariantsStep.tsx` + caller (pass `productKey`), `SellingPanel.tsx` (keep delivery only, remove variant table + bulk buttons; note "Pre-order and request-only are set per variant in the Variants tab").
**Interfaces:** `useVariantSelling(productKey?: string): { bySku: Map<string, VariantSellingDTO>; saving: boolean; error: string | null; setVariants(ids: string[], change: { preorderEnabled?: boolean; preorderLimit?: number | null; preorderEta?: string | null; requestOnly?: boolean }): Promise<void> }`.
- [x] Row "Selling" cell: `[ ] Pre-order` tick; when ticked or ETA set: `ETA [10.08.27]` (text, `parseEtaInput` on blur, inline error) and `Limit [No limit]`, plus "Pre-ordered 3 / 10"; `[ ] Request only`. Ticking Pre-order with empty ETA focuses the ETA field and saves only after a valid ETA is typed. Join editor rows to selling rows by **SKU, case-insensitive** (editor `ProductVariant.id` is not guaranteed to be the DB id; the product save itself matches variants by SKU in `src/server/cms/catalog-write.ts:249-253`), so `useVariantSelling` exposes `bySku: Map<string, VariantSellingDTO>` (lower-cased key) instead of `byId`. Rows with no SKU match (unsaved) → controls disabled, text "Save the product first". Missing ETA on an enabled row → red "ETA missing".
- [x] Grid: (done as a full-width "Selling" line inside each row, under Variant…Status, instead of a 9th narrow column — fits at 1024 px) add one column to `ROW_GRID` (min 190px); below 1024px the cell spans the card width.
- [x] Verify: `npm run typecheck`; `npm run test:cms-ui` variant blocks (`CMS_SMOKE_ONLY=variant-content|variant-sw…`) pass; manual dev screenshot. Commit. — evidence so far: tsc/eslint clean, test:unit pass, browser QA `scripts/qa/preorder-eta-clients-2026-12-06.mjs` variants step 8/8 on local QA server (temp DB); screenshot 05-variants-preorder-on. cms-ui smoke runs in M7.

### M4 — Sidebar collapse + Series field (wave 3)
**Files:** `AdminLayoutShell.tsx`, `AdminSidebar.tsx`; create `src/lib/series-match.ts`, `src/components/admin/product-editor/SeriesCombobox.tsx`, `tests/unit/series-match.test.mjs`; modify `tabs/GeneralTab.tsx:28-55`.
**Interfaces:** `normalizeSeries(text: string): string` (NFD, strip marks, lower, collapse spaces); `matchSeries(query: string, series: {key:string; name:string}[]): { matches: {key:string;name:string}[]; exact: {key:string;name:string} | null }`.
- [x] Unit test: `matchSeries("marq", [{key:"marq",name:"MARQ"},{key:"fenix",name:"fēnix"}])` → matches [MARQ], exact MARQ; `"Fenix"` → exact fēnix; `"for"` with Forerunner → matches it, exact null; `""` → all, exact null.
- [x] Combobox: input with listbox (ARIA combobox), arrow keys/Enter, "Create series “X”" when `exact` null and text non-empty → creates via existing categories API under parent `watch-series` (same call Categories ▸ Series uses), `invalidateTaxonomy()`, selects it; × clears. Uses `withSeries` (one series).
- [x] Sidebar: collapse button at rail bottom (≥1024px); collapsed = 64px icon rail with `title`/tooltip labels, content `lg:pl-16`; state in `localStorage["grmn-admin-sidebar"]`, read after mount (no hydration mismatch).
- [x] Verify unit test, typecheck, screenshots. Commit. — evidence: unit series-match 4/4, test:unit 924/0, browser QA 24/24 (series suggest/create/no duplicate, sidebar collapse survives reload); commit 28548e3.

### M7 — QA, review, staging (wave 4)
- [x] `npm run lint && npm run typecheck && npm test` (record counts). — lint 0 errors (no new warnings in changed files; 2 pre-existing in cms-smoke), tsc clean, test:legacy 359/0, test:unit 924/0, check:boundaries passed, test:integration 795 tests: 780 pass + 15 aftersales failures caused by fixtures without the now-required email → fixed (e66a5da), rerun of aftersales/order-board/selling/history/checkout/demo/preorder/cms-list 107/107.
- [x] `npm run test:cms-ui` full (env per memory, CMS_TEST_BUNDLER=webpack). — full run 1 stopped at compare (label band text-transform, passes alone on branch and on base = dev-compile flake); full run 2 passed every block up to and incl. compare, then a dev "Navigation timed out" entering dashboard; remaining blocks run one by one: dashboard, categories, delivery, homepage-archive, variant-delete, search-words, variant-photos, discounts-admin, orders (after fixture email fix bdb09fe), discounts, traffic — all PASS.
- [x] Docker build `grmn:bdb09fe` / `grmn-ops:bdb09fe` (git archive bdb09fe, NEXT_PUBLIC_SITE_URL=https://garmin.2well.cloud + Yandex key) — both built (822 MB / 2.09 GB). Migration rehearsal on a prod copy instead of staging compose: predeploy-preorder-6f2e625.dump (2026-12-05, newest logical dump) restored into a throwaway postgres:18.6 container; drizzle migrate 39 → 41 entries (0037 + 0038), `product_variants.preorder_eta` and `order_items.preorder_eta` both `date`; products 24 / orders 7 unchanged; new code read 23/23 published products (347 variants), selling settings and client histories with no error. Container removed. Not done: running the built image in a browser (staging admin cannot sign in: MFA).
- [x] `code-reviewer` agent on `git diff 228939f...HEAD`; fix real findings (one repair round), rerun checks. — 0 blocking; fixed: (1) email rule moved after checkout replay (old pending checkouts still recover), (2) server refuses pre-order on with past ETA / clearing ETA while enabled, (4) serial search only with orders:read and excludes cancelled/returned units, (7) sidebar private-mode fallback (commit 4a10e94). Accepted as known: receipt ETA from cart (low), SKU-typed matching before save (low), stale GET after save (low).
- [x] Fill Result + Handoff; memory note.

## 6. Verification
- `npm run lint && npm run typecheck`
- `npm run test:unit`, `npm run test:legacy`, `npm run test:integration` (temporary Postgres), `npm run check:boundaries`
- `npm run test:cms-ui` (with CMS_TEST_CHROME env)
- Docker production build; staging migrate + walkthrough screenshots.

## 7. Rollback
Migration 0038 only adds two nullable columns, so `switch-version.sh 6b01ae9` keeps working. Code: branch is separate from beta5; drop the branch to undo. Per wave, revert that wave's commits. Unrelated dirty files: none in this worktree (main checkout has `docs/plans/2026-11-23-homepage-archive-delete-uploader-xl.md` modified and `.claude/worktrees/` — not ours, untouched).

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-12-06: requirement approved by owner ("Approved").
- 2026-12-06: plan approved by owner ("Approved").

## Result
**Delivered** (branch `preorder-eta-clients-categories`, local, not pushed, not deployed; deploy candidate images `grmn:bdb09fe` / `grmn-ops:bdb09fe`):
1. Product page: Customize removed; no stock line while buyable; request + sold-out say "Out of stock"; pre-order shows "Pre-order · delivery in N–N+2 weeks" from the ETA (EN/RU/KK).
2. Pre-order ETA per variant (migration 0038, additive); typed DD.MM.YY; ETA copied onto pre-order order lines; weeks shown in cart, order-received screen, account order and admin order (detail + pack).
3. Admin side menu folds to an icon rail (remembered).
4. Pre-order / ETA / Limit / Pre-ordered / Request only inside each Variants row + bulk bar (shared ETA); General ▸ Selling keeps delivery (single-variant products keep their controls there).
5. Series: one type-ahead field with "Create series"; one series per model.
6. Admin ▸ Clients: "View history" — birthday, gender, all orders, purchased models with serials; search by serial (staff with orders:read).
7. Checkout email required (client + server, after replay); sign-up marks required fields with *.
8. Categories editor rebuilt: tree with type chips, breadcrumb, inline editor, live dropdown preview.

**Checks run:** see M7 (lint/tsc clean; unit 924, legacy 359, integration 795 (15 fixture failures fixed and rerun), boundaries; cms-ui all blocks; browser QA 24/24; code review fixes; Docker build; prod-copy migration rehearsal). Browser QA `scripts/qa/preorder-eta-clients-2026-12-06.mjs` 35/35 in one run on the local QA server (`scripts/qa/qa-server-2026-12-06.mjs`): PDP weeks/Out of stock/no Customize, Variants selling, single-variant product selling, Series type-ahead + create, sidebar, client history + serial search, admin order line, customer account order line (EN + RU), cart line, real demo checkout → order-received pre-order note, required email field, Categories series add/rename/delete + accessory add. Screenshots docs/plans/2026-12-06-qa-shots/ (01–22). Product page is force-dynamic, so the weeks are computed per request.
**Gaps / known:** built image not exercised in a browser; the full cms-ui suite never passed in one single run (dev-compile flakes) — every block passed on its own; categories top-item move/delete, heading/promo moves and the blocked-delete dialog were checked by code reading + the agent's smoke, not clicked in the lead's QA; receipt pre-order weeks come from the cart (server ETA shown in account); pre-order settings match editor rows by the SKU as typed (unsaved SKU edits show "save the product first"); hide/show in the categories editor applies on Save (no longer instant); "Preview as customer" opens the saved storefront.
**Follow-ups:** none required.

## Handoff
Done on branch `preorder-eta-clients-categories` (worktree /home/nick/worktrees/grmn-discounts-photos, off 228939f = live 6b01ae9), not pushed. Images grmn:bdb09fe / grmn-ops:bdb09fe built from bdb09fe.
Deploy (only on owner's "Deploy"): pg_dump pre-deploy → env backup → APP_IMAGE/OPS_IMAGE=…:bdb09fe (or HEAD rebuilt) → migrate with ops image (0038) → `up -d app worker proxy` → `restart proxy` → smoke /en product with pre-order, admin Variants, Clients history. Rollback `switch-version.sh 6b01ae9` (0038 additive).
After deploy: live pre-order variants have no ETA → admin shows "ETA missing"; owner should type ETAs. QA: `node --conditions=react-server scripts/qa/qa-server-2026-12-06.mjs <qa.json> 3219` then `PLAYWRIGHT=/home/nick/tools/browser/node_modules/playwright/index.mjs node scripts/qa/preorder-eta-clients-2026-12-06.mjs <qa.json> <outDir>`. Images were built from bdb09fe; later commits only touch docs/ and scripts/qa/.
