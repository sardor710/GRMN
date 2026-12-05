# Stock file, per-product delivery, menu fix, pre-order, request-only — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

Repo: GRMN (garmin.2well.cloud). Worktree `/home/nick/worktrees/grmn-discounts-photos`, branch `preorder-request-stock` off live `6f2e625` (search-live-results). Production compose ALWAYS from `/home/nick/GRMN`. No deploy without the owner's "deploy".

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done – deployed | 5 | 23/24 | 2026-12-05 | Live on grmn:8354288 (0037 applied); rollback switch-version.sh 6f2e625 |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement

**Goal:** five owner-requested store features so staff can bulk-set stock, charge delivery per product, sell items before stock arrives, and sell special-order models through a phone-then-pay flow; plus a usable desktop menu.

### F1 — Stock file import/export (Admin ▸ Products)
- Buttons **Download stock**, **Download template**, **Upload stock**.
- Download: every SKU — columns `sku`, `qty`, `product` (name; ignored on upload). Template: `sku`, `qty` + one example row.
- Formats: `.xlsx` and `.csv` both ways.
- `qty` = new absolute on-hand amount at the main location ("set to 7").
- Only SKUs listed in the file change; unlisted SKUs untouched. SKU match is case-insensitive (SKUs are unique by `lower(sku)`).
- Upload shows a **preview** before saving: changes (old → new), unchanged rows, unknown SKUs, invalid qty (non-integer / negative), duplicate SKUs, qty below already-reserved units. Nothing saved until **Apply**; error rows are skipped, never guessed.
- Every applied change goes through the stock ledger (`setStockFromSource`) and is visible in stock history; conflicting concurrent change → row reported, not overwritten.

