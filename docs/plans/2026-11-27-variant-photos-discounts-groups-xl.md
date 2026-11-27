# Variant photos, discount campaigns, promo-code targeting, customer groups — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

Branch `discounts-photos-groups` (worktree `/home/nick/worktrees/grmn-discounts-photos`), off `origin/beta5` = d5cf2f7 = live code (d5f53e6 + docs).

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done | – | 31/31 | 2026-11-27 | Live 90fe784; owner: decide shipping-threshold rule, push/beta5 merge, who may build restricted codes |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement

**Goal (owner's words, 2026-11-27):** in Admin ▸ Products, upload photos from the PC straight into a variant and see photos grouped by variant; run two kinds of discount — automatic campaigns (lower price on the product page and at checkout, recorded as the campaign's code so campaigns can be compared) and promo codes (checkout only, optionally only for chosen customers or customer groups); target both at the whole catalogue, categories, or SKUs picked in a grouped view; build customer groups in Admin ▸ Clients, automatic (by purchases) and manual.

**Why:** the owner wants to know which campaign or code actually sold products, and to give private codes to chosen customers.

### Deliverables

**D1 — Variant photos (Admin ▸ Products ▸ variant row ▸ photo panel, `VariantsTable.tsx` MorePanel)**
- An "Upload from PC" button in the variant photo panel (multi-file, same rules as today: JPEG/PNG/WebP/AVIF ≤10 MB, `/api/admin/uploads`). Uploaded photos are added to the product's gallery AND assigned to that variant (appended to `imageIds`).
- The panel keeps listing every product photo to tick/untick (exists today).
- Photos section (`ProductImagesEditor.tsx`) already uploads; photos uploaded from a variant appear there too (they are product images).
- Photos section gets a **"Groups"** toggle: one block per variant (variant name heading, its photos below, in the variant's order); plus a block "Shared / no variant" for photos used by no variant. A variant with no own photos shows a note "uses the whole gallery". Toggle off = today's flat grid.

**D2 — Automatic discount campaigns (new screen, Admin ▸ Discounts ▸ "Automatic discounts" tab)**
- Fields: campaign name, campaign code (shown on orders/report, e.g. `BLACKFRIDAY`), percentage or fixed ₸ per unit, target scope, start/end dates, status (active/disabled), archive instead of delete.
- Built on the existing `price_adjustment_rules` engine already applied by checkout quotes (`src/server/pricing/quote.ts`); adds a `code` column. **One campaign per item: the best (largest ₸) wins; campaigns never stack with each other** (keeps attribution unambiguous; existing `stackable` flag is forced false for campaigns).
- Storefront: while active, the campaign price is shown everywhere the price is shown — product page, product cards/listings, compare, accessories, cart, checkout, JSON-LD offer price — with the old price struck through and a "−5%" / "Save 10 000 ₸" badge in sale cyan #6DCFF6 with black text. Google Merchant feeds send the campaign price as `sale_price`. Prices only in ₸ (no `$`). Start/end must show on the storefront within ~1 minute (no stale cached page beyond that).
- Order: the unit price stays the discounted price (as today), and each discounted line also gets an `order_adjustments` row `kind='discount'`, `code=<campaign code>`, label `Campaign <name>`, amount = (base − campaign) × qty, snapshot of the rule. The customer sees "Discount <CODE> −N ₸" in checkout and the order page.

**D3 — Promo codes (existing Admin ▸ Discounts, `promotions` tables)**
- Targeting turned on: whole catalogue, categories, SKUs (grouped picker), plus **customer restriction**: chosen customers and/or customer groups (anyone in either qualifies; a restricted code needs the customer signed in, else "Sign in to use this promo code"; a non-member gets "This promo code is not available for your account").
- **"Can be combined with other discounts"** tick box (the existing `stackable` column):
  - ticked → code applies on top of campaign prices (percentage of the already-discounted amount);
  - unticked → the system compares in tenge, per order: (a) campaign prices everywhere vs (b) the code applied to its covered items at **base price** (campaign removed from those items only) + campaign kept on uncovered items. The cheaper total for the customer wins. If (b) wins, the campaign is removed from the covered items and the order records only the code there. If (a) wins, the code is refused with "Your current discount (10 000 ₸) is better than this code (8 000 ₸)".
  - For an unticked code, minimum spend and the percentage are computed on the covered items' base price; for a ticked code, on their campaign price.
- One code per order. Entering a second code replaces the current one only if it saves more in ₸; otherwise the current one stays with a message saying why.
- Usage limits, per-customer limits, dates, minimum spend and reservations keep working as today.

**D4 — Target picker (shared by D2, D3 and D5 "bought product")**
- Scope: Entire catalogue | Categories | Specific products/SKUs.
- Categories: every non-archived category from Admin ▸ Categories, of all three kinds, shown as trees in three sections — **Catalogue** (kind `catalog`), **Accessories & sensors** (kind `accessory`, e.g. Sensors, bands, chargers) and **Series / groups** (kind `group`, e.g. fēnix 9 series). Ticking a parent includes all its subcategories (resolved at price time, so products filed later are included). (Owner 2026-11-27: "it should show sensors and accessories also".)
- Products/SKUs: grouped by product (search by name/SKU), product row with a "whole product" tick and its SKUs underneath. Ticking the whole product links the product (SKUs added later are included); ticking single SKUs links only those. Owner example: all of fēnix 9 vs 1–2 SKUs of it.

**D5 — Customer groups (Admin ▸ Clients ▸ Groups)**
- Automatic group: rules (all must be met) — total spent ≥ N ₸; items bought ≥ N; bought product(s) (picker D4, products/SKUs); optional period "last N days" (empty = all time).
- Manual group: named, members added by hand.
- Any group (automatic too) accepts manual additions (stay until removed) — and manual removals are not offered for rule members (they leave when they stop matching).
- Membership is computed live from orders whenever a code is checked or the group is opened (no stale snapshot). Search customers by name or phone to add them.
- Counted orders: see open question Q1.

**D6 — Campaigns report (Admin ▸ Discounts ▸ "Report" tab)**
- Per campaign / promo code: orders, items sold, revenue (order goods after discount), total discount given; date filter; sorted by items sold. Source: `order_adjustments` discount rows grouped by code (campaign codes and promo codes), only orders not cancelled.

### Constraints
- Build on existing tables and the single pricing function (`priceCart`) so cart, checkout and the placed order always agree; existing promo codes and old orders unchanged.
- One additive, idempotent migration `0034_…`, journal `when` > 1795727864501. Older image must keep running on the migrated DB (rollback).
- New admin HTTP handlers build URLs with `requestURL()`; staff permissions `catalog:read`/`catalog:write` (clients: existing clients permission).
- No `$` customer-facing; customer copy never says "test"/"demo"; EN/RU/KK for every new customer-facing message.
- Never touch the main checkout's dirty `docs/plans/2026-11-23-homepage-archive-delete-uploader-xl.md` or other branches; no deploy, no push without the owner's word.

### Non-goals
- More than one promo code per order; campaigns stacking with each other.
- Discounts on shipping; free-gift / buy-X-get-Y offers.
- Sending codes to customers (SMS/email); customer-facing "my codes" page.
- Changing the existing per-variant "compare at" price feature (it stays; when a campaign is active the struck-through price is the base price).
- Photo cropping/editing.

### Assumptions (my calls, owner may correct)
- "Series" (fēnix 9) is picked as a product or as a series category; no separate series level in the SKU picker beyond categories.
- Campaign end/start take effect by time, no manual job needed.
- Archived campaigns/codes stay in the report.

### Answered questions (owner 2026-11-27)
- **Q1 — answered: OK.** Report counts all non-cancelled orders with a "real payments only" filter; automatic groups count paid, non-demo, non-cancelled/refunded orders only.
- **Q2 — answered: OK**, and the category picker must also show sensors and accessories (all category kinds, see D4).

Original wording:
- **Q1 — which orders count for automatic groups and the report?** Agreed: paid, not cancelled/refunded, no demo orders. But the store runs demo purchases publicly today, so almost every order so far is a demo order: automatic groups and the report will look empty until real payments start. Option: count demo orders too until live payments are switched on (a switch in the group screen / report). Recommended: report counts all non-cancelled orders with a "real payments only" filter; groups use paid non-demo only.
- **Q2 — category coverage.** At the last taxonomy load only 11 products were filed into categories (product counts not re-checked today: prod DB read was not permitted). A category-scoped discount only reaches products filed in that category; products need filing in Admin ▸ Products for category targeting to work.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| A1 | Upload from PC in a variant panel adds the photo to the gallery and to that variant; saved product reloads with it | auto (smoke) + manual | `CMS_SMOKE_ONLY=variant-photos npm run test:cms-ui` |
| A2 | Photos "Groups" view shows one block per variant + "Shared / no variant" | auto (smoke) + screenshot | same smoke |
| A3 | Active campaign lowers price on product page, card, cart, checkout; old price struck; badge in ₸; ends on time | auto (integration + smoke) | `npm run test:integration` (campaign tests), smoke `discounts` |
| A4 | Placed order with campaign has discount adjustment with campaign code; totals check constraints hold | auto (integration) | campaign checkout test |
| A5 | Unticked code: tenge comparison picks the cheaper total; loses → refused with both amounts; wins → campaign removed only on covered items | auto (unit + integration) | quote tests (cases: 5% campaign 10 000 ₸ vs 20 000 ₸ code; and reverse; partial coverage) |
| A6 | Ticked code stacks on campaign price | auto | quote test |
| A7 | Second code replaces first only when it saves more | auto | quote/checkout-client test |
| A8 | Restricted code: guest → sign-in message; non-member → refused; member via customer or group → accepted | auto (integration) | promo targeting tests |
| A9 | Category scope includes subcategories; whole-product scope includes SKUs added later | auto (integration) | scope tests |
| A10 | Automatic group membership matches rules (spent, items, product, period) + manual adds | auto (integration) | groups tests |
| A11 | Report totals per code equal the sum of order adjustments; cancelled orders excluded | auto (integration) | report test |
| A12 | Migration 0034 additive + idempotent; old image (d5f53e6) runs on migrated DB | auto + staging | migrate twice on staging copy; old image smoke |
| A13 | Existing suites stay green | auto | `npm run test:unit`, `npm run test:integration`, `npx tsc --noEmit`, `next build --webpack`, full `npm run test:cms-ui` |
| A14 | No `$` / "demo"/"test" in new customer copy; EN/RU/KK present | auto | existing copy guard tests |

Manual spot checks: owner tries a campaign on fēnix 9 in staging/after deploy; uploads variant photos from PC; makes one group and one restricted code.

## 3. Anti-drift
- **Primary objective:** the owner can run campaigns and codes and later see which one sold most; photos per variant are easy to manage.
- **Proxy signals (not success by themselves):** tests green, build passes, admin screens render. Success = the price on page, cart, checkout and order all agree and the report attributes each discounted sale to the right code.
- **Intended scope:** D1–D6 above; nothing else in checkout changes.
- **Completion target:** full delivery on the branch, verified locally and on staging; deploy only on the owner's "deploy".

## 4. Modules and skill map

**Architecture:** extend the one pricing function (`priceCart`, `src/server/pricing/quote.ts`) so the product page, cart, checkout and the placed order all use the same campaign and code rules. Campaigns are the existing `price_adjustment_rules` table plus a code; codes are the existing `promotions` table plus product, customer and group links. Customer groups are new tables, and membership is worked out live in SQL. The campaign-matching logic lives in a new `src/server/pricing/campaigns.ts` that both the quote and the catalog read service use, so the page price always equals the checkout price.
**Tech:** Next.js 16 App Router, PostgreSQL + drizzle migrations (hand-written SQL), node:test integration tests on a temporary Postgres, Playwright smoke `tests/ui/cms-smoke.mjs`.

| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 Variant photos | Upload from PC per variant; Groups view in Photos | `frontend-developer` (owner), `superpowers:test-driven-development` (support) | `src/components/admin/product-editor/{VariantsTable,ProductImagesEditor,VariantPhotoGroups}.tsx`, `tests/ui/cms-smoke.mjs` (block `variant-photos`) | – |
| M2 Migration 0034 + schema | New tables/columns, idempotent | `superpowers:test-driven-development` (owner), `database-optimizer` (verifier) | `drizzle/0034_*.sql`, `drizzle/meta/_journal.json`, `src/server/db/schema/{promotions,customers}.ts`, `tests/integration/schema-0034.test.mjs` | – |
| M3 Pricing engine | Campaign matching, code rules (combine / tenge comparison / restriction), order records | `superpowers:test-driven-development` (owner), `payments-billing-engineer` (verifier) | `src/server/pricing/{campaigns,quote}.ts`, `src/server/checkout/service.ts`, `src/server/auth/{config,http}.ts`, `src/contracts/commerce.ts`, `tests/integration/{campaigns-quote,promo-targeting}.test.mjs`, `tests/unit/campaigns.test.mjs` | M2, M4 (membership function) |
| M4 Customer groups (server) | Rule + manual membership, admin API | `superpowers:test-driven-development` (owner) | `src/server/customers/{groups,groups-admin}.ts`, `src/app/api/admin/customer-groups/route.ts`, `tests/integration/customer-groups.test.mjs` | M2 |
| M5 Storefront prices | Campaign price + badge everywhere the price is shown, feeds | `frontend-developer` (owner) | `src/server/catalog/service.ts`, `src/components/ui/price.tsx`, `src/components/{ProductTop,ProductCard}.tsx`, customer order page, `messages/*.json` (campaign keys) | M3 (campaigns.ts) |
| M6 Admin server | Campaigns CRUD, codes with new targeting, targets list, report | `superpowers:test-driven-development` (owner) | `src/server/pricing/{campaigns-admin,promotions-admin,discount-targets,discount-report}.ts`, `src/app/api/admin/discounts/{campaigns,targets,report}/route.ts`, `tests/integration/{campaigns-admin,promotions-admin,discount-report}.test.mjs` | M2, M4 |
| M7 Admin + checkout UI | Discounts tabs, TargetPicker, CustomerPicker, Clients ▸ Groups, checkout "keep the better code" | `frontend-developer` (owner), `ux-architect` (support, picker layout) | `src/app/admin/discounts/_components/*`, `src/components/admin/discounts/*`, `src/app/admin/clients/_components/*`, `src/components/CheckoutPanel.tsx`, `src/lib/checkout-client.ts`, `messages/*.json` (checkout keys), smoke block `discounts` | M6, M3 |
| M8 Verify + review | Full suites, staging rehearsal, review | `superpowers:verification-before-completion` (owner), `code-reviewer` + `superpowers:requesting-code-review` (verifier), `evidence-collector` (verifier) | plan file only (+ fixes) | all |

Gaps (no fitting skill): none.

Waves (at most 2 parallel units, disjoint write scopes; a parallel unit works in its own worktree and the lead merges at the end of the wave):
- Wave 1: M1 ‖ M2
- Wave 2: M4
- Wave 3: M3
- Wave 4: M5 ‖ M6 (disjoint: M5 touches catalog/storefront, M6 touches pricing admin files + new routes; `messages/*.json` is touched only by M5 in this wave)
- Wave 5: M7
- Wave 6: M8

Execution: native (lead does the serial waves); the two parallel waves may use subagents in worktrees.

## 5. Tasks

### Global constraints (apply to every task)
- Prices only in ₸/KZT; no `$` in customer copy; no "demo"/"test" wording to customers; EN/RU/KK keys for every new customer message.
- Sale badge colours: background #6DCFF6, black text.
- Migration `0034_discounts-groups`, additive and idempotent (`IF NOT EXISTS`, `DO $$ … $$` guards), journal `when` 1795800000000 (> 1795727864501).
- Admin handlers: `requestURL()` origin check, a same-origin check on writes, `requireStaffPrincipal` + `catalog:read`/`catalog:write`. Every write adds an `audit_events` row.
- Codes are stored lowercase and shown uppercase; campaign codes follow the same rule (`^[A-Za-z0-9_-]{2,64}$`).
- Commit after each task on branch `discounts-photos-groups`. No push or deploy without the owner's word.

### Review focus (risks no single test covers by default; each has a test in its owning task)
1. A cart where the code covers some items and a campaign covers others: totals must reconcile, and only the covered items lose the campaign (T3.3 test `partial coverage`).
2. A restricted code entered by a guest, or by a signed-in non-member, must never apply; on retry revalidation the restriction is checked again (T3.4).
3. A campaign that starts or ends between quote and payment: checkout returns QUOTE_STALE and requotes; it never charges an old price (T3.2 test `campaign ended after quote`).
4. A category tick on a parent with products filed only in a child, and a whole-product tick followed by a new SKU (T3.1).
5. A product page price must equal the checkout unit price for the same variant at the same moment (T5.1 test compares `catalog.product()` selling price with `priceCart` unit).

### M1 — Variant photos (wave 1, owner `frontend-developer`)
- [x] **T1.1 Upload in the variant panel.** In `VariantsTable.tsx` `MorePanel`, add an "Upload from PC" button (multiple, `accept` = `ACCEPTED_IMAGE_TYPES`) that uses `uploadImageFile(file, "products")` from `upload.ts`. Each result becomes `ProductImage {id:newId("img"), src, alt: file name without extension, source:"upload"}`. It is added to the product images through a new `onAddImages(images: ProductImage[], assignToVariantId: string)` prop that `VariantsStep`/the editor state passes down, and appended to that variant's `imageIds` in one state update. Show per-file progress/errors inline; the list of all photos stays.
- [x] **T1.2 Groups view.** New `VariantPhotoGroups.tsx` (props `{images, variants, options}`): one block per variant (heading = variant display name as in `VariantsTable`, its photos in `imageIds` order), then a block "Shared / no variant" (images in no variant's `imageIds`). A variant with empty `imageIds` shows "Uses the whole gallery". In `ProductImagesEditor.tsx`, a "Groups" toggle button switches between today's grid and this view. The view is read-only; editing stays in the grid and the variant panel. Pass variants in from `ProductEditor.tsx`.
- [x] **T1.3 Smoke block `variant-photos`** in `tests/ui/cms-smoke.mjs` (pattern of `variant-delete`): open a product with 2 variants, upload `tests/fixtures/<existing png>` from the panel of variant 2, save, reload. Assert: the photo is in the gallery, variant 2's thumbnail count goes up by 1, the Groups view shows it under variant 2's heading and not under "Shared". Verify: `CMS_TEST_CHROME=… CMS_TEST_CHROME_NO_SANDBOX=1 CMS_TEST_BUNDLER=webpack CMS_SMOKE_ONLY=variant-photos npm run test:cms-ui` → "Browser smoke passed".

### M2 — Migration 0034 (wave 1)
- [x] **T2.1 Failing test** `tests/integration/schema-0034.test.mjs` (pattern of schema-0033): runs the SQL file twice. It asserts:
  - the tables exist: `price_adjustment_products`, `promotion_products`, `promotion_customers`, `promotion_customer_groups`, `customer_groups`, `customer_group_members`
  - the columns exist: `price_adjustment_rules.code`, `price_adjustment_rules.name` (already present), `promotions.customer_restricted`
  - a duplicate campaign code (case-insensitive) is refused
  - `customer_groups.kind` accepts only `manual`/`auto`
  - re-running changes nothing

  Run: `npm run test:integration -- tests/integration/schema-0034.test.mjs` (or `node --conditions=react-server --test tests/integration/schema-0034.test.mjs`). Expected: FAIL (file missing).
- [x] **T2.2 Write `drizzle/0034_discounts-groups.sql` + journal entry + drizzle schema.**
  - `price_adjustment_rules`: ADD `code text` with check `code IS NULL OR (code=lower(btrim(code)) AND length(code) BETWEEN 2 AND 64)`, plus a unique index on `code` WHERE `code IS NOT NULL`.
  - `price_adjustment_products(rule_id → price_adjustment_rules RESTRICT, product_id → products RESTRICT, PK both)`.
  - `promotion_products(promotion_id, product_id)`, same shape.
  - `promotions`: ADD `customer_restricted boolean NOT NULL DEFAULT false`.
  - `promotion_customers(promotion_id, user_id → users RESTRICT)` and `promotion_customer_groups(promotion_id, group_id → customer_groups RESTRICT)`.
  - `customer_groups(id uuid pk, name text not null, kind text check in ('manual','auto'), rules jsonb not null default '{}', archived boolean default false, version int default 1, created_at timestamptz default now())`. `rules` = `{minSpentMinor?:string, minItems?:int, productIds?:uuid[], variantIds?:uuid[], periodDays?:int}`; the shape is checked in the app.
  - `customer_group_members(group_id, user_id, added_by uuid null, created_at, PK both)`.
  - Grants follow the 0033 pattern (default privileges cover `grmn_app`; check `deploy/db/10-roles.sh`).

  Drizzle table definitions go in `src/server/db/schema/promotions.ts` (links) and `src/server/db/schema/customers.ts` (groups). Verify: the T2.1 test passes; `npx tsc --noEmit` reports 0 errors.
- [x] **T2.3 Commit** `feat(db): 0034 discount campaigns, promo targeting, customer groups`.

### M4 — Customer groups server (wave 2)
- [x] **T4.1 Failing tests** `tests/integration/customer-groups.test.mjs`:
  - `auto group by spent`: user A has a paid live order of 600 000 ₸ and user B one of 100 000 ₸; rule minSpent 500 000 → members = [A].
  - `demo, cancelled and refunded orders do not count`.
  - `items and product rules`: minItems 3 and productIds [fēnix fixture]; a buyer of 1 fēnix is out, a buyer of 3 is in.
  - `period`: periodDays 30 with an order placed 40 days ago → out.
  - `manual member stays in an auto group without matching`.
  - `isPromotionCustomer`: true via a direct customer link, true via a group, false otherwise.
- [x] **T4.2 Implement `src/server/customers/groups.ts`:**
  - `groupMembersSQL` (CTE): counted orders are `payment_mode IN ('live','sandbox')`, `payment_status IN ('paid','partially_refunded')`, `order_status <> 'cancelled'`. Spent = sum(order_items.total_minor) and items = sum(quantity) over counted orders. The product rule matches `order_items.product_id = ANY(productIds) OR variant_id = ANY(variantIds)`. The period filters on `placed_at >= now() - periodDays`.
  - `listGroupMembers(db, groupId): Promise<{userId, name, phone, source:"rule"|"manual"}[]>`
  - `isPromotionCustomer(db, promotionId, userId): Promise<boolean>`
  - `parseGroupRules(raw): GroupRules` (zod)
- [x] **T4.3 Implement `groups-admin.ts` + route `src/app/api/admin/customer-groups/route.ts`.** Permission is the clients permission used by `handleAdminRequest("clients")`; check `admin-runtime.ts` for its name.
  - `GET` → `{groups:[{id,name,kind,rules,memberCount,version}]}`
  - `GET ?id=` → `{group, members}`
  - `GET ?search=` → customers by name/phone (ILIKE, limit 20)
  - `POST` saves `{id?,version?,name,kind,rules}`, with a version check
  - `POST ?id=&action=add|remove` with `{userIds}` changes manual members
  - `DELETE ?id=` archives the group (refused while an active code uses it; the message names the codes)

  Tests in the same file cover save, the version conflict and add/remove. Verify: `node --conditions=react-server --test tests/integration/customer-groups.test.mjs` PASS.
- [x] **T4.4 Commit.**

### M3 — Pricing engine (wave 3)
- [x] **T3.1 `src/server/pricing/campaigns.ts` + unit/integration tests.**
  - `loadActiveCampaigns(db): Promise<Campaign[]>` reads active, in-window, KZT rules. Category ids are expanded to all descendants (recursive CTE over `categories.parent_id`, archived included), along with linked variant ids and product ids.
  - `bestCampaign(campaigns, line:{variantId,productId,categories:string[]}, baseUnit:bigint): {campaign:Campaign; offMinor:bigint} | null` picks the largest off. Ties go to the lowest id. `stackable` is ignored: campaigns never stack.
  - Tests (`tests/unit/campaigns.test.mjs` on plain objects; `tests/integration/campaigns-quote.test.mjs` for SQL expansion): a parent category tick reaches a product filed in its child; a whole-product link reaches a SKU created after the link; percent vs fixed picks the larger ₸ amount.
- [x] **T3.2 The quote uses campaigns; the order records them.**
  - In `quote.ts`, replace the inline RULES_SQL loop with `loadActiveCampaigns` + `bestCampaign`. `PricedLine` gains `campaign: {id,version,code,name}|null`, and `markdownRules` stays for the policy hash. `PricedCart` gains `campaigns: {code,name,amountMinor}[]` (summed per code), and `PricedQuoteDTO`/`lines_snapshot` carry them (`src/contracts/commerce.ts`).
  - In `checkout/service.ts`, each line with `campaign` gets one `order_adjustments` row: kind `discount`, code = campaign code uppercased, label `Campaign <name>`, amount (baseUnit−unit)×qty, `source_snapshot {type:"campaign",ruleId,version,code}`. Coupon rows get `source_snapshot.type="code"`.
  - Tests in `campaigns-quote.test.mjs`:
    - `campaign lowers unit and order records adjustment`: 5% on 200 000 → unit 190 000, adjustment 10 000 code `SPRING5`
    - `two campaigns do not stack, larger wins`
    - `campaign ended after quote → QUOTE_STALE at checkout`
    - every existing `quotes-promotions` test still passes, except "nonstackable coupon skips marked-down lines", which is rewritten per T3.3
- [x] **T3.3 Code rules: combine tick box and the tenge comparison.**
  - **Ticked** (stackable): the code applies to covered lines at the campaign price, and minimum spend and % use that price.
  - **Unticked:** covered lines are repriced at base. `codeDiscount` = % or fixed of the covered base subtotal (capped), and minimum spend uses the covered base subtotal. `campaignOnCovered` = sum of markdown×qty on covered lines.
    - If `codeDiscount <= campaignOnCovered`, fail with `COUPON_NOT_BETTER` 409 and details `{currentDiscountMinor: campaignOnCovered, codeDiscountMinor: codeDiscount}`.
    - Otherwise covered lines drop the campaign (`unit=baseUnit`, `campaign=null`) and get the code discount.
  - Add an optional `details?: Record<string,string>` to `AuthFailure` (4th arg stays retryAfter; add a 5th), and have `authErrorResponse` include `error.details` when set.
  - Tests:
    - `5% campaign 10 000 ₸ vs 20 000 ₸ fixed code → code wins`: total = base − 20 000; no campaign adjustment on that line
    - `5% campaign 10 000 ₸ vs 8 000 ₸ code → COUPON_NOT_BETTER with details 10000/8000`
    - `partial coverage`: line X (campaign, covered), line Y (campaign, not covered) → Y keeps its campaign, totals reconcile
    - `ticked code stacks on campaign price`
- [x] **T3.4 Restricted codes.** A `customer_restricted` code checks membership:
  - no `cart.userId` → `COUPON_SIGN_IN_REQUIRED`
  - `!isPromotionCustomer` → `COUPON_NOT_FOR_ACCOUNT` 409 "This promo code is not available for your account"

  Product links: promotion `scope='variants'` matches `promotion_variants` OR `promotion_products`. `scope='categories'` uses the expanded descendants (reuse the expansion helper from campaigns.ts). Tests in `tests/integration/promo-targeting.test.mjs`: guest refused; non-member refused; member via customer accepted; member via group accepted; the restriction is re-checked on revalidation (membership removed between quote and checkout → refused); category and whole-product scope.
- [x] **T3.5 Run** `npm run test:unit && npm run test:integration` → all pass, then commit.

### M5 — Storefront prices (wave 4, parallel with M6)
- [x] **T5.1 Catalog read service.** In `src/server/catalog/service.ts`, load campaigns once per request (`loadActiveCampaigns`) and, in `price()`, apply `bestCampaign` to each variant's offer:
  - `selling` = base − off
  - `compareAt` = max(base, stored compare_at)
  - new optional `PriceDTO.campaign {code,name,kind,percentBps|null,savingMinor}`
  - listing sort/filter by price stays on the base amount (documented gap)

  Test (extend `tests/integration/catalog-offers.test.mjs`): with an active campaign, the product detail selling price equals the `priceCart` unit for the same variant; after the campaign ends, it's back to base. The Merchant feed then emits `g:sale_price` automatically (assert one feed item in `tests/integration` or a unit test on `merchant-feed.ts`).
- [x] **T5.2 Badge and strike-through.** In `src/components/ui/price.tsx` (used by ProductTop, ProductCard, accessories, compare), when `campaign` is set, show the struck base price and a badge "−5%" (percentage) or "Save 10 000 ₸" (fixed), with background #6DCFF6 and black text. Text comes from `messages/{en,ru,kk}.json` (`price.campaignSave`, `price.campaignPercent`). Pages are already `force-dynamic`, so start and end show on the next request.
- [x] **T5.3 Customer order page + checkout summary.** Show one "Discount <CODE> −N ₸" line per code: from `order_adjustments` on the order page, and from `quote.campaigns` + coupon on checkout. Verify visually in M7's smoke.
- [x] **T5.4 Commit.**

### M6 — Admin server (wave 4, parallel with M5)
- [x] **T6.1 Campaigns admin.** `src/server/pricing/campaigns-admin.ts` + route `/api/admin/discounts/campaigns`, shaped like `promotions-admin.ts`. DTO fields:
  - `id, version, name, code, type, value, scope "all"|"categories"|"products"`
  - `categoryIds, productIds, variantIds`
  - `startDate, expiresAt, status active|disabled|expired, usageCount` (number of orders with an adjustment of that code)

  Delete archives the campaign. Tests `tests/integration/campaigns-admin.test.mjs`: create, version conflict, a duplicate code refused (also against existing promo codes, so report codes stay unique), archive.
- [x] **T6.2 Promo codes admin.** Extend `promotions-admin.ts`:
  - `applyType` gains `categories` (remove the refusal) and `products` (`productIds` + `variantIds`; `targetSkus` stays accepted for old clients)
  - `customerIds`, `groupIds` → `customer_restricted = (customerIds.length + groupIds.length > 0)`
  - `isStackable` is the "Can be combined" tick box
  - the code must not equal a campaign code

  Update `tests/integration/promotions-admin.test.mjs` (category save now succeeds; the restriction round-trips).
- [x] **T6.3 Targets.** `src/server/pricing/discount-targets.ts` + route `/api/admin/discounts/targets`:
  - `GET` → `{categories:[{id,name,parentId,kind}], products:[{id,name,productCode,variants:[{id,sku,name}]}]}`
  - non-archived only, categories ordered by position, products by name, variants by SKU
- [x] **T6.4 Report.** `src/server/pricing/discount-report.ts` + route `/api/admin/discounts/report?from&to&realOnly=0|1`. Rows `{code, name, type:"campaign"|"code", orders, items, revenueMinor, discountMinor}` from `order_adjustments` kind `discount`, joined to orders `order_status <> 'cancelled'`; `realOnly=1` means `payment_mode IN ('live','sandbox')`. Sorted by items sold. Test `tests/integration/discount-report.test.mjs`: the sums equal the adjustments; a cancelled order is excluded; realOnly drops demo.
- [x] **T6.5 Run** `npm run test:integration` → pass, then commit.

### M7 — Admin + checkout UI (wave 5)
- [x] **T7.1 `src/components/admin/discounts/TargetPicker.tsx`** (props `{value:{scope, categoryIds, productIds, variantIds}, onChange}`, data from `/targets`):
  - scope radios: Entire catalogue | Categories | Products & SKUs
  - Categories: three collapsible trees (Catalogue / Accessories & sensors / Series & groups) with checkboxes; a parent tick shows its children as included (disabled-checked)
  - Products: a search box; each product row has a "whole product" checkbox and a count "3 of 12 SKUs" and expands to its SKUs with checkboxes. Ticking the whole product clears its single-SKU ticks.
  - Also reused for the group rule "bought product".
- [x] **T7.2 `CustomerPicker.tsx`:** search customers (name/phone, `/api/admin/customer-groups?search=`) and tick them, plus tick groups; selected chips.
- [x] **T7.3 Discounts screen tabs:** `DiscountsScreen.tsx` gets tabs Promo codes | Automatic discounts | Report.
  - **Promo codes:** existing form + TargetPicker + "Can be combined with other discounts" checkbox + "Only for chosen customers" → CustomerPicker.
  - **Automatic discounts:** new `CampaignsPanel.tsx` list + form (name, code, %/fixed, TargetPicker, dates, status).
  - **Report:** new `CampaignReport.tsx` table, date range, "Real payments only" toggle.
- [x] **T7.4 Clients ▸ Groups:** a tab in `ClientsScreen.tsx` → new `GroupsPanel.tsx`: list with member counts; the form has name, kind (Automatic/Manual) and rules (min spent ₸, min items, bought products via TargetPicker products mode, last N days); members list with source (rule/manual); add by search; remove for manual members.
- [x] **T7.5 Checkout: keep the better code.**
  - In `src/lib/checkout-client.ts`, add `pickBetterQuote(current, candidate): "candidate"|"current"`, which compares `total.amountMinor` (BigInt). Unit test it in `tests/unit/checkout-better-code.test.mjs`.
  - `CheckoutPanel.tsx`: applying a new code while one is applied quotes with the new code. If it is not cheaper, keep the old code and show `checkout.codeNotBetter` with both savings.
  - `COUPON_NOT_BETTER` and `COUPON_NOT_FOR_ACCOUNT` get EN/RU/KK messages; NOT_BETTER uses `details`.
  - Add both codes to the REQUOTE set only if needed (they are final for that code).
- [x] **T7.6 Smoke block `discounts`.**
  - **Admin:** create campaign SPRING5 5% on product P (whole product) and a code CODE20 fixed 20 000 ₸, unticked, restricted to the smoke customer.
  - **Storefront:** P's page shows the struck base price and the "−5%" badge.
  - **Checkout as that customer:** without the code the summary shows "Discount SPRING5"; with CODE20 SPRING5 disappears and the total = base − 20 000; the placed order page shows CODE20.
  - **Report:** CODE20 = 1 order.
  - **Guest:** CODE20 → the sign-in message.

  Verify: `CMS_SMOKE_ONLY=discounts npm run test:cms-ui` → passed.
- [x] **T7.7 Commit.**

## 6. Verification
- `npx tsc --noEmit` (run `npx next typegen` first in a fresh worktree) → 0 errors
- `npm run test:unit` → all pass
- `npm run test:integration` → all pass (baseline on d5cf2f7 recorded before wave 1)
- `npm run test:legacy` and `npm run check:boundaries` → pass
- `npx next build --webpack` → success
- `npm run test:cms-ui` full (with `CMS_TEST_CHROME=/home/nick/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome CMS_TEST_CHROME_NO_SANDBOX=1 CMS_TEST_BUNDLER=webpack`) → "Browser smoke passed"; screenshots of the Groups view, TargetPicker, product page badge and Report saved under the scratchpad
- Staging rehearsal: restore a fresh prod dump into grmn-staging, migrate 35→36, re-run (no-op), start the new image and repeat the T7.6 flow by hand; then start the old image d5f53e6 on the migrated DB and load the home, product and checkout pages → 200
- Review: `code-reviewer` on the branch diff (focus on pricing and checkout), findings fixed or listed

## 7. Rollback
- Everything is on branch `discounts-photos-groups`; beta5 and live are untouched until the owner says "deploy".
- Migration 0034 is additive. The old image (d5f53e6) ignores the new tables and columns. **Caveat (final review I4):** on the old image restricted codes are open to everyone, category codes don't reach subcategories, whole-product links reach nothing, and editing such a code in the old Discounts screen widens it to all products. Before a rollback run:
  `UPDATE promotions SET status='draft',version=version+1 WHERE status='active' AND (customer_restricted OR scope='categories' OR EXISTS(SELECT 1 FROM promotion_products x WHERE x.promotion_id=promotions.id));` and don't edit codes under the old image. Automatic campaigns: the old image applies them (no badge, no order record; whole-product-only campaigns reach nothing).
- Deploy rollback = `switch-version.sh d5f53e6` after the step above; the pre-deploy dump is taken as usual.
- A failed wave: `git reset` to the last task commit on this branch only; the main checkout's dirty plan file and other worktrees are never touched.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-11-27: plan approved; owner: "Deploy but use different skills during work" → execute all waves with the mapped skills/agents and deploy after verification.
- 2026-11-27: requirement approved (Q1 OK, Q2 OK + picker shows accessory/sensor and series categories).
- 2026-11-27: approach A chosen (build on existing promotions + price_adjustment_rules engine).

## Result
**Delivered (live 2026-11-27 09:39 CET as grmn:90fe784 / grmn-ops:90fe784, branch `discounts-photos-groups`, not pushed):**
- D1 variant photos: Upload from PC in the variant photo panel; Photos ▸ Groups view.
- D2 automatic discounts (Admin ▸ Discounts ▸ Automatic discounts): campaign price + struck base + cyan badge on product page, cards, compare, accessories, cart, wishlist, checkout, JSON-LD, Google feed sale_price; orders record the campaign code.
- D3 promo codes: categories (subcategories included), whole products / single SKUs, chosen customers and groups, "Can be combined" tick box with the tenge comparison; the better code is kept at checkout; EN/RU/KK messages.
- D4 grouped target picker (Catalogue / Accessories & sensors / Series & groups; products with SKUs).
- D5 Admin ▸ Clients ▸ Groups: automatic (spent, items, products, last N days; real `live` payments only) + manual members.
- D6 Admin ▸ Discounts ▸ Report: orders, items, revenue, discount per code; "Real payments only".

**Checks run on the deployed commit 90fe784:** tsc 0 errors; unit 753/753; legacy 337/337; integration 725/725; check:boundaries pass; `next build --webpack` pass (300b985; 90fe784 also built as the release image). Full browser smoke: every block up to the dashboard passed, then "The categories page did not load" (a timeout late in the long run); every remaining block then passed alone: categories, orders, homepage-archive, variant-delete, traffic, discounts-admin, plus variant-photos and discounts earlier. Reviews: code-reviewer (fable) → 4 Important fixed RED→GREEN; payments-billing-engineer verifier (post-deploy) → money path verified; 1 Important left as an owner decision (shipping threshold vs discount-amount comparison, ≤1 500 ₸), 3 minors deferred. Not run: database-optimizer, ux-architect, evidence-collector (covered by schema tests, staging rehearsal, reviewed screenshots and smoke). Staging rehearsal on a fresh prod copy: migrate 36→37 twice (no-op), grants ok, −5% campaign shown on a real product page and removed when archived; old image d5f53e6 on the migrated DB: home/product/category/cart 200, admin 307, no errors. Prod after deploy: /ru 200, product 200, category 200, feed 200, cart 200, /admin 307, new admin API 401 unauthenticated, health ok (invariants 12/12). Deploy note: compose run from the worktree recreated db once (09:38) and the 5-min cron (main repo) recreated it back (09:40), a few seconds each; app/worker/proxy were then re-created from /home/nick/GRMN (09:42) so prod no longer depends on the worktree.

**Found in rehearsal and fixed:** `sandbox` (public demo purchase) was counted as a real payment in groups and the report filter.

**Gaps / deferred:** listing sort/filter use base price; Google feed cached up to 1 h; cart/checkout item rows show campaign unit price while Subtotal shows base goods; minors in the ledger (100 % campaigns allowed, archived campaign revivable through the API, empty rule arrays via API, etc.). Category discounts reach only products filed in categories (owner Q2).

**Rollback:** `UPDATE promotions SET status='draft',version=version+1 WHERE status='active' AND (customer_restricted OR scope='categories' OR EXISTS(SELECT 1 FROM promotion_products x WHERE x.promotion_id=promotions.id));` then `/home/nick/grmn-production/switch-version.sh d5f53e6`. Dump `/home/nick/grmn-production/predeploy-discounts-d5f53e6.dump` (09:38), env backup `production.env.bak-d5f53e6-pre-discounts`.

## Handoff
Live on prod as 90fe784 (branch discounts-photos-groups in /home/nick/worktrees/grmn-discounts-photos, local only — not pushed, not merged into beta5; fast-forward beta5 when the owner OKs a push). Migration 0034 applied (37). Staging (grmn-staging) holds a 2026-11-27 prod copy migrated to 0034, env on 90fe784, stopped. Rollback steps in Result. Deferred minors and all rulings are in .superpowers/sdd/2026-11-27-variant-photos-discounts-groups-xl/progress.md (git-ignored) and summarised above.
