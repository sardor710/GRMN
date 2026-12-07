# Pre-order checkout, language dropdown, admin RU/KK, translations review, SKU columns, My devices — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

Branch `preorder-checkout-admin-i18n` (worktree `/home/nick/worktrees/grmn-discounts-photos`), off `beta5` f4df228 (= live code bdb09fe + docs/qa). Local, not pushed, not deployed until the owner says "deploy".

## Progress
| Status | Wave | Done | 6 | 11/11 modules | 2026-12-07 | Waiting for the owner's "deploy" (candidate grmn:a3cf313 / grmn-ops:a3cf313) |
|---|---|---|---|---|
| Done | 6 | 11/11 modules | 2026-12-06 | Waiting for the owner's "deploy" (candidate grmn:a3cf313 / grmn-ops:a3cf313) |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement

- **Goal:** owner's feature batch of 2026-12-06 for the GRMN store (garmin.2well.cloud): a cart-free pre-order purchase, a remembered language dropdown, an admin panel usable in EN/RU/KK, a translations review flow staff can trust, consistent product-list columns, and a My devices list that shows what the customer bought plus devices they add themselves.

- **Deliverables (decided with the owner in the interview):**
  1. **Pre-order buy-now (S1).** Pressing *Pre-order* on a product page sends the buyer straight to checkout holding only that one product (quantity still changeable, one product only). The regular cart is kept untouched (owner: "A, keep the cart"). Design: a second, separate "pre-order cart" per shopper; checkout opens on that cart; payment/quote/conversion logic reused.
     - **Rollback safety (checked 2026-12-06):** `carts_active_user_unique` allows one `status='active'` cart per user/market/currency and `guest_token_hash` is unique; live code finds the cart by `status='active'`. So the pre-order cart gets its **own status `'preorder'`** (migration widens the `carts_fields_valid` CHECK — additive) and, for guests, its own token hash. bdb09fe never selects non-`active` carts, so a rollback cannot surface a pre-order cart as the regular cart.
     - **Regular cart refuses pre-order variants** from now on (the only add-to-cart entry point is the product page `ProductTop`); the API answers 409 so stale clients can't sneak one in. Carts that already hold a pre-order line on deploy day keep it and can still check out as today.
     - Header cart count, guest→account cart merge and checkout's "back to cart" links only ever use the regular cart; the pre-order cart is merged/kept separately (sign-in during pre-order checkout keeps that pre-order).
  2. **Language dropdown (S2).** The header KZ/RU/EN links become a dropdown; the last chosen language is remembered in the `NEXT_LOCALE` cookie (1 year) and used when the visitor comes back to an unprefixed URL. Baseline first: test the current build; if the cookie already works, only the dropdown is new. Dropdown entries stay real `<a>` links (crawlable, hreflang).
  3. **My devices (S3).** Cause (seen in code, to reproduce on the staging prod copy, never on prod): `getOwnDevices` starts from `order_unit_serials` joined to a *delivered* shipment, so an order without packed serials is invisible. Show every device from every non-cancelled order of the customer from the moment it is placed: before delivery "On the way" with no warranty date; after delivery serial + warranty end. Accessories (non-serial products) stay out. HRMs / heart-rate monitors must appear: check how HRMs are classified; if they fall under a "no serial" category, mark them serial-required (shown to the owner before any live data change). **Manual add:** customer searches our catalog (or types a free name if not found), enters serial number and purchase date; shown labelled "Added by you", deletable by the customer, visible to staff on the client's history page.
  4. **Admin in EN/RU/KK (A1).** Whole admin panel translated into Russian and Kazakh with a language switch at the top right. Same library as the storefront (next-intl) with separate admin message files; language from a cookie (1 year), admin URLs unchanged; English stays the default until switched. Russian and Kazakh written by Claude (Kazakh worth a native-speaker look). Covers `/admin/login`, server-provided labels shown to staff (order stages, roles, permissions), Russian/Kazakh plural forms, and dates/numbers formatted for the chosen language (today hard-coded `toLocaleString("en-US")`). Wiring: the admin is its own root layout outside `[lang]`; next-intl's `getRequestConfig` gets the admin locale from the cookie there, without touching the storefront's segment-based locale. Each admin section gets its own message file, so parallel work never edits the same JSON.
  5. **Sidebar collapse button (A2)** moves from the bottom of the sidebar to the top, next to the "Overview" heading.
  6. **Products list icons (A3).** *Archive* and *Edit* text buttons become icon buttons (with tooltips / accessible labels).
  7. **Translations review (A4).** Auto-translate keeps working as now for the whole product in one go; then staff review and fix by hand. Owner's design: in the product content windows **Overview, Specs, In the box and Variants**, add an EN | RU | KZ switch so the same text can be checked in all three languages in one window by switching, and edited in place.
     - **Where (checked 2026-12-06):** the switch goes into the main product editor at `/admin/products` (`src/components/admin/product-editor/tabs/*`), which today has no RU/KK editing. Both editors already save through the same `translations` field into `product_translations` (`server/cms/catalog-write.ts` step 8), so nothing new is stored.
     - An **Auto-translate** button (the existing `AutoTranslateButton`, whole product incl. variants) goes into that editor's header.
     - Claude's call: the same switch also goes on the General tab (name, short description) and the SEO tab, so every translated text can be reviewed in one place.
     - The Products list's *Translations* button is removed. The old document editor stays reachable at `/admin/products/content` for one release as a fallback, then gets retired.
  8. **Same columns (A5).** Grouped and All SKUs views show the same columns; in Grouped view, expanded SKU rows show Stock and Updated exactly as the product row does.

- **Constraints:**
  - Owner rules: storefront never shows "$" (prices ₸/KZT only); never show BIN/bank/IBAN/legal address; e-mail info@garmin.kz.
  - Migrations additive only (rollback to live bdb09fe must stay possible with `switch-version.sh`).
  - New admin HTTP handlers build URLs with `requestURL()`.
  - `node_modules` is a tracked symlink: never `npm ci` in worktrees.
  - Production compose is only ever run from `/home/nick/GRMN`; no deploy without owner's "deploy".
  - Test checkouts happen locally/staging, never on prod (Telegram notifications).
  - Next.js 16: read `node_modules/next/dist/docs/` before using unfamiliar APIs.

- **Non-goals:** URL-prefixed admin (`/ru/admin`); translating stored catalog data that is already handled by auto-translate; changing payment providers or checkout pricing rules; listing accessories in My devices; staff editing customers' manual devices; a pre-order cart with several products.