### F2 — Delivery line per product
- Product editor gets **Delivery: Free | Fixed fee (₸ amount)**. Existing products default to **Free** (today's behaviour unchanged).
- Cart contains any fixed-fee items → delivery = Σ (fixed fee × quantity) over those lines; free items in that cart cost nothing to deliver.
- Cart has only free items → existing rule: free at/above the store minimum, otherwise the store's normal delivery fee.
- Pickup → delivery 0.
- Fee shown on the product page ("Delivery: 3 000 ₸" / "Free delivery from N ₸") and in cart/checkout totals. Prices only in ₸, never `$`.

### F3 — Desktop header menu
- Dropdown panel height capped at viewport − header − ~120 px gap; long content scrolls inside the panel.
- Light dimmed veil over the page below the menu; pointer onto the veil or out of the menu closes it after ~150 ms (no flicker when crossing gaps).
- Mobile menu unchanged.

### F4 — Pre-order (per variant)
- Per variant: **Allow pre-order** tick + **limit** (units).
- Variant with free stock sells normally. At 0 free stock with pre-order allowed and limit not reached → button **Pre-order**; limit reached → **Pre-order full** (disabled).
- Full payment at checkout (demo checkout today). Pre-order items can share a cart with in-stock items.
- Orders containing pre-order lines go to a **Pre-orders** column on the order board; they can't be packed until stock covers them, then they move on as normal.
- **Incoming stock serves pre-orders first:** shown availability = on hand − reserved − outstanding pre-order units.
- No shipping date shown anywhere; staff tell the customer by phone.

### F5 — Request-only (per variant)
- Per variant setting **Request only** (overrides stock and pre-order). Product page shows **Request** instead of Add to cart and **"Price on request"** instead of a price (owner 2026-12-04: request models have no price on the site; a request-only variant needs no catalog price).
- Signed-in customer: one click. Guest: name + phone. Then popup: "Thank you! We will contact you to clarify details, price and delivery time." (EN/RU/KZ). Telegram owner group gets an alert.
- Admin ▸ Orders gets a **Requests** view: customer, phone, product/variant, date, status (new / contacted / confirmed / declined).
- Staff enter **agreed unit price (₸)**, **quantity**, **delivery time text** → **Confirm** → a unique payment link `/<lang>/pay/<token>` valid **72 h**, shown on the request card (Orders ▸ Requests) with **Copy**. *(Revision pending owner OK: no unpaid order is created at Confirm; the order appears on the board once paid.)*
- Pay page: item, agreed price, qty, delivery time, expiry → **Continue to checkout** → normal checkout (delivery/pickup, address, delivery fee, demo payment; Freedom Pay later replaces the provider, not the link flow). Paid → normal confirmed order in the board's New column; request shows the order number.
- After 72 h: link shows "expired" (no order exists to cancel); staff can **Make new link**.
- No email sending (none exists); staff copy and send the link manually.

**Deliverables:** code on branch `preorder-request-stock`, migration 0037 (additive), unit/integration tests, EN/RU/KZ texts, staging verification with screenshots, this plan updated.

**Constraints:** additive migration only (older image must still run for rollback); customers never see `$`; no BIN/bank/IBAN/legal address; admin HTTP handlers use `requestURL()`; stock only changes through the inventory ledger; demo payment provider for now.

**Non-goals:** Freedom Pay/Kaspi integration; email sending; shipping-date display; multi-location stock; weight-based delivery bands; deployment (separate "deploy" from owner).

**Assumptions (my calls, owner may correct):** fixed fee counts per unit; CSV/XLSX uses the main stock location; request-only and pre-order are per variant with product-level "apply to all variants" shortcut in the editor; a request carries one variant (customer can send several requests).

**Open questions:** none blocking.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| A1 | Upload of a file with 2 of N SKUs changes exactly those 2 balances; all others unchanged; ledger rows written | auto | integration test `tests/integration/stock-file*.test.mjs` |
| A2 | Preview flags unknown SKU, bad qty, duplicate, below-reserved; Apply skips them | auto | same test + unit parser test |
| A3 | .xlsx and .csv round-trip (export → import without edits = 0 changes) | auto | unit test |
| A4 | Delivery: fixed-only cart = Σ fee×qty; mixed fixed+free = Σ fixed; free-only below min = store fee, above = 0; pickup = 0 | auto | unit test on `src/server/pricing/quote.ts` |
| A5 | Menu panel bottom ≥100 px above viewport bottom at 1366×768 and 1920×1080; veil hover closes it | auto+manual | Playwright screenshot script |
| A6 | Pre-order: 0 stock + allowed → Pre-order button, checkout succeeds, order in Pre-orders column; limit reached → disabled; server rejects over-limit even if UI bypassed | auto | integration test |
| A7 | Stock received with outstanding pre-orders → storefront availability excludes owed units | auto | integration test |
| A8 | Request: guest submit stored + Telegram outbox event; staff confirm → offer token expiring 72 h; offer → cart at agreed price → demo checkout → paid order on board, request `paid` with order id | auto | integration test |
| A9 | Expired link (>72 h) shows expired and cannot add to cart; Make new link works, old token dead | auto | integration test with clock override |
| A10 | Existing behaviour intact | auto | `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` |

Manual spot checks (staging, screenshots): admin product editor delivery + pre-order + request fields; stock upload preview; product page buttons in EN/RU/KZ; request popup; Requests view with Copy link; pay page; menu at desktop size.

## 3. Anti-drift
- **Primary objective:** the owner can actually run each flow end-to-end in the admin and storefront on staging.
- **Proxy signals (not success by themselves):** tests/build passing; migration applying; UI rendering without the flow being exercised.
- **Intended scope:** F1–F5 as above; nothing else touched.
- **Completion target:** full delivery of F1–F5 on staging, ready for owner's "deploy".

### Approaches considered (build choice — owner handed the how; my pick marked)
1. **Request storage** — (a) **new `purchase_requests` table holding the request and its 72 h offer; the paid order comes from the normal checkout** ✅ (board treats orders without a checkout attempt as legacy, `board.ts:22`; orders keep their snapshot guards); (b) staff-built unpaid order at Confirm (would bypass checkout, land in archive); (c) new order status `requested` (loosens order guards everywhere).
2. **Payment link** — **offer token hash stored on `purchase_requests`, 72 h expiry** ✅ vs. `order_access_tokens` (needs an order, which doesn't exist before payment).
3. **Pre-order accounting** — **count outstanding pre-order units from order lines and subtract from availability** ✅; reservations can't be used because the ledger enforces reserved ≤ on hand.
4. **Excel** — add the `exceljs` (MIT) library for .xlsx read/write ✅ vs. hand-written XML zip (fragile reading of real Excel files).
5. **Delivery** — two columns on products (`delivery_mode`, `delivery_fee_minor`) read by the existing quote code ✅ vs. shipping-policy bands per product (overkill).

## 4. Modules and skill map

**Architecture (builder decisions, from section 3 approaches):**
- One additive migration **0037_preorder-request-delivery** (Task 1) holds every schema change.
- `order_items.supply` = `'stock' | 'preorder' | 'request'`. Only `stock` lines are reserved at checkout and consumed at payment. `preorder` and `request` lines are **allocated** from stock later by staff (Task 13) with a reserve+consume ledger pair, so the ledger rule `reserved ≤ on_hand` is never broken.
- A cart line has the same rule. If a variant has free stock it is a stock line; if free = 0 and pre-order is allowed it is a pre-order line (the whole line, never split). If the quantity is above the free stock while free > 0, the existing OUT_OF_STOCK refusal stays.
- **Request flow revision (builder call, to confirm with owner at plan approval):**
  - Confirm creates a 72 h **offer** on the request (agreed price, qty, delivery-time text, token), not an unpaid order.
  - The link `/<lang>/pay/<token>` shows the offer. "Continue to checkout" puts the variant at the agreed price into the visitor's cart, and the normal checkout follows (delivery or pickup, address, demo payment).
  - The paid order lands on the board's New column like any other order.
  - Expiry flips the offer to `expired`; there is no unpaid order to cancel. Staff can **Make new link**.
  - Why: this reuses the whole checkout (address, delivery fee, pickup, guards) instead of building orders outside it.

| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 Schema | migration 0037 + drizzle schema | `superpowers:test-driven-development` (owner, agent_direct) | `src/server/db/schema/{catalog,commerce}.ts`, `drizzle/0037*`, `drizzle/meta/` | – |
| M2 Stock file (F1) | xlsx/csv export, template, preview, apply | `superpowers:test-driven-development` (owner); `frontend-developer` (support, UI) | `src/server/inventory/stock-file.ts`, `src/app/api/admin/inventory/stock-file/`, `src/app/admin/products/_components/StockFileDialog.tsx`, `package.json` | – |
| M3 Menu (F3) | capped panel + veil + close delay | `frontend-developer` (owner) | `src/components/home/HomeHeader.{tsx,module.css}` | – |
| M4 Delivery (F2) | per-product fee in editor, quote, PDP | `superpowers:test-driven-development` (owner) | `src/server/pricing/quote.ts`, `src/server/cms/catalog-write.ts`, `src/components/admin/product-editor/*`, `src/components/ProductTop.tsx` | M1 |
| M5 Pre-order (F4) | variant setting, cart/quote/checkout, allocation, board column, PDP button | `superpowers:test-driven-development` (owner) | `src/server/{catalog,cart,pricing,checkout,inventory,payments,fulfillment}/`, editor, `ProductTop.tsx`, board | M1, M4 |
| M6 Request (F5) | request popup, Requests admin, offer link, pay page, Telegram | `superpowers:test-driven-development` (owner); `frontend-developer` (support) | `src/server/requests/`, `src/app/api/requests/`, `src/app/api/admin/requests/`, `src/app/[lang]/pay/`, `src/app/admin/orders/_components/requests/` | M5 |
| M7 Verify | review + staging QA + screenshots | `code-reviewer` (verifier), `evidence-collector` (verifier), `superpowers:verification-before-completion` | `docs/plans/` only | M1–M6 |

Gaps (no fitting skill): none.

Waves (at most 2 parallel; each parallel agent works in its own worktree, and the lead merges):
- Wave 1: M1 (lead) ‖ M2 (agent, worktree)
- Wave 2: M3 (agent, worktree) ‖ M4 (lead)
- Wave 3: M5 (lead)
- Wave 4: M6 (lead)
- Wave 5: M7

## 5. Tasks

Global constraints: no `$` shown to customers (₸ only); EN/RU/KZ copy for every new customer string (`src/server/i18n` dictionaries); admin handlers build URLs with `requestURL()`; additive migration only; staff mutations require the existing admin authorize + audit; Next 16 — read `node_modules/next/dist/docs/` for route handler/page conventions before adding routes.

Review focus (each line gets its test in the owning task):
1. Stock file saved from Excel with a BOM, `;` separators, or SKU cells typed as numbers (`0123` → 123) → still matched (Task 4).
2. A pre-order bought, then the variant's limit lowered below outstanding → no negative "remaining", button shows full (Task 10).
3. Request offer link opened twice or after the item went to normal stock → still the agreed price, at most the offered qty (Task 17).
4. Cart mixing a pre-order line and a stock line where the stock reservation expires → the order isn't half-consumed (Task 12).
5. Two staff click Confirm on the same request at once → one offer (Task 16).

### M1 — Schema (wave 1)
- [x] **Task 1: migration 0037.** Evidence: `396e2d4`; `node --test tests/integration/migration-0037.test.mjs` 5/5 pass; `npm run typecheck` clean. Hand-written SQL + journal idx 37 (repo has no snapshots after 0033, so `db:generate` isn't used). `order_items` has no `allocated_at` column (see Architecture). Columns:
  - `products.delivery_mode text not null default 'free' check in ('free','fixed')` and `products.delivery_fee_minor bigint null`, with a check that the fee is > 0 when mode is fixed and null when free.
  - `product_variants.preorder_enabled boolean not null default false`, `product_variants.preorder_limit integer null check >= 0`, `product_variants.request_only boolean not null default false`.
  - `order_items.supply text not null default 'stock' check in ('stock','preorder','request')` (written at insert only — order_items is snapshot-guarded after sealing, `drizzle/0002:426`; "allocated" = an `inventory_allocations` row exists for the item, no new column).
  - `cart_items.offer_id uuid null`.
  - New table `purchase_requests`: id, variant_id fk, product_id, user_id null, contact_name, contact_phone (E.164 check), status `new|contacted|offered|paid|declined`, staff_note, offer_unit_price_minor, offer_quantity (1–99), offer_delivery_text (≤200), offer_token_hash unique (sha256 hex), offer_expires_at, offer_created_by, order_id null fk, version, created_at, updated_at; index (status, created_at desc).
  - Update `order_access_tokens` check? **No:** offers use their own hash column.
  - Grants for `grmn_app` follow the 0036 pattern.
  - Verify: `npm run db:generate` produces no further diff; `node --test tests/integration/migration-0037.test.mjs` (new: applies on a copy, defaults correct, checks reject a fixed fee of 0 and a bad supply value) → pass. Commit.

### M2 — Stock file (wave 1, parallel)
- [x] **Task 2:** Evidence (M2 agent, branch `stock-file`, merged `bcccf6a`): exceljs added (`be1cc42`); lockfile also patch-bumped 6 packages. add `exceljs` dependency; `npm ci` works; commit lockfile.
- [x] **Task 3: unit test** Evidence: `tests/unit/stock-file.test.mjs` 13/13. `tests/unit/stock-file.test.mjs` for `parseStockFile(bytes: Uint8Array, filename: string): { rows: {line:number; sku:string; qty:number|null; raw:string}[]; error?: string }` and `buildStockWorkbook(rows, format: 'xlsx'|'csv'): Uint8Array`.
  - Cases: csv with `,`/`;`/BOM; xlsx; header aliases (`sku`/`SKU`/`артикул`, `qty`/`quantity`/`кол-во`); numeric SKU cell kept as text; empty rows skipped; qty `7`, `7.0` → 7, `-1` / `abc` / `1.5` → null with error; >5 000 rows → error.
  - Round trip: build → parse gives the same rows.
- [x] **Task 4:** Evidence: parse/build async (exceljs); leading-zero fallback only when unambiguous; Windows-1251 CSV read. implement both in `src/server/inventory/stock-file.ts`; CSV cells go through `csvCell` (formula-injection guard) from `src/server/reports/exports.ts`; test passes.
- [x] **Task 5: integration test** Evidence: `tests/integration/stock-file.test.mjs` 6/6 (apply baseline keyed by variantId; duplicates never applied). `tests/integration/stock-file.test.mjs` for `previewStockFile(client, rows) → { changes:{variantId,sku,product,from,to}[]; unchanged:number; unknown:string[]; invalid:{line,raw,reason}[]; duplicates:string[]; belowReserved:{sku,reserved,to}[] }` and `applyStockFile(pool, rows, actorUserId) → { applied:number; conflicts:string[] }`.
  - Asserts (A1/A2): 2 of 3 SKUs changed; the third untouched; ledger rows `source_reference='stock-file:<uuid>'`; case-insensitive match; duplicate → not applied.
  - Uses `setStockFromSource` with `expectedOnHand` from the preview → conflict reported.
- [x] **Task 6:** Evidence: route `/api/admin/inventory/stock-file` (download catalog:read; preview/apply catalog:write+inventory:write); `StockFileDialog.tsx` + header buttons on Admin ▸ Products. Dialog not yet seen in a browser (→ Task 23). routes `GET /api/admin/inventory/stock-file?format=xlsx|csv&template=1` and `POST /api/admin/inventory/stock-file` (multipart; `mode=preview|apply`; ≤2 MB), with the products-edit permission and an audit event; `StockFileDialog.tsx` on Admin ▸ Products with Download stock / Download template / Upload → preview table (changes, unknown, invalid, duplicates, below reserved) → Apply. Verify: integration test hits the handlers; `npm run typecheck`. Commit.

### M3 — Menu (wave 2, parallel)
- [x] **Task 7:** Evidence (M3 agent, branch `menu-gap` 354ccba, merged `9d035f2`): `scripts/qa/menu-gap.mjs` PASS 12/12 (1366×768 panel bottom 648 ≤ 668; 1920×1080 670–860 ≤ 980; veil closes in 220–293 ms); header unit test pass; Escape/veil click/mobile unchanged checked. Screenshot reviewed by lead. in `HomeHeader.module.css` `.megaMenu { max-height: calc(100vh - 64px - 120px); overflow-y: auto }`; new `.menuVeil` (fixed, top = header bottom, `rgba(0,0,0,.25)`, z below panel), rendered while `openIndex !== null` on desktop; pointer enter on veil / leave on nav → close after 150 ms timer (cleared on re-enter). Playwright script `scripts/qa/menu-gap.mjs` (uses `/home/nick/tools/browser`) asserts panel bottom ≤ viewport − 100 at 1366×768 and 1920×1080, and that hovering the veil closes it within 400 ms (A5). Existing `tests/unit/header-*.test.mjs` pass. Commit.

### M4 — Delivery (wave 2)
- [x] **Task 8: unit test** Evidence: `tests/unit/delivery-fee.test.mjs` 7/7 pass (failed first: module missing). `tests/unit/delivery-fee.test.mjs` for pure `deliveryCharge(lines:{mode:'free'|'fixed'; feeMinor:bigint|null; quantity:number}[], opts:{pickup:boolean; goods:bigint; freeFrom:bigint|null; bandAmount:bigint}): bigint`.
  - fixed 3000×2 + free → 6000; two fixed (3000, 5000) → 8000; free-only goods ≥ freeFrom → 0; free-only below → band; pickup → 0 (A4).
- [x] **Task 9:** (PDP delivery line moved to Task 15, so ProductTop is touched once.) Evidence: checkout suite 17/17 incl. new fixed-fee test (shipping 11000 = 3000×2+5000; free-only = band 1500); quotes-promotions 16/16, campaigns-quote 10/10, demo-checkout 21/21, payments-fulfillment-promotions 12/12; `tests/integration/product-selling.test.mjs` 3/3. Deviation: the editor field is a **Selling panel** (`SellingPanel.tsx`, `/api/admin/products/selling`, `src/server/catalog/selling*.ts`) saved on change outside the versioned save — it also carries Task 15's variant pre-order/request columns. Implement `deliveryCharge` in `src/server/pricing/delivery.ts`. In `priceCart`, read `p.delivery_mode, p.delivery_fee_minor` in the offer query and use `deliveryCharge` for `shipping`; the policy snapshot gains `deliveryFees` per line so revalidation stays canonical. Then:
  - Product editor: a Delivery field (Free / Fixed + ₸ amount) saved by `catalog-write.ts`.
  - PDP line under the price (→ Task 15): "Delivery: N ₸" or "Free delivery from N ₸" (EN/RU/KZ).
  - Extend `tests/integration/checkout.test.mjs` with one fixed-fee order whose `orders.shipping_minor` = Σ fee×qty.
  - Commit.

### M5 — Pre-order (wave 3)
- [x] **Task 10: integration test** Evidence: `tests/integration/preorder.test.mjs` 6/6 (states, limit, mixed cart, empty hold, owed-first, lowered limit, concurrency). Note: most code written before the test (not strict TDD). `tests/integration/preorder.test.mjs` (A6/A7/review focus 2, 4):
  - 0 stock + enabled + limit 2 → cart add ok, line supply `preorder`.
  - Qty 3 → `PREORDER_LIMIT`.
  - Checkout + demo pay → order paid, item supply `preorder`, no reservation line for it, mixed cart stock line consumed.
  - Limit counted over non-cancelled unallocated preorder items.
  - Receive 5 with 2 outstanding → catalog availability free = 3.
  - Lower limit to 1 → `preorderRemaining` = 0 (not negative).
- [x] **Task 11:** Evidence: `BALANCE_LATERAL`/`SELL_STATE_SQL`/`sellState` in `src/server/inventory/outstanding.ts`, used by catalog, cart, quote; `reserveStock` subtracts owed units. Request-only variants get a hidden 0 price (catalog needs a price row); a 0 price is never for sale unless request-only. Feed drops request variants; preorder → out_of_stock in feed (no date); JSON-LD omits price for request. SQL helper `OUTSTANDING_SQL` (sum of `order_items.quantity` where supply in ('preorder','request') and no `inventory_allocations` row for the item and order not cancelled/refunded) in `src/server/inventory/outstanding.ts`. Use it in `stateSQL` and in the free-stock lateral joins of `catalog/service.ts`, `cart/service.ts` and `pricing/quote.ts` (free := on_hand − reserved − outstanding).
  - Availability gains `"preorder"`, `"preorder_full"` and `"request"` (src/contracts/commerce.ts); DTO gains `preorderRemaining: number | null`. A variant with **no balance row** (never stocked, `known=0`) counts as free = 0, so pre-order/request work for it.
  - Grep every consumer of Availability / `=== "available"` (`variant-availability.ts`, listing + search cards, `json-ld.ts`, `/feeds/google`, compare): JSON-LD/feed map `preorder` → `PreOrder`/`preorder`, `request`/`preorder_full` → `OutOfStock`/`out_of_stock`.
  - `reserveStock` (`reservations.ts:108`) subtracts outstanding too, so owed units can't be reserved by a new stock order (A7 at checkout, not only in the quote).
  - Verify: `node --test tests/integration/preorder.test.mjs` (availability cases) + `npm run typecheck`.
- [x] **Task 12:** Evidence: commit `ba85052`; full integration run 769/770 (the 1 = intended change: empty hold now valid, test updated). pre-order limit check runs under `SELECT … FOR UPDATE` on the `product_variants` row at checkout (concurrent case in Task 10: two checkouts for the last unit → one `PREORDER_LIMIT`). Cart add/set accepts a pre-order line when free = 0 and remaining ≥ qty; the quote accepts pre-order lines without a stock check; checkout writes `supply`; `reserveStock` gets only stock lines (an order with none skips the reservation); `consumeReservation` matches only `supply='stock'` items; the payment capture path with no reservation and only non-stock items captures cleanly. Check `expireUnpaidOrders` (`payments/service.ts:587`), the hold condition (`checkout/service.ts:114`) and `pay_by` (`:394`), which all key off an active reservation: a non-stock-only unpaid order gets a hold window from `MANUAL_HOLD_HOURS`/attempt time instead of being swept or miscounted. Verify: `node --test tests/integration/{preorder,checkout,payments,inventory-reservations,demo-checkout}.test.mjs` pass.
- [x] **Task 13:** Evidence: `allocateUnstockedItems` in reservations.ts; preorder test reconciles (drift []). `allocateUnstockedItems(client, {orderId, actorUserId}) → {allocated:number}` in `src/server/inventory/reservations.ts`. It locks balances, requires **raw** `on_hand − reserved` ≥ qty per item (NOT minus outstanding, or an item blocks its own allocation; else `INSUFFICIENT_STOCK`), then writes a reservation header (status consumed), line, allocation, a `reserve` movement and a `consume` movement, and sets `allocated_at`. Test in `preorder.test.mjs`: ledger reconciles (`reconcileStock` drift = []).
- [x] **Task 14:** Evidence: order-board 30/30 incl. new pre-order test (AWAITING_STOCK pack refusal → allocate → New → pack). Column shows only while a pre-order waits. board: stage `preorder` (paid orders with any unallocated non-stock item) shown as a **Pre-orders** column before New; the card has an **Allocate stock** button → `POST /api/admin/orders` action `allocate` → Task 13; Pack is disabled until allocated. Verify: extended `node --test tests/integration/order-board.test.mjs` passes.
- [x] **Task 15:** Evidence: Selling panel (variant pre-order/limit/request + all-variants buttons) and PDP states/price on request/delivery line in `59d9179`; product-selling 3/3. Browser check → Task 23. editor variant columns **Pre-order** (tick + limit) and **Request only** (tick), plus an "apply to all variants" bulk action in `VariantsTable.tsx`, saved through `catalog-write.ts`; PDP button states: Add to cart / Pre-order / Pre-order full / Request (EN/RU/KZ). Verify: `npm run test:cms-ui` passes + `npm run typecheck`. Commit.

### M6 — Request (wave 4)
- [x] **Task 16: integration test** Evidence: `tests/integration/purchase-requests.test.mjs` 10/10. `tests/integration/purchase-requests.test.mjs` (A8/A9/review focus 3, 5) for the service `src/server/requests/service.ts`:
  - `createRequest(pool, actor, {variantId, name?, phone?})` stores the request; a non-request-only variant → 400; an outbox `request.created` event is written.
  - `offerRequest(pool, staff, {requestId, unitPriceMinor, quantity, deliveryText, expectedVersion}) → {url, expiresAt}` gives a token valid 72 h; two concurrent calls → one wins, the other 409.
  - `readOffer(pool, token, now)` returns `expired` after 72 h.
  - `addOfferToCart(...)` puts the line in the cart with `offer_id`; the quote uses the agreed unit price; qty is capped at the offer.
  - After demo checkout, the request becomes `paid` with `order_id`, and item supply = `request`.
  - `renewOffer` → new token, old token dead.
  - `declineRequest`.
  - Guest cart merged on sign-in keeps `offer_id`; no coupon or campaign discount applies on top of the agreed price.
  - Variant with no balance row and no catalog price can still be requested and bought through the offer (owner: request models have no price).
- [x] **Task 17:** Routes are `POST /api/cart/request` and `POST /api/cart/offer` (cart handler: guest cookie + rate limit) and `/api/admin/requests`. Evidence: `0d273c1`. implement the service, the quote price override for `cart_items.offer_id` (valid only while the offer is unexpired and the request is `offered`), and the checkout hook marking the request paid. Then the routes:
  - `POST /api/requests` (rate-limited like cart, guest name+phone validated E.164)
  - `GET /api/requests/offer/<token>`
  - `POST /api/requests/offer/<token>/cart`
  - `GET|POST /api/admin/requests` (list, contacted, offer, renew, decline)
  - Verify: `node --test tests/integration/purchase-requests.test.mjs` passes.
- [x] **Task 18:** Evidence: `notifyRequestEvents` (own cursor `telegram.requests`) run by the existing order-notification job; test in purchase-requests (sent once). Telegram: `request.created` and `request.paid` alerts through `order-notifications.ts` (same group, link to the admin request). Verify: unit test with a fake sender sees both messages.
- [x] **Task 19:** Evidence: `RequestDialog.tsx`, `/[lang]/pay/[token]` page + `OfferCheckoutButton` (→ cart → normal checkout), `4a1f228`. Browser check → Task 23. storefront:
  - The Request button opens a dialog. Signed-in users confirm; guests enter name + phone. The thank-you text is "We will contact you to clarify details, price and delivery time" (EN/RU/KZ).
  - Page `src/app/[lang]/pay/[token]/page.tsx`: item, photo, agreed price ₸, qty, delivery time text, expiry time, **Continue to checkout**; expired/declined states. Verify: `npm run build` + Playwright screenshot of the dialog and pay page (EN/RU).
- [x] **Task 20:** Page `/admin/orders/requests` (link from Orders header). Evidence: `4a1f228`; typecheck/eslint clean. Browser check → Task 23. admin: an Orders ▸ **Requests** tab (`src/app/admin/orders/_components/requests/RequestsScreen.tsx`) with a status filter and a card holding customer, phone (tel: link), product/variant, note, an offer form (price, qty, delivery text), the link with **Copy** and an expiry countdown, Make new link, Decline, and the paid order number link. Verify: `npm run typecheck` + Playwright screenshot of the Requests tab. Commit.

### M7 — Verify (wave 5)
- [x] **Task 21:** Evidence (final code): `test:unit` 912/912, `test:integration` 788/788, `test:legacy` 359/359, `check:boundaries` pass, `lint` 0 errors (41 old warnings), `typecheck` clean. Local `npm run build` fails only on Turbopack's refusal of the tracked node_modules symlink (environment); production build verified in Docker (Task 23). `npm run lint && npm run typecheck && npm test && npm run build` all green; record counts.
- [x] **Task 22:** `code-reviewer` found 2 important + 3 minor, all fixed in `32a9caf` with tests: late capture re-held pre-order lines (→ refund) [test fails without fix]; request stuck 'paid' after its order was cancelled (now reopens); offer version not checked at checkout; import/merge could raise an offer line qty; 0 ₸ in JSON-LD (+ search, wishlist). Also `28d9936` (requests through guarded admin runtime). `code-reviewer` subagent on `git diff 6f2e625...HEAD`; fix confirmed findings (≤1 repair round each).
- [~] **Task 23:** Browser walkthrough on a local server + temp DB with seeded data (`scripts/qa/feature-walkthrough-2026-12-04.mjs`): 20/21 PASS; screenshots `docs/plans/2026-12-04-qa-shots/`. It caught and fixed: RequestDialog texts missing in the browser (client namespace list), cart empty after the offer link until reload (now full page load), Pre-orders cards without Paid pill. Remaining FAIL = pre-existing flash of "Purchasing unavailable" before the cart connects (same for in-stock items). Staging (prod-dump) rehearsal not done: staging admin needs staff MFA and reading prod DB was refused earlier; deploy candidate images built instead (see Result). staging rehearsal: build images `grmn:<sha>`/`grmn-ops:<sha>`, restore a fresh prod dump into grmn-staging, migrate 0037, run the flows (stock file upload preview/apply, fixed delivery order, pre-order buy → allocate → pack, request → offer → pay page → demo pay → board, menu at 1366/1920) with `evidence-collector`; screenshots in `docs/plans/2026-12-04-…-shots/`. Staging staff MFA: use staging's existing MFA staff path or verify admin via integration tests if sign-in is blocked (note it honestly).
- [x] **Task 24:** Result + Handoff filled; QA servers and temp DB stopped; agent worktrees removed (branches `stock-file`, `menu-gap` kept, merged). Not deployed. fill Result + Handoff; stop staging; no deploy until the owner says "deploy".

## 6. Verification
- `npm run lint` · `npm run typecheck` · `npm test` (unit + integration + boundaries) · `npm run build` · `npm run test:cms-ui` (with the CMS_TEST_CHROME env from memory) · `node scripts/qa/menu-gap.mjs <url>` · staging walkthrough screenshots.

## 7. Rollback
- Code: branch only; live stays `6f2e625` until "deploy". After a deploy: `switch-version.sh 6f2e625`. 0037 is additive (defaults keep today's behaviour; old image ignores new columns/table).
- A failed wave → `git reset` to the wave's start commit on this branch (only this run's commits).

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-12-04: incident — `node_modules` is a tracked symlink to /home/nick/GRMN/node_modules; the M2 agent's `npm ci` in a new worktree emptied the shared folder. Restored by a clean `npm ci` of this branch's lockfile in the scratchpad, moved into /home/nick/GRMN/node_modules (prod unaffected: runs from images). Rule: new worktrees must replace the symlink before installing; commit with explicit paths.
- 2026-12-04: M4 started alongside M2 (still ≤2 units; M4 only needs M1).
- 2026-12-04: requirement approved by owner.
- 2026-12-04: plan drafted. Request flow uses a 72 h **offer + normal checkout**, not an unpaid order.
- 2026-12-04: owner approved the plan and the offer flow; request models have **no price** on the site → PDP shows "Price on request"; cart/quote/catalog must accept a request-only variant without an active price only through a valid offer (Tasks 11, 15, 17, 19).

## Result
**Delivered** (branch `preorder-request-stock`, local, not pushed, not deployed; deploy candidate images `grmn:8354288` / `grmn-ops:8354288`, built from `git archive` with the prod site URL + Yandex key):
- F1 stock file: Admin ▸ Products Download stock / template / Upload (xlsx+csv), preview, Apply; only listed SKUs change.
- F2 delivery: product editor Selling panel Free / Fixed fee per unit; quote sums fixed fees; free-only carts keep the store minimum; PDP delivery line.
- F3 menu: panel height capped (≥120 px gap), dimmed veil, 150 ms close.
- F4 pre-order: per-variant tick + limit; full payment; owed units served first; Pre-orders board column + Allocate stock.
- F5 request: Request button + popup, Telegram alert, Orders ▸ Requests with 72 h links (RU/KZ/EN) + Copy, pay page → normal checkout, request closes; cancelled order reopens it.
**Checks run:** unit 912/912 · integration 788/788 · legacy 359/359 · boundaries · lint 0 errors · typecheck · Docker production build OK · browser walkthrough 20/21 (1 = pre-existing hydration flash) · code review findings all fixed.
**Gaps:** no staging (prod-dump) rehearsal; production DB never touched; migration 0037 tested on fresh DBs only. Wishlist shows "unavailable" (not "price on request") for request models. Google feed lists pre-order variants as out_of_stock (no date).
**Follow-ups:** Freedom Pay provider (replaces demo on the same flow); e-mail sending of offer links; mark request "paid" on capture (today: on order placement, fine for demo).

## Handoff
2026-12-04 end: code complete on `preorder-request-stock` (worktree /home/nick/worktrees/grmn-discounts-photos, HEAD after 8354288 = plan docs only). To deploy on owner's "deploy": backup + pre-deploy dump, set APP_IMAGE/OPS_IMAGE to grmn:8354288 / grmn-ops:8354288 in production.env, run migrate with the ops image (0037, additive), `up -d app worker proxy` + `restart proxy` — ALWAYS from /home/nick/GRMN. Rollback: `switch-version.sh 6f2e625` (0037 additive). New package exceljs → shared /home/nick/GRMN/node_modules was reinstalled from this branch's lockfile. `node_modules` is a tracked symlink: never `npm ci` in a new worktree.

(previous draft note) Branch `preorder-request-stock` in worktree `/home/nick/worktrees/grmn-discounts-photos` (off live 6f2e625). Plan drafted, awaiting owner approval; nothing built yet. Plan approved 2026-12-04 (offer flow OK; request models unpriced). Next: Wave 1 (Task 1 migration ‖ Tasks 2–6 stock file in its own worktree).

2026-12-05: DEPLOYED on owner's "Deploy". Backup ok, dump predeploy-preorder-6f2e625.dump, migration 0037 applied, live grmn:8354288, smoke checks passed.