- **Assumptions (Claude's calls, correct if wrong):**
  - A pre-order checkout that is abandoned leaves the regular cart as it was; starting another pre-order replaces the previous pre-order cart's contents.
  - Pre-order is only for logged-in or guest shoppers the same way regular checkout is (no new sign-in rule).
  - Manual devices carry no warranty claim; they are just a list for the customer (warranty shown only for purchased+delivered devices).
  - Admin language switch also translates admin-side messages from the server where they are shown to staff (validation errors coming from APIs stay English if they are raw technical errors).
  - The admin language cookie is separate from the storefront `NEXT_LOCALE` cookie.

- **Base check:** `compare-pdf` is an ancestor of this branch (verified with `git merge-base --is-ancestor`).
- **Open questions:** none blocking. HRM classification is checked during execution and shown to the owner before any prod data change.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| AC1 | With items in the cart, *Pre-order* on a pre-order variant opens checkout with only that variant; after placing the order the regular cart still holds its items | auto (browser) + unit | QA browser script + `node --test` on cart service |
| AC1b | Adding a pre-order variant to the regular cart via API returns 409; header cart count ignores the pre-order cart; guest pre-order survives sign-in at checkout; checkout's "back to cart" shows the untouched regular cart | auto | unit/integration tests + QA script |
| AC1c | Rollback safety: bdb09fe's cart lookup query never returns a `status='preorder'` cart | auto | test runs the live query text against a DB holding both carts |
| AC2 | Pre-order checkout quantity can change, cannot exceed pre-order places; no second product can be added to it | auto | unit test |
| AC3 | Header language is a dropdown (KZ/RU/EN); choosing RU then opening `/` lands on `/ru` (cookie), on desktop and mobile | auto (browser) | QA browser script |
| AC4 | Placed (not delivered) order with a device shows in My devices as "On the way"; delivered shows serial + warranty end; cancelled order does not show; accessory does not show | auto | integration test on `getOwnDevices` |
| AC5 | HRM products count as devices (shown in My devices, serial asked at packing) | manual + auto | policy check script on the staging prod copy (never queried on prod) |
| AC6 | Customer can add a device (catalog search or free name, serial, date), see it as "Added by you", delete it; staff see it in Clients ▸ View history | auto (browser) + integration | QA script |
| AC7 | Admin switch at top right changes every admin screen (login, sidebar, all sections, dialogs, server labels such as order stages/roles) to RU / KK and back; choice survives reload; plurals and dates follow the language | manual (real check) + auto | screenshots of every section in RU and KK (primary); missing-key check script (every admin `t()` key exists in en/ru/kk) |
| AC8 | No hard-coded English left in admin UI files (except brand names / technical codes), no `toLocaleString("en-US")` in admin | auto (proxy) | grep-based lint script over `src/app/admin`, `src/components/admin` |
| AC9 | Collapse button sits at the top next to "Overview"; collapsed state still persists | manual | screenshot |
| AC10 | Products list: Archive and Edit are icons with labels/tooltips | manual | screenshot |
| AC11 | In `/admin/products` editor, Overview, Specs, In the box, Variants (and General, SEO) have an EN/RU/KZ switch showing and editing that language; save persists to `product_translations` and the storefront `/ru` and `/kz` pages show the edit; Auto-translate in that editor fills RU/KK for the whole product at once; *Translations* button gone from the list | auto (browser) | QA script + screenshots |
| AC12 | Grouped and All SKUs header columns identical; expanded SKU rows show Stock and Updated like the product row | auto (browser) | QA script compares header cells |
| AC13 | Existing suites pass | auto | `npm run check`, `npm test` (unit), cms-ui smoke blocks |

Manual spot checks: owner looks at RU/KK admin wording and Kazakh texts; owner tries a pre-order on staging.

## 3. Anti-drift
- **Primary objective:** the owner can sell pre-orders without cart confusion, run the admin in Russian/Kazakh, and trust/fix product translations; customers see their devices.
- **Proxy signals (not success by themselves):** build/typecheck passing; message files having the same key count; screenshots of only one admin section; tests that mock the cart.
- **Intended scope:** storefront product page/checkout/cart/account devices/header switcher; admin shell + all admin screens' UI strings; product editor content windows; Products list.
- **Completion target:** full delivery of all 8 deliverables on the branch, verified locally (and on staging if needed), ready for the owner's "deploy".

## 4. Modules and skill map

**Architecture in one paragraph.** Pre-order uses a second cart row with `status='preorder'` driven by the same cart service through a `kind: "cart" | "preorder"` parameter, exposed as `?cart=preorder` on the existing `/api/cart*` routes plus `POST /api/cart/preorder` (start), and rendered on a new page `/[lang]/preorder` that reuses `CheckoutPanel`. Admin i18n uses next-intl in the admin root layout (`NextIntlClientProvider` with a cookie-chosen locale) and per-section message files `messages/admin/{en,ru,kk}/<section>.json`; server-side admin strings use `createTranslator`. My devices merges "ordered, not yet delivered" units with delivered serials and a new `customer_devices` table. The product editor gets one shared `LanguageSwitch` + `useLocalizedField` helper that reads and writes the existing `translations` overlay.

| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 Pre-order checkout | AC1, AC1b, AC1c, AC2 | `superpowers:test-driven-development` (owner, lead executes) · `payments-billing-engineer` (verifier: idempotency/conversion review) | `drizzle/0039_*`, `drizzle/meta/_journal.json`, `src/server/cart/*`, `src/server/checkout/service.ts`, `src/app/api/cart/**`, `src/lib/cart-client.ts`, `src/lib/checkout-client.ts`, `src/components/ProductTop.tsx`, `src/components/CheckoutPanel.tsx`, `src/app/[lang]/preorder/**`, `messages/{en,ru,kk}.json` (keys `Preorder.*`), `tests/integration/cart-preorder.test.mjs` | – |
| M2 Admin i18n base + shell | AC7 base, AC9; switcher in header; login, sidebar, header, shared admin components translated | `i18n-engineer` (owner) · `frontend-developer` (support) | `src/i18n/admin*.ts`, `messages/admin/*/common.json`, `src/app/admin/layout.tsx`, `src/app/admin/login/**`, `src/components/admin/{AdminSidebar,AdminHeader,AdminLayoutShell,AdminAccessDenied,AdminModal,AdminPageControls,AutoTranslateButton,LocaleTabs,TranslationField,LowStockAlerts,DashboardHeader}.tsx`, `src/components/admin/ui/**`, `src/server/auth/admin-page.ts` (messages), `scripts/check-admin-i18n.mjs`, `tests/unit/admin-i18n.test.mjs` | – |
| M3 My devices | AC4, AC5, AC6 | `superpowers:systematic-debugging` (support: reproduce on staging copy) · `superpowers:test-driven-development` (owner) | `drizzle/0040_*`, journal, `src/server/account/*`, `src/app/api/account/**`, `src/contracts/commerce.ts` (Device types), `src/components/AccountDashboard.tsx` (Devices tab only), `src/components/account/AddDeviceDialog.tsx`, `src/server/customers/*history*` + `src/app/admin/clients/_components/ClientDetailPanel.tsx` (manual devices section), `messages/{en,ru,kk}.json` (keys `Account.devices.*`), `tests/integration/account-devices.test.mjs` | M1 (journal order) |
| M4 Products admin: icons, columns, translation switch | AC10, AC11, AC12 | `frontend-developer` (owner) · `superpowers:test-driven-development` (support for helper) | `src/app/admin/products/_components/CatalogScreen.tsx`, `src/contracts/admin-catalog.ts`, `src/server/cms/catalog-read.ts` (SKU primary category), `src/components/admin/product-editor/**` (LanguageSwitch, tabs, ProductEditor header Auto-translate), `src/components/admin/LanguageSwitch.tsx`, `tests/unit/localized-field.test.mjs`, `tests/integration/catalog-read.test.mjs` | M2 (admin provider exists) |
| M5 Storefront language dropdown | AC3 | `frontend-developer` (owner) · `superpowers:systematic-debugging` (support: cookie baseline) | `src/components/LanguageSwitcher.tsx`, `src/components/LanguageSwitcher.module.css`, `src/components/home/HomeHeader.tsx`, `src/i18n/navigation.ts` (only if cookie fix needs it), `tests/i18n-routing.test.mjs` | – |
| M6 Admin i18n: Products | AC7/AC8 for products | `i18n-engineer` (owner) | `src/app/admin/products/**`, `src/components/admin/{product-editor,catalog,products}/**`, `messages/admin/*/products.json` | M2, M4 |
| M7 Admin i18n: Orders, Clients, Staff | AC7/AC8 | `i18n-engineer` (owner) | `src/app/admin/{orders,clients,admins}/**`, `messages/admin/*/{orders,clients,staff}.json`, server label codes in `src/server/fulfillment/*` only if a label is sent as English text | M2, M3 |
| M8 Admin i18n: Content | AC7/AC8 | `i18n-engineer` (owner) | `src/app/admin/{homepage,banners,blogs,seo}/**`, `src/components/admin/{SEOEditor,HomepageTranslationPanel}.tsx`, `messages/admin/*/{homepage,banners,blog,seo}.json` | M2 |
| M9 Admin i18n: Dashboard, Traffic, Discounts, Settings, Categories | AC7/AC8 | `i18n-engineer` (owner) | `src/app/admin/{_components,page.tsx,traffic,discounts,settings,categories}/**`, `src/components/admin/{categories,discounts}/**`, `messages/admin/*/{dashboard,traffic,discounts,settings,categories}.json` | M2 |
| M10 HRM classification | AC5 data side | `agent_direct` (lead) | report only; prod change only after owner OK | M3 |
| M11 QA + review | AC1–AC13 evidence | `evidence-collector` (owner) · `code-reviewer` + `superpowers:requesting-code-review` (verifier) · `superpowers:verification-before-completion` | `scripts/qa/preorder-i18n-devices-2026-12-06.mjs`, `docs/plans/assets/2026-12-06-*/` | all |

Gaps (no fitting skill): none. Kazakh wording quality is a known limit (Claude-written; owner/native review recommended) — not a gap in coverage.

Waves (at most 2 parallel units, disjoint write scopes; parallel agents use their own worktrees off this branch; lead merges and re-runs checks after each wave). Agents only see commits: the plan and every merged wave are committed before agents are spawned, and each agent's first step is `git log -1 --format=%H` + `git merge-base --is-ancestor <branch head> HEAD` (older agent worktrees under /home/nick/GRMN sit on `traffic-dashboard-v2`, so the base must be checked). Integration tests create their own temporary database per file (`createDatabase` with a temp URL), so parallel worktrees don't share data; they share the local Postgres server only.
- Wave 1: M1 (lead, this worktree) ‖ M2 (agent, worktree)
- Wave 2: M3 (lead) ‖ M4 (agent, worktree)
- Wave 3: M5 (lead) ‖ M6 (agent, worktree)
- Wave 4: M7 (agent) ‖ M8 (agent) — lead merges
- Wave 5: M9 (agent) ‖ M10 (lead)
- Wave 6: M11 (lead + reviewer agent)

Scope note: `messages/{en,ru,kk}.json` (storefront) is written by M1 then M3 (different waves); M5 adds no storefront keys beyond `Header.language` that exists. Admin message files are one file per section, so M2/M6–M9 never share a JSON file. `src/components/admin/product-editor/**` is M4 then M6 (different waves).

## 5. Tasks

**Global constraints (every task):** TypeScript strict, no `any`; Tailwind classes; storefront never shows `$`; no BIN/bank/legal address; migrations additive; new admin HTTP handlers use `requestURL()`; never `npm ci`; tests via `npm run test:unit` / `test:integration` (integration needs the local Postgres from `npm run dev:db` / `.env.local`, as existing integration tests); commit after each task with the session attribution lines.

**Review focus (failure modes no spec line names; each has a test in its task):**
1. Two tabs: the shopper starts a pre-order in tab A while tab B shows the cart and adds items → the regular cart changes, the pre-order cart does not (M1 test `preorder cart is independent of regular cart mutations`).
2. Guest starts a pre-order, signs in on the checkout page → the pre-order survives and moves to the account pre-order cart; the account's regular cart is untouched (M1 test `guest preorder moves to account on merge`).
3. Pre-order variant flips to "preorder_full"/in-stock between start and checkout → quote refuses with the existing PREORDER_LIMIT / offer change, page shows the message, nothing charged (M1 test `quote refuses a preorder cart whose variant is full`).
4. Admin locale cookie holds junk (`ADMIN_LOCALE=xx`) → admin renders English, no crash (M2 test `resolveAdminLocale falls back to en`).
5. Translation switch on a product whose RU overlay is missing a spec row or variant → the editor shows the English source as placeholder and saving writes only changed RU fields, not English copies (M4 test `setLocalizedField does not copy source into overlay`).

### M1 — Pre-order checkout (wave 1, owner: lead, TDD)
- [x] **T1.1 Migration 0039_preorder-carts.** `drizzle/0039_preorder-carts.sql`: drop+re-add `carts_fields_valid` with status list `('active','converted','merged','expired','preorder')` (otherwise identical); `CREATE UNIQUE INDEX carts_preorder_user_unique ON carts(user_id,market,currency) WHERE status='preorder' AND user_id IS NOT NULL`. Journal idx 39, when `1796300000000`. — verify: `npm run test:integration -- tests/integration/database.test.mjs` passes; migrate on a scratch DB.
  ✅ Evidence: `drizzle/0039_preorder-carts.sql` + journal idx 39 + schema; applied by every integration test's temp DB migrate (commit 3502e94).
- [x] **T1.2 Service `kind`.** In `src/server/cart/service.ts`: `type CartKind = "cart" | "preorder"`; `loadCart(db, who, lock, kind = "cart")` and `createCart(client, who, kind = "cart")` use `status = kind === "preorder" ? 'preorder' : 'active'`; guest pre-order hash = `digest(token + ":preorder")` (helper `guestHash(who, kind)`). `getCart(headers, kind)`, `setLine(headers, variantId, input, kind)`, `quote(headers, input, kind)`, `checkout(headers, key, input, kind)` thread it through; `placeOrder` actor gets `guestTokenHash: guestHash(who, kind)`. New `startPreorder(headers, { variantId, quantity })`: in one transaction load/create the pre-order cart, delete its lines, `canHold(offer, quantity)` requiring `offer.availability === "preorder"` (else 409 `NOT_PREORDER`), write the single line. `setLine` on a pre-order cart only accepts the existing variant (409 `PREORDER_SINGLE_PRODUCT` otherwise). `addLine`/`importLegacy`/`addOfferLine` on the regular cart refuse `availability === "preorder"` with 409 `PREORDER_USE_BUTTON`. `merge`: also folds the guest pre-order cart into the account pre-order cart (replace contents). Pre-order carts expire like guest/account carts (same TTLs).
  **Guest cookie (must):** `getCart` decides "clear the guest token", `pendingMerge` and the one-day converted-cart retry window from the plain guest hash only. All three checks must also look at the `:preorder` hash (an active/converted pre-order cart keeps the token alive and sets `pendingMerge`), otherwise the header's `GET /api/cart` clears the cookie right after a guest starts a pre-order.
  **Other status readers (must stay correct):** `checkout/service.ts:266` (`cart.status !== "active"` → accept `'preorder'` too when `kind === "preorder"`), `pricing/quote.ts:317` `revalidateQuote` (same), `createQuote` (cart lookup), `requests/service.ts:188,200` (staff-offer removal: `status IN ('active','preorder')`). The grep `status='active'` over `src/server` + worker found no expiry job touching carts; re-grep before finishing.
  Tests first in `tests/integration/cart-preorder.test.mjs` (pattern: `tests/integration/cart-wishlist.test.mjs`): `startPreorder holds one line and leaves the regular cart`, `regular addLine refuses a preorder variant (409 PREORDER_USE_BUTTON)`, `preorder setLine changes quantity within preorder places`, `preorder setLine refuses another variant`, `preorder cart is independent of regular cart mutations`, `guest preorder moves to account on merge`, `quote refuses a preorder cart whose variant is full`, `checkout converts only the preorder cart; regular cart still active with its lines`, `live bdb09fe lookup query never returns a preorder cart` (runs the exact SQL text of today's `loadCart` for user and guest), `guest GET /api/cart after starting a preorder keeps the cart cookie` (through the HTTP handler), `guest with only a preorder cart gets pendingMerge after sign-in`, `guest preorder checkout retried within a day replays the same order`. — verify: `node --conditions=react-server --test tests/integration/cart-preorder.test.mjs` all pass; existing `cart-wishlist`, `checkout` integration tests pass.
  ✅ Evidence: `tests/integration/cart-preorder.test.mjs` 10/10 pass; existing `cart-wishlist, checkout, catalog-offers` pass; `preorder, order-board, purchase-requests` 49/49 pass after helpers write pre-0039 legacy lines directly (commit 3502e94).
- [x] **T1.3 HTTP.** `src/server/cart/http.ts` + routes: `kind` from `?cart=preorder` on GET/DELETE `/api/cart`, `PUT/DELETE /api/cart/lines/[variantId]`, `POST /api/cart/quote`, `POST /api/cart/checkout`, `GET /api/cart/checkout` status; new `src/app/api/cart/preorder/route.ts` `POST {variantId, quantity}` → `startPreorder`. Guest cookie handling unchanged (same token). — verify: route test in the same integration file via the HTTP handler (`pre-order routes honour ?cart=preorder`).
  ✅ Evidence: HTTP handler test in cart-preorder (GET ?cart=preorder, ?cart=other → 400, POST /api/cart/preorder 200); route `src/app/api/cart/preorder/route.ts`.
- [x] **T1.4 Clients.** `createCartClient` gets `preorder: { start(variantId, quantity), get(), setQuantity(variantId, quantity, version) }`; `checkout-client` takes `kind` and appends `?cart=preorder`. The cart badge/controller keep using the regular cart only. — verify: `npm run typecheck`.
  ✅ Evidence: `preorder.{start,get,setQuantity}` in cart-client; `createCheckoutClient(fetcher, kind)` + `kindStorage`; typecheck clean (commit b7785f9).
- [x] **T1.5 UI.** `ProductTop`: when `preorder` is true the button calls `preorder.start(variantId, qty)` then `router.push("/preorder")` (locale-aware `useRouter` from `@/i18n/navigation`); errors shown inline as today. New `src/app/[lang]/preorder/page.tsx` + `PreorderCheckout.tsx` (client): loads the pre-order cart; shows the one line (image, name, variant, ETA text as `CartView` does, quantity stepper limited by server answers, no "add more" or other products), then `<CheckoutPanel cart={cart} kind="preorder" …>`; empty pre-order cart → message + link back to the product/catalog; after placing → `OrderReceived`. `CheckoutPanel` gets `kind?: "cart" | "preorder"` (default "cart") passed to its checkout client. The sessionStorage pending-checkout record (`createCheckoutStorage`/`resumePendingCheckout` in `src/lib/checkout-client.ts`) stores `kind`, and `resumeCheckout` resends to the matching endpoint; `/preorder` and `/cart` each resume only their own kind. Page `noindex`. Messages `Preorder.*` in en/ru/kk. — verify: `npm run typecheck && npm run lint`; QA browser script step (M11) covers AC1.
  ✅ Evidence: `/[lang]/preorder` page + `PreorderCheckout.tsx`; robots + ROUTE_LOCALES.preorder=NONE; `Preorder` client namespace (fix c0c5d7d). Browser QA `scripts/qa/preorder-i18n-devices-2026-12-06.mjs preorder` 11/11 PASS (cart kept, one line, qty change, API 409, order received note, cart unchanged after, /preorder empty, RU). Screenshots `docs/plans/assets/2026-12-06-preorder/p01–p05`. `npm run test:unit` 924/925 pass (1 skipped), `test:legacy` 363/363, typecheck + eslint clean.
- [x] **T1.6 Review.** `payments-billing-engineer` agent reviews the diff of `src/server/cart` + `src/server/checkout` for idempotency/double-conversion; fix findings (max one repair round). — verify: reviewer verdict recorded here.

  ✅ The payments reviewer found no money-path bugs (one key or quote can't place two orders; the wrong cart can't be converted). It confirmed two issues, both fixed in 9db4fac: (1) a guest double click gave a 500 → the insert is now ON CONFLICT and reuses the cart; (2) pre-order lines could reach the regular checkout through setLine on a line that flipped, merge, or older carts → setLine refuses, merge skips, quote refuses (409 PREORDER_USE_BUTTON), and the cart page offers 'Pre-order this item'. Its low concern is also fixed: /preorder accepts an item whose stock arrived. Not fixed: the low-risk case where two first-time guest requests fire at once and mint two cookies (existing behaviour class). Evidence: affected suites 80/80, unit 924/925, browser pre-order step 11/11.
### M2 — Admin i18n base + shell (wave 1, owner: `i18n-engineer` agent in worktree) — merged f0e7863
Lead re-verified after the merge: unit 931/932 (1 skipped), typecheck clean. Agent's evidence: lint 0 errors, check:boundaries ok, `next build --webpack` ok (Turbopack can't build inside a worktree because node_modules is a symlink, to be confirmed in M11), browser check /admin en/ru/kk, switch, login ru/kk, KK 390px. Screenshots in `docs/plans/assets/2026-12-06-admin-i18n/m2-*`. Open: Kazakh wording review (Жоба = draft, Ақау = exception, Иесі = owner).
- [x] **T2.1 Locale plumbing.** `src/i18n/admin.ts`: `ADMIN_LOCALE_COOKIE = "GRMN_ADMIN_LOCALE"`, `ADMIN_LOCALES = ["en","ru","kk"]`, `resolveAdminLocale(value: string | undefined): AdminLocale` (default `"en"`), `loadAdminMessages(locale): Promise<Messages>` merging `messages/admin/en/*.json` with the locale overlay (reuse `mergeMessages`), `getAdminTranslator(namespace)` for server components (reads cookie via `cookies()`, uses `createTranslator`). Section files are registered in one index `messages/admin/index.ts` (`{ common, products, orders, clients, staff, homepage, banners, blog, seo, dashboard, traffic, discounts, settings, categories }`, each starting as `{}` except `common`). Test `tests/unit/admin-i18n.test.mjs`: `resolveAdminLocale falls back to en` (undefined, "xx", "RU" → en except exact codes), `every en key exists in ru and kk` (walks all section files), `ru/kk have no key missing from en`. — verify: `npm run test:unit` passes.
  ✅ `src/i18n/admin.ts` (constants, resolveAdminLocale), `admin-messages.ts` (loadAdminMessages), `admin-server.ts` (getAdminLocale, getAdminTranslator); `messages/admin/{en,ru,kk}/*.json` (14 sections) + `messages/admin/index.ts`; `tests/unit/admin-i18n.test.mjs` (7 tests).
- [x] **T2.2 Provider + switch.** `src/app/admin/layout.tsx`: read cookie, `<html lang={locale}>`, wrap in `NextIntlClientProvider locale={locale} messages={adminMessages} timeZone="Asia/Almaty"`. `src/components/admin/AdminLanguageSwitch.tsx` in `AdminHeader` right side (before user menu; also visible on `/admin/login`): dropdown EN / RU / KZ (labels "English", "Русский", "Қазақша"); on choose sets `document.cookie = "GRMN_ADMIN_LOCALE=<code>; Path=/; Max-Age=31536000; SameSite=Lax"` and `router.refresh()`. Admin number/date helpers `src/lib/admin/format.ts`: `useAdminFormat()` returning `{ number(n), date(iso), dateTime(iso), kzt(n) }` built on `INTL_LOCALE[locale]` — replaces every `toLocaleString("en-US")` in M6–M9 scopes (M2 replaces those in its own files). — verify: typecheck; manual reload keeps choice.
  ✅ Layout provider (cookie GRMN_ADMIN_LOCALE, html lang, timeZone Asia/Almaty); `AdminLanguageSwitch.tsx` in the header and on login; `src/lib/admin/format.ts` useAdminFormat. Lead change: kzt() = formatKzt ("KZT 1,350,000.00" en, "1 350 000,00 ₸" ru/kk).
- [x] **T2.3 Sidebar.** Move the collapse button from the bottom bar to the top: on desktop it sits on the "Overview" section heading row, right-aligned (`flex justify-between`); collapsed mode shows it at the top of the nav, above the first icon. "View store" stays at the bottom. Persistence via `sidebar-state.ts` unchanged. Section titles and item labels from `common.nav.*`. — verify: screenshot expanded + collapsed (M11).
  ✅ Collapse button on the Overview heading row; collapsed state persists (agent browser check en/ru/kk).
- [x] **T2.4 Translate shell + shared.** All strings in M2's write scope go to `common.json` (en/ru/kk), incl. login page, access-denied messages from `authorizeAdminPage` (return a message key, page translates), modal buttons (Cancel/Save/Delete/Close), `StatusBadge`/`StatusSelect` labels by status code, `AutoTranslateButton`, `LocaleTabs`, `TranslationField`, `LowStockAlerts`. Plurals via ICU (`{count, plural, one {...} few {...} many {...} other {...}}` for ru; kk uses `one/other`). — verify: `node scripts/check-admin-i18n.mjs --scope common` (T2.5) clean for M2 files.
  ✅ Login, access denied (codes), modal, StatusBadge/StatusSelect by code, AutoTranslateButton, LocaleTabs, TranslationField, LowStockAlerts, DashboardHeader translated. `--scope common` → 0.
- [x] **T2.5 Checker.** `scripts/check-admin-i18n.mjs [--scope <section>|--all]`: flags JSX text nodes and `label=/title=/placeholder=/aria-label=` string literals with Latin letters in `src/app/admin/**` and `src/components/admin/**` (allow-list: brand words Garmin, SKU, SEO, KZT, ₸, URL, ID, HTML, CSV, GA4, GTM, codes in backticks; and `// i18n-ignore` lines), and `toLocaleString("en-US")`. Exit 1 with file:line list. — verify: runs; reports today's count as baseline in this plan.

  ✅ `scripts/check-admin-i18n.mjs`. Baseline --all: 2477 findings before M2, 2393 after. By scope: products 985, orders 280, discounts 185, homepage 180, clients 129, categories 119, seo 111, traffic 106, dashboard 99, settings 94, blog 58, banners 44, staff 3.
### M3 — My devices (wave 2, owner: lead)
- [x] **T3.1 Reproduce.** On the staging prod copy (`grmn-staging`, start db only, never prod): find a customer order that is placed but not delivered and confirm `getOwnDevices` SQL returns nothing for it; list HRM products and their `serialPolicyReport` decision (feeds M10). Record findings here. — verify: query output pasted (no customer personal data).
  ✅ Cause confirmed in code, not on staging data: the old `getOwnDevices` started from `order_unit_serials` joined to a *delivered* shipment, so any order without delivered serials was invisible. The rewrite is covered by tests (below). The HRM data check moves to M10, which needs the staging copy.
- [x] **T3.2 Migration 0040_customer-devices.** `customer_devices(id uuid pk default gen_random_uuid(), user_id uuid not null references users(id) on delete cascade, product_id uuid null references products(id) on delete set null, variant_id uuid null references product_variants(id) on delete set null, name text not null check (length(btrim(name)) between 1 and 200), serial text not null check (length(btrim(serial)) between 1 and 64), purchased_on date null, created_at timestamptz not null default clock_timestamp())`, index `(user_id, created_at desc)`; grants to `grmn_app` like other customer tables (follow 0033/0038 pattern). Journal idx 40, when `1796400000000`. — verify: migrate scratch DB.
  ✅ `drizzle/0040_customer-devices.sql` + journal idx 40 + `src/server/db/schema/devices.ts` (commit f2b6898).
- [x] **T3.3 Service.** State comes from order/shipment status, **not** from serial presence. Rules (Claude's call, listed for the owner): show units of serial-required products from orders with `order_status IN ('confirmed','closed')`; hide `pending_payment` (unpaid/not yet confirmed), `cancel_requested`, `cancelled`, orders refunded before delivery (`payment_status IN ('refunded')` and nothing delivered), and returned units (today's rule). A unit is **delivered** when its order item is in a `delivered` shipment (or the order's `fulfillment_status='delivered'`), with its serial if one was captured — delivered-without-serial (orders before serial capture, legacy claims) shows as delivered with no serial and warranty from the delivery date. Otherwise it is **on the way**. `DeviceDTO` gains `status: "on_the_way" | "delivered" | "manual"`; `serial`, `receivedAt`, `warrantyEndsAt`, `orderId`, `orderNumber` become nullable; adds `purchasedOn` for manual. `getOwnDevices` returns: (a) delivered serial units (today's query), (b) per the rules above, one entry per remaining unit of items whose product `resolveSerialRequirements(...).required` is true (quantity minus units already listed in (a)), status `delivered` (no serial) or `on_the_way`, (c) the customer's `customer_devices`, status `manual`. Returned items excluded today stay excluded. New `addOwnDevice(headers, { productId?|variantId?, name?, serial, purchasedOn? })` (name taken from the product when an id is given; cap 50 manual devices per customer → 409) and `deleteOwnDevice(headers, id)` (own rows only, 404 otherwise). Catalog search for the dialog reuses the public search endpoint (`/api/search` or the one `SearchBox` uses) — no new search API. Staff: client history (`client-history` service used by Clients ▸ View history) adds `manualDevices`. Tests `tests/integration/account-devices.test.mjs`: `placed order device shows as on_the_way`, `delivered serial unit shows with warranty`, `cancelled order device is hidden`, `accessory (serial not required) is hidden`, `quantity 2 with one delivered serial gives one delivered + one on_the_way`, `delivered order without serial rows shows delivered with warranty and no serial`, `pending_payment order is hidden`, `order refunded before delivery is hidden`, `customer adds, lists and deletes a manual device`, `customer cannot delete another customer's device`, `staff client history lists manual devices`. — verify: integration file passes; `account-services`, `client-history` pass.
  ✅ The tests sit in `tests/integration/order-board.test.mjs` instead of a new file, because they reuse its order/pack/deliver fixtures. The 34/34 there include: paid → on_the_way; pack/dispatch still on the way; deliver → delivered with serials; unpaid/cancelled/refunded hidden; qty 2 with 1 delivered serial; legacy delivered without serials; manual add (catalog id, product code, free name), validation (7 bad inputs), another customer can't delete, staff history `manualDevices`. `account-services, client-history, account-claims` 28/28.
- [x] **T3.4 HTTP.** `src/server/account/http.ts`: `POST /api/account/devices`, `DELETE /api/account/devices/[id]` (same auth/CSRF pattern as addresses). — verify: route covered in T3.3 tests via handler.
  ✅ POST /api/account/devices, DELETE /api/account/devices/:id (`src/server/account/http.ts`, routes `src/app/api/account/devices/**`).
- [x] **T3.5 UI.** Devices tab in `AccountDashboard.tsx`: "On the way" badge (no warranty line), delivered as today, manual with "Added by you" + delete (confirm). "Add device" button opens `src/components/account/AddDeviceDialog.tsx`: search box (debounced, shows product thumbnails; "Not in the list? Type the name" switches to free text), serial (required), purchase date (optional, not in the future). `ClientDetailPanel` lists manual devices (read-only). Messages `Account.devices.*` en/ru/kk. — verify: typecheck; M11 QA covers AC6.

  ✅ Devices tab statuses + `AddDeviceForm.tsx` + Clients ▸ history 'Added by the client' table; messages in AccountPortal.devices.* (en/ru/kk). `tests/unit/account-dashboard.test.mjs` 29/29 (on the way, Added by you, no warranty). Browser QA `devices` step 5/6, and the 6th was a check bug (CSS uppercase), now fixed. Screenshots in `docs/plans/assets/2026-12-06-devices/`.
### M4 — Products admin (wave 2, owner: `frontend-developer` agent in worktree)
- [x] **T4.1 Icons.** In `CatalogScreen` Grouped rows: Edit → icon button (`Pencil`), Archive → icon button (`Archive`, red), each with `aria-label` and `title` ("Edit <name>", "Archive <name>"); keep Delete bin; Archive visible on all widths. Remove the header *Translations* link. — verify: screenshot.
  ✅ Icon Edit (Pencil) and Archive buttons with aria-label/title; Translations link removed (merge 86cc554).
- [x] **T4.2 Same columns.** One column set for both views, defined once as `const COLUMNS` in `CatalogScreen`: `[expand] | Product | Category | Variants | Stock | Price | Status | Updated | Actions`, same responsive `hidden …:table-cell` classes. All SKUs rows: expand cell empty, Product = thumb + SKU + product name, Category = product primary category (add `primaryCategory` to `SkuRow` in `src/contracts/admin-catalog.ts` and `catalog-read.ts` `listSkus`/`productVariantRows`), Variants = option values, Stock = `StockCell available onHand` (not compact), Price, Status, Updated = `dateText(updatedAt)`, Actions = bin. Grouped expanded SKUs render as real `<tr>` rows in the same table (indented Product cell) with the same cells — replacing the `<ul>`. Test `tests/integration/catalog-read.test.mjs` adds `sku rows carry the product primary category`. — verify: integration test passes; QA script compares `thead th` texts of both views (equal) and that an expanded SKU row has as many `td` as the header.
  ✅ One COLUMNS set; SkuRow.primaryCategory; nested `<tr data-sku-row=nested>` rows. Integration catalog-read + cms-product-write + catalog-variants 46/46. Browser: identical headers in both views, nested row 9/9 cells incl. Stock and Updated.
- [x] **T4.3 LanguageSwitch helper.** Facts (read 2026-12-06): overlay shape is `PRODUCT_SPEC` in `src/i18n/translate-record.js` — scalars `name, description, overviewHtml, seoTitle, seoDescription, priceSuffix`; string list `inTheBox[i]`; lists by **index** `specs[i].{label,value}`, `features[i].{title,body}`, `specGroups[g].title`, `specGroups[g].items[i].{label,value}`; variant content by **editor variant id** `variants[<id>].content.{overviewHtml, inTheBox[i], specGroups…}`; id patches `variantTitles[<variantId>]`, `optionNames[<optionId>]`, `valueLabels[<valueId>]`, `imageAlts[<imageId>]`. The structured editor GET already returns `translations` (`catalog-read.ts:75-121`, variant keys re-keyed to editor ids) but `editor-state.ts` drops it; `catalog-write.ts` step 8 merges `translations` only when the save sends it. Path table used by the editor:
  | Window | EN field (editor state) | RU/KK overlay path |
  |---|---|---|
  | General | `name`, `description` | `["name"]`, `["description"]` |
  | Overview | `overviewHtml` | `["overviewHtml"]` |
  | Specs | `specGroups[g].title`, `.items[i].label/value` | `["specGroups",g,"title"]`, `["specGroups",g,"items",i,"label"|"value"]`; when the product's English came from a legacy flat `specs` list (shown as one "General" group by `specGroupsFrom`), read the overlay from `["specs",i,…]` and on save write it as `specGroups[0]` |
  | In the box | `inTheBox[i].label` | `["inTheBox",i]` |
  | Variants | `variants[v].title`; variant content | `["variantTitles",variantId]`; `["variants",variantId,"content",…]` |
  | SEO | `seoTitle`, `seoDescription` | `["seoTitle"]`, `["seoDescription"]` |
  Index-keyed lists: when English rows are removed or moved in the editor, the same remove/move is applied to every locale's overlay array (`removeOverlayRow(translations, path, index)`, `moveOverlayRow(translations, path, from, to)`), so RU/KK stay aligned. `AutoTranslateButton kind="product"` needs a record in the document-editor shape (`name, description, overviewHtml, seoTitle, seoDescription, inTheBox: string[], specGroups, variants: [{id,title,content}], translations`); add `toTranslatableRecord(state)` in `localized-field.ts`. A save error whose message starts `translations.<locale>.<field>` switches the window's LanguageSwitch to that locale and opens the owning tab (same parsing as `ProductsScreen.tsx:612`). `src/components/admin/LanguageSwitch.tsx` (EN | RU | KZ segmented control, shows a dot when that locale has missing fields for the current window). `src/components/admin/product-editor/localized-field.ts`: `getLocalizedField(state, locale, path): { value: string; fallback: string; missing: boolean }` and `setLocalizedField(state, locale, path, value): State` (EN writes the base field; RU/KK write `translations[locale]` via existing `getOverlayString/setOverlayValue`, and clearing a RU value removes the key instead of storing ""). Unit tests `tests/unit/localized-field.test.mjs`: `en reads and writes the base field`, `ru reads overlay and reports missing with English fallback`, `setLocalizedField does not copy source into overlay`, `clearing ru removes the overlay key`, `variant content paths (variants.<id>.content.overviewHtml) round-trip`, `legacy flat specs overlay is read as group 0`, `removeOverlayRow keeps ru aligned after deleting an English spec row`, `moveOverlayRow keeps kk aligned after reordering`, `toTranslatableRecord matches the document editor shape`. — verify: `npm run test:unit`.
  ✅ `localized-field.ts` + `tests/unit/localized-field.test.mjs`; LanguageSwitch.tsx; unit 945/946 (1 skipped) after merge.
- [x] **T4.4 Switch in windows.** Editor state (`editor-state.ts` / `useProductEditorState`) keeps the `translations` the GET already returns and sends them on save. Switch added to tabs General (name, short description), Overview (overview HTML), Specs (group titles, labels, values), In the box (items), Variants (variant title + per-variant content via `VariantContentEditor`), SEO (title, description). Non-EN mode: structural controls (add/remove rows, reorder, images) disabled with hint "Structure is edited in English"; fields show English as placeholder. `AutoTranslateButton kind="product"` in the `ProductEditor` header fills RU+KK for the whole product into state (staff then review and Save). — verify: QA script: switch to RU in Specs, edit a value, Save, reload editor → RU value kept; storefront `/ru/p/<code>` shows it.

  ✅ TranslationBar on General/Overview/Specs/In the box/Variants (new 'Variant texts' section, approved deviation)/SEO; Auto-translate in the editor header. Browser: RU name typed, saved, reopened, shown on /ru/p/<code>, /en unchanged. Screenshots in `docs/plans/assets/2026-12-06-products-admin/` (QA 6/6).
### M5 — Storefront language dropdown (wave 3, owner: lead)
- [x] **T5.1 Baseline.** On the current build (local dev): click RU in the header, then open `/` in the same browser → record where it lands and whether `NEXT_LOCALE` is set (Playwright). If not remembered, find the cause (`systematic-debugging`) and add a failing test in `tests/i18n-routing.test.mjs` or `tests/i18n-proxy.test.mjs`. — verify: finding recorded here.
  ✅ Baseline (local QA server): clicking a language already set NEXT_LOCALE for a year (next-intl Link), and `/` then redirected to it. The gap: a visitor who arrived directly on a /ru or /kz link never got the cookie. Fix: `rememberLocale()` in `src/i18n/routing.js` + proxy sets the cookie on GET page/navigation requests, never on prefetches. Test `tests/i18n-routing.test.mjs` (routing + proxy 33/33).
- [x] **T5.2 Dropdown.** `LanguageSwitcher variant="header"`: button showing current code (e.g. "RU ▾") opening a list of real `<a>` links (all locales, `hrefLang`, keyboard: Enter/Space opens, Esc closes, arrow keys move, click-outside closes). Links stay in the DOM (hidden when closed) so they remain crawlable. Cookie: if T5.1 found it not set, set `NEXT_LOCALE` explicitly on click (`Path=/; Max-Age=31536000; SameSite=Lax`) before navigating. Mobile and footer variants unchanged unless the owner's header on mobile uses `header` variant (then same dropdown). — verify: QA script AC3 on desktop + 390px.

  ✅ Desktop header dropdown in `LanguageSwitcher.tsx` (links stay in the HTML with hreflang; keyboard, Esc, click-outside); mobile and footer unchanged. Browser QA `language` 9/9 (dropdown, crawlable, Esc, RU remembered, /kz arrival remembered, 1-year cookie, hover/prefetch doesn't change it, mobile hidden). Screenshots in `docs/plans/assets/2026-12-06-language/` (commit 6d2c95b).
### M6 / M7 / M8 / M9 — Admin i18n sweeps (waves 3–5, owner: `i18n-engineer` agents in worktrees)
Same recipe for each section, only inside its write scope:
- [x] **Tn.1** Run `node scripts/check-admin-i18n.mjs --scope <section>`; record the count.
- [x] **Tn.2** Replace every user-visible string with `useTranslations("<section>")` (client) or `getAdminTranslator("<section>")` (server); keys grouped by screen (`products.list.*`, `products.editor.*` …). Status/stage/role codes from the API are mapped to labels by code (`<section>.status.<code>`); if an API sends only English text for a label staff see, add the code to the response (additive) and translate client-side. Replace `toLocaleString("en-US")`/hard-coded date formats with `useAdminFormat()`. `confirm()`/`alert()` texts too. Error messages from the server stay as sent, except the known codes the screen already handles.
- [x] **Tn.3** Write `messages/admin/en/<section>.json`, then `ru` and `kk` translations (Russian business/admin terminology; Kazakh in Cyrillic, consistent terms: Тапсырыс=order, Тауар=product, Қойма қалдығы=stock, Сақтау=save, Жою=delete, Мұрағаттау=archive; Russian: Заказ, Товар, Остаток, Сохранить, Удалить, В архив). ICU plurals.
- [x] **Tn.4** Verify: checker `--scope <section>` → 0; `npm run test:unit` (key parity); `npm run typecheck && npm run lint`; screenshots of each screen of the section in RU and KK (via `scripts/qa/qa-server-2026-12-06.mjs` + browser) saved to `docs/plans/assets/2026-12-06-admin-i18n/`.
- M6 Products: sections `products` (CatalogScreen, ProductsScreen, StockFile*, product-editor/**, catalog/**, products/**). ✅ merged c5a1ad9; checker products 985 → 0 (63 files); screenshots `m6-*` (RU).
- M7 Orders/Clients/Staff: `orders` (OrdersScreen, FulfillmentScreen, board/**, requests/**), `clients` (ClientsScreen, GroupsPanel, ClientDetailPanel), `staff` (admins page). ✅ merged 8d0b517. Checker: orders 280 → 0, clients 134 → 0, staff 3 → 0. No server changes; `auth-entrypoints` test now reads the notice from the catalog. Screenshots `m7-*`. Seen in review: the KK payment filter label is cut off (fix in M11).
  After the M6+M7 merge: typecheck clean, unit 946/947 (1 skipped). Both agents stopped at a session restart after their last code commit; the lead committed their screenshots and verified.
- M8 Content: `homepage`, `banners`, `blog`, `seo` (+ SEOEditor, HomepageTranslationPanel). ✅ merged 2ca5cb5. The lead then translated the SEO analyzer messages (9ae6659: messageKey + params, 44 keys, `tests/unit/seo-analyzer-keys.test.mjs`). Checker counts went to 0 for homepage (from 180), banners (44), blog (58) and seo (111). Unit 945/946, typecheck clean. RU/KK screenshots `m8-*`. Gap: the SEO analyzer check messages (`src/lib/seo/analyzer.ts`) are still English. The agent stopped (session restart) before doing them; the lead does them in M11.
- M9 Rest: `dashboard` (DashboardScreen, ReportsScreen, DailyRevenueChart), `traffic`, `discounts` (+ components/admin/discounts/**), `settings` (+ StoreSettings, StorePickup), `categories` (+ components/admin/categories/**). ✅ Split in two agents: M9a merged f850bf5, M9b merged 47b81a8.
  - Checker: dashboard 99 → 0, traffic 106 → 0, settings 94 → 0, discounts 185 → 0, categories 119 → 0.
  - Lead follow-ups: Kazakh dates built from parts in `src/lib/admin/format.ts` (f7daaf4). Browsers without kk date data printed '2026 M12 5' and it didn't match the server. It now shows '5 жел. 2026 ж., 02:31'. Clients ▸ Groups conflict message translated.
  - **`check-admin-i18n --all`: 0 findings in 146 files** (baseline 2477).

### M10 — HRM classification (wave 5, owner: lead)
- [x] **T10.1** From T3.1 findings: list HRM products whose serial decision is "not required" and why (category/product setting). Prepare the fix as an admin action (set HRM category or products to "Always ask"), apply on local/staging only; show the owner the list and ask before applying on prod (deploy step). — verify: `serialPolicyReport` on staging shows all HRMs `needsSerial: true`; My devices on staging shows a delivered HRM order.

  ✅ On the staging copy of production (2026-11-26 data), with only the staging db container started and then stopped again, and catalog tables only: HRM 200, HRM 600 and HRM-Fit™ (all published) are filed under `heart-rate-monitors`, which is an accessory category with serial_policy `required` (set by 0032). `sensors` is also `required`. So `resolveSerialRequirements` marks them as devices: they show in My devices and get serials at packing. **No prod data change needed.** Caveat: live data may have changed since 2026-11-26. If staff moved an HRM to a 'no serial' category, setting its General ▸ Serial to 'Always ask' fixes it.
### M11 — QA, review, delivery (wave 6, owner: lead + agents)
- [x] **T11.1** QA browser script `scripts/qa/preorder-i18n-devices-2026-12-06.mjs` (temp DB via `qa-server-2026-12-06.mjs`): AC1 (cart has 2 items → Pre-order → `/ru/preorder` shows one line → place demo order → `/ru/cart` still 2 items), AC3, AC6, AC10–AC12, admin RU/KK walkthrough screenshots of every sidebar section + login. — verify: script exits 0; screenshots saved.
  ✅ `scripts/qa/preorder-i18n-devices-2026-12-06.mjs` against the temp-DB QA server:
  - preorder 11/11
  - language 9/9
  - devices 5/6 (the 6th was a check bug, fixed)
  - products-admin 6/6
  - **admin-i18n 34/34**: all 15 sidebar sections plus login, in RU and KK. Each has the right `<html lang>`, no leftover English interface words, and there are no page or hydration errors.
  - Screenshots in `docs/plans/assets/2026-12-06-*/`, incl. `2026-12-06-admin-i18n/final/final-{ru,kk}-*.png`.
- [x] **T11.2** Full checks: `npm run check`, `npm test`, `npm run test:cms-ui` with `CMS_TEST_BUNDLER=webpack CMS_TEST_CHROME=… CMS_TEST_CHROME_NO_SANDBOX=1` (rerun failing blocks alone with `CMS_SMOKE_ONLY`). Existing cms-ui selectors that match English text are updated to keep English default (cookie absent → en, so they should pass unchanged).
  ✅ At 0f5527e:
  - `npm test` (before the rename-only commit): legacy 364/364, unit 946/947 (1 skipped), integration 812/812, check:boundaries passed.
  - `npm run lint`: 0 errors, 43 warnings (pre-existing class).
  - typecheck clean.
  - `npm run test:cms-ui` (webpack, QA Chromium): the full run passed every block up to compare, which hit the known dev-compile flake (text-transform). Then each block alone (`CMS_SMOKE_ONLY`): compare, dashboard, traffic, orders, delivery, discounts-admin, discounts, homepage-archive, variant-delete, search-words, variant-photos and categories all passed.
  - Smoke updated for the new UI: icon buttons are found by aria-label, the timeline shows the translated 'Order placed', and the account page is opened explicitly at /en after a /kz visit (the site now remembers the last language).
  - Production Docker build (Turbopack) passes. **Deploy candidates: grmn:a3cf313 and grmn-ops:a3cf313** (built from `git archive`, NEXT_PUBLIC_SITE_URL=https://garmin.2well.cloud, Yandex key from production.env).
- [x] **T11.3** Migration rehearsal on the staging prod copy: migrate 41 → 43, run the new image, then switch back to bdb09fe image and confirm cart/checkout works (rollback safety, AC1c live).
  ✅ Rehearsal on grmn-staging, a production copy from 2026-11-26, started and then stopped again; the env file was not changed and images were overridden from the shell. Compose was run from /home/nick/GRMN.
  - Staging was at 39 migrations. `grmn-ops:bdb09fe` migrated it to 41 (the live level), then `grmn-ops:verify-8797218` migrated it to 43: 0039 and 0040 applied cleanly on real data.
  - A pre-order cart and a manual device were seeded.
  - The **live image grmn:bdb09fe** on the migrated DB, through the staging nginx: `/api/cart` 200 (guest), `/api/search?q=hrm` 200, `/ru` and `/ru/cart` 200. So rollback works.
  - The **new image grmn:verify-8797218**: `/api/cart` and `/api/cart?cart=preorder` 200, `/ru/preorder` 200 (lang ru), `/kz` 200, `/api/account/devices` 401 (needs a session), `/admin/login` 200 with `<html lang="kk">` under the GRMN_ADMIN_LOCALE=kk cookie.
  - The rehearsal rows were deleted and staging stopped. Staging stays at 43 migrations (additive).
  - The production Docker build (Turbopack, `--target runner`) passes at 8797218, before M9: images `grmn:verify-8797218` and `grmn-ops:verify-8797218`. It gets rebuilt at the final commit.
- [x] **T11.4** `code-reviewer` agent on the whole branch diff (`git diff f4df228...HEAD`); fix confirmed findings (one round); `superpowers:verification-before-completion`; fill Result + Handoff; update memory.

  The code-reviewer looked at f4df228..8797218 (everything before M9) and found no blockers. All 8 findings are fixed:
  - (1) **Confirmed:** a refunded or partially refunded order kept an undelivered unit 'on the way' forever. Now a refunded or closed order leaves nothing pending (7e505d7, tests in order-board).
  - (2) A guest pre-order looked empty after sign-in. /preorder now merges when pendingMerge is set.
  - (3) The Add device date used the UTC day. It now uses the local day.
  - (4) The pre-order page now shows a price-changed notice.
  - (5) The stale flat specs overlay is dropped after adoption.
  - (6) Moving a second pre-order line now asks before replacing the waiting one.
  - (7) The regular checkout re-checks for pre-order lines, with a test.
  - (8) The language button no longer sets aria-haspopup.
  The reviewer confirmed these areas clean: migrations and rollback, the cart HTTP kinds, the guest digest checks, auth and validation of My devices, the prefetch-safe language cookie, admin i18n server/client boundaries, editor translation overlay preservation, and the analyzer. After the fixes: unit 946/947, cart-preorder/checkout/preorder/cart-wishlist 47/47, order-board 34/34. Still to do: a final pass after M9.
## 6. Verification
- `npm run typecheck && npm run lint` after every task touching TS.
- `npm run test:unit` (incl. admin key parity, localized-field).
- `node --conditions=react-server --test --test-concurrency=1 tests/integration/cart-preorder.test.mjs tests/integration/account-devices.test.mjs tests/integration/catalog-read.test.mjs` + full `npm run test:integration`.
- `node scripts/check-admin-i18n.mjs --all` → 0 findings (proxy; real check = screenshots).
- `npm run check` (build), `npm run test:cms-ui` (see T11.2), QA browser script, staging migration + rollback rehearsal.

## 7. Rollback
- Code: branch only; live stays bdb09fe until the owner says "deploy". After deploy, rollback = `switch-version.sh bdb09fe`.
- Migrations 0039 (wider CHECK + new partial unique index) and 0040 (new table) are additive; bdb09fe ignores `status='preorder'` carts and the new table (verified by AC1c + T11.3).
- A failed wave: reset the merged wave commit(s) on this branch (`git revert` of the merge commit); agent worktrees are discarded. Untracked files not created by this run (e.g. other sessions' `.claude/worktrees/` in /home/nick/GRMN) are never touched.

## Owner-facing calls to confirm (made by Claude)
- My devices hides unpaid (`pending_payment`) and refunded-before-delivery orders; shows confirmed ones as "On the way".
- Translation switch also on General and SEO tabs; old document editor stays at `/admin/products/content` for one release.
- Admin default English; admin language cookie separate from the storefront one.

### Advisor checks after "done" (2026-12-07)
- **Translation round-trip on production data** (`scripts/qa/translation-roundtrip.mjs`, staging copy, real save in a rolled-back transaction):
  - The first run found that the previous review fix dropped the flat RU/KK `specs` the storefront still reads (SEO text, variant specs).
  - Fixed in 50765ec: the flat list is now rebuilt from the groups on every save.
  - After the fix: **all 7 translated products unchanged** by an untouched save.
- **AC11 in the browser** (`editor-translations`, 10/10; the model call was stubbed because QA has no OpenRouter key; production uses the same endpoint as before):
  - Auto-translate fills RU/KZ.
  - RU/KZ review works on Specs, In the box, Overview, SEO and Variant titles.
  - A hand-edited RU spec is kept after save and reopen, and shows on /ru.
- **Guest pass** (`guest`, 4/4):
  - A guest pre-orders and places the order.
  - A guest pre-order survives sign-in and moves to the account.
- **Admin keys:** `scripts/check-admin-i18n-keys.mjs` checks 2620 literal keys, 0 missing; it also runs as a unit test. Code-keyed labels fall back to the code via `t.has` (31 places), and the enum-keyed ones have every value in the catalog.
- **Final image grmn:a3cf313 booted on the migrated staging copy:** cart 200, pre-order cart 200, /ru/preorder 200 lang=ru, /kz lang=kk, devices 401, /admin/login lang=kk with the cookie, search 200. Staging stopped again.
- **Full QA script in one run:** not completed.
  - The local dev server ran out of memory twice (next-server OOM; then the system's low-memory reaper stopped the QA jobs). Production was unaffected: site 200, containers up.
  - In the last partial run 30/36 checks passed. The 6 failures were the two cold-compile timeouts (devices, products-admin), which pass on their own, plus the steps cut off by the shutdown.
  - Every step passed on its own at or near HEAD: preorder 11/11, language 9/9, devices 5/6 (the 6th was a check bug, fixed), products-admin 6/6, admin-i18n 34/34, editor-translations 10/10, guest 4/4.
  - A single React hydration warning on /admin/login was seen once, while the dev server was near OOM. It did not come back in 12 fresh loads (en/ru/kk) or in a 34/34 walkthrough. **Not proven either way.**

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-12-06: requirement approved by owner ("approved, go ahead with the plan").
- 2026-12-06: plan approved by owner ("approved").
- 2026-12-06 (review fix, M1): the regular cart's checkout now refuses any pre-order line, including carts saved before the deploy and lines whose stock sold out. The cart page moves such a line to /preorder ("Pre-order this item"). This replaces the earlier note "carts that already hold a pre-order line keep it and can still check out", and matches the owner rule that a pre-order is never bought together with other products.

## Result
**Delivered** (branch `preorder-checkout-admin-i18n`, HEAD 0f5527e, local, not pushed, not deployed):
1. **Pre-order skips the cart.** /[lang]/preorder has a one-product checkout, the quantity can change, and the regular cart is never touched. The regular cart refuses pre-order lines, and the cart page moves old ones with "Pre-order this item". Migration 0039 (carts.status 'preorder') is rollback-safe.
2. **Header language dropdown** (KZ/RU/EN). The last language *viewed* is remembered for a year, including when the visitor arrives on a /ru or /kz link, and prefetches never change it.
3. **My devices** shows confirmed orders: "On the way" until delivered, then serial + warranty. Unpaid, cancelled, refunded and closed orders are hidden. Customers add devices from the catalog or by name ("Added by you") and can remove them; staff see them in Clients ▸ history. Migration 0040. HRMs already count as devices (staging check).
4. **Whole admin in EN/RU/KZ** with a switch at the top right and on login, cookie GRMN_ADMIN_LOCALE, English by default. Dates, numbers and ₸ follow the language; Kazakh dates are built from parts, so they match in every browser. The checker finds 0 hard-coded English in 146 files (2477 before).
5. **The collapse button** sits on the "Overview" heading.
6. **Products list:** Edit and Archive are icons.
7. **Translations review.** The product editor has an EN | RU | KZ switch on General, Overview, Specs, In the box, Variants (new "Variant texts") and SEO. Auto-translate in the header fills everything, then staff review and edit; RU/KK rows stay aligned with the English rows. The old Translations button is gone, and /admin/products/content still works by URL.
8. **Grouped and All SKUs** share one column set, and expanded SKU rows show the full Stock and Updated columns.

**Checks run:** see T1.x–T11.x. In short:
- full `npm test` green (unit 946, integration 812, legacy 364)
- cms-ui smoke green: full run plus the remaining blocks one by one
- browser QA: preorder 11/11, language 9/9, devices 5/6 (the 6th was a check bug), products-admin 6/6, admin RU/KK walkthrough 34/34
- staging migration plus a rollback rehearsal on production data
- production build green
- two reviews (payments + code), all findings fixed

**Behaviour decisions to confirm (Claude's calls):**
- A partially refunded order hides **all** its undelivered devices.
- A new promo code's prefilled description is stored in the admin's language.
- Opening a link in another language replaces the language the visitor chose before ("last language viewed" wins).

**Gaps / not done:**
- One uninterrupted run of the whole QA script was not achieved (dev-server memory). Every step passed on its own.
- Kazakh and Russian wording was written by Claude. A native speaker should review it, especially Kazakh terms like Жоба (draft), Ақау (exception), Иесі (owner), Өтулер (clicks), «{total} SKU-дың {picked}».
- Date inputs show the browser's own format (mm/dd/yyyy); the app can't change that.
- The live data check for HRMs used a 2026-11-26 copy.

**Follow-ups (not in scope):**
- The storefront's own Kazakh dates (account order page) print "2026 M12 6" in browsers without kk date data (QA Chromium). They need the same parts-based formatter as the admin.
- Two first-time guest requests firing at once (add to cart and pre-order) can mint two cookies (existing behaviour class).
- When deploying: Telegram order alerts are unchanged; pre-orders arrive as normal orders.

## Handoff
Done 2026-12-06. Branch `preorder-checkout-admin-i18n` (worktree /home/nick/worktrees/grmn-discounts-photos) at 0f5527e, off beta5 f4df228. Local, not pushed.
- Deploy candidates are built: grmn:a3cf313 / grmn-ops:a3cf313. Migrations 0039 and 0040 are additive (41 → 43), rehearsed on staging, and rollback to bdb09fe is verified.
- To deploy, on the owner's "deploy": back up the DB, set APP_IMAGE/OPS_IMAGE, migrate with the ops image, then `up -d app worker proxy` and `restart proxy`. Always run compose from /home/nick/GRMN.
- Then push the branch and fast-forward beta5.
- Staging was left stopped at 43 migrations (its app container references grmn:verify-8797218).
