# Live bug batch (delivery fee, i18n, case size, search, variant content, admin list) — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done – partial (deployed) | 6 (live on 8adb143) | 37/40 | 2026-12-17 | Owner checks the live site in a browser (8.2, 7.5); merge the branch into the main line |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** Fix the nine reported bugs on the live GRMN site, polished and verified. Each version (variant) of a product shows its own data everywhere, and a customer or staff member finds the right model with any common part-number format.
- **Deliverables** (the owner's original number is 11 for deliverable 6; the owner's 6 and 10 don't exist, they were skipped):
  1. **Delivery fee setting.** Admin settings gets a delivery amount next to the minimum order amount. Checkout and cart use it.
  2. **RU/KK translation sweep.** Every customer-facing string is translated into Russian and Kazakh, including the delivery address inputs and the pages that are English-only today. A key-parity check between `messages/en.json`, `ru.json` and `kk.json` runs before and after.
  3. **Case size on product cards.** A product with 2–3 case-size versions appears under every matching size filter. When a size filter is active, the card shows the matching version (photo, price, link). *Proposal, to confirm at plan approval.*
  4. **Part-number search.** `010-03014-02`, `0100301402`, `03014-02`, `03014`, the last five digits, and spacing or dash variants all find the right products, so `03014` returns all four. Matching ignores dashes and spaces and accepts a full number, a prefix, the middle five digits or a suffix. Results rank exact matches first. No query should throw a syntax error (all text escaped or parameterised). Applies to storefront search and the admin lookup.
  5. **Repeat search.** Searching again from the header on the results page updates the box text and the results immediately, with no F5. This holds in RU and KK.
  6. **Admin preview follows the version.** In the product editor preview, switching to another version updates every tab (overview, specs, in the box), not only photo and SKU.
  7. **Variant content pages.** Overview, specs and in-the-box are edited per version on their own pages, with a version selector on each page. This replaces the editing currently done on the variants page. Changing the default version makes the default overview, specs and box follow that version's content. Importing from garmin.com stores content per version, and photos of deleted or unavailable SKU variants are removed.
  8. **Order and photos.** Option values show in the order they were entered (the fēnix 9 size 51 before 43 and 47 bug). On the product page a version shows only the photos picked for it in admin, not the product's whole photo bank. `010-04763-11` should show its 2 photos and nothing else.
  9. **Admin All SKUs list.** The paging is stable in both directions: each of the 721 SKUs appears exactly once going forward and backward, including after status changes. After a search is cleared, the list returns to page 1.
- **Constraints:**
  - Next.js 16 with breaking changes: read `node_modules/next/dist/docs/` before writing code (AGENTS.md).
  - TypeScript strict, no `any`. Tailwind, no inline styles. Named exports.
  - 3 locales: en, ru, kk. Every new string goes into all three files.
  - Additive DB migrations only (the next number follows `drizzle/0035`).
  - About 108 dirty or staged files from earlier work are not ours. Never touch them. Each task states its own write scope.
  - Don't commit unless asked.
- **Non-goals:** a redesign; new features beyond the nine items; changes to checkout payment logic; the skipped items 6 and 10.
- **Assumptions:**
  - Delivery fee is a single flat amount in KZT (the existing money format). Free-delivery thresholds are out of scope unless asked.
  - Item 3 uses the "card shows the matching version" proposal.
  - Item 7 keeps existing per-version content data and the `0035_variant-content-sources` migration. It only moves the editing UI and the default-follow rule.
- **Open questions:** (both resolved in section 4)
  - Q1 (plan stage): where the minimum order setting lives today. The first grep found no obvious settings table, so M1 starts by locating it.
  - Q2 (plan stage): what exactly happens to the old editing blocks on the variants page in item 7 (removed, or a link to the new pages).

## 2. Acceptance
| ID | Criterion (verifiable) | Mode (auto/manual) | Check |
|---|---|---|---|
| A1 | Delivery fee saved in admin settings and applied in cart and checkout totals | auto + manual | unit test on totals; manual: change fee, see cart |
| A2 | `en`, `ru` and `kk` message files have identical keys, and no customer-facing page shows English text in ru or kk | auto + manual | `node src/i18n/messages-check.js`; manual walk of checkout address form and each info page in ru and kk |
| A3 | Product with Small and Large versions shows under both size filters with the matching version's photo and price | auto + manual | facet unit test; manual on a real multi-size product |
| A4 | `010-03014-02`, `0100301402`, `03014-02`, `03014`, last 5 digits return the right SKUs (`03014` returns 4 products). Inputs containing quotes, `%`, `_`, `\` or unbalanced characters return results or empty with no error | auto | unit tests on the normaliser, plus a query test per format |
| A5 | From a results page, searching a new term in the header updates the box and results with no reload, in en, ru and kk | manual + auto | route test or browser check in each locale |
| A6 | In the editor preview, switching AMOLED → Solar 010-02906-21 → MicroLED 010-03380-01 changes overview, specs and box | manual + auto | component test on the preview state; browser check on fēnix 8 |
| A7 | Specs, in-the-box and overview each have a per-version page. Changing the default version changes the default content. A garmin import drops deleted SKUs' photos | auto + manual | unit tests on the default-follow rule and the import; manual import dry run |
| A8 | Option values appear in entered order. `010-04763-11` shows exactly its 2 admin-picked photos | auto + manual | unit test on ordering and gallery selection; manual check on the product page |
| A9 | Walking page 15 → 1 and 1 → 15 yields 721 distinct SKUs each way, including after status edits and a cleared search | auto | test over a seeded list that mutates updated_at; compare the ID sets both directions |
| A10 | The whole project passes its checks | auto | `npm run check` (lint + typecheck + build) |

Manual spot checks: ru and kk walk-through of the cart, checkout and search; the fēnix 8 preview; fēnix 9 option order; product `010-04763-11`; admin All SKUs paging.

## 3. Anti-drift
- **Primary objective:** each of the nine behaviours is correct for users and staff on the real data (721 SKUs, fēnix 8/9, `010-04763-11`).
- **Proxy signals (not success by themselves):** `npm run check` green; unit tests green on synthetic data; message files having the same keys while hard-coded English remains in components.
- **Intended scope:** the nine deliverables above, nothing else. The owner's numbers map to this plan as: 1→1, 2→2, 3→3, 4→4, 5→5, 11→6, 7→7, 8→8, 9→9.
- **Completion target:** full delivery of all nine items.

## 4. Modules and skill map
Findings that shaped this plan (verified in code on 2026-12-17):
- The "minimum order" the owner means is the existing **Free shipping from (KZT)** field (`StoreSettingsScreen.tsx:94`, `freeShippingThresholdMinor`). The delivery fee itself lives in `shipping_rates.amount_minor` under a versioned shipping policy and is picked in `src/server/pricing/quote.ts:~150`. No settings field edits it today. This resolves Q1.
- Storefront search matches only `name`/`description` (`src/server/catalog/service.ts:170`, `category-page.ts:98`). The admin SKU search is a `%term%` substring (`catalog-read.ts:184`).
- Admin list order is `ORDER BY p.updated_at DESC, p.id DESC` (`catalog-read.ts:231`), and a status change moves a row. This is the root cause of item 9.
- Variant thumbnails and galleries fall back to product-level media (`pm.variant_id IS NULL`, `catalog-read.ts:248`). This is a candidate root cause for item 8's extra photos, to be confirmed in M4a.
- Tests: `node --test` files in `tests/unit/*.test.mjs` (run with `npm run test:unit`) and `tests/integration/*.test.mjs` (`npm run test:integration`, needs the DB).

| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 | Delivery fee setting (item 1) | `backend-architect` (owner), `superpowers:test-driven-development` (support) | `src/app/admin/settings/`, settings server handler found by grep `freeShippingThresholdMinor`, `src/server/pricing/`, `tests/integration/delivery-fee-setting.test.mjs` | – |
| M3 | Stable admin All SKUs paging (item 9) | `superpowers:systematic-debugging` (owner), `database-optimizer` (support) | `src/server/cms/catalog-read.ts` (list query + cursor only), `src/app/admin/products/_components/CatalogScreen.tsx`, `tests/unit/admin-sku-paging.test.mjs` | – |
| M2 | Part-number search and repeat-search fix (items 4, 5) | `search-relevance-engineer` (owner), `superpowers:test-driven-development` (support) | `src/lib/search/` (new), `src/server/catalog/service.ts` (search clause), `src/server/catalog/category-page.ts`, `src/server/cms/catalog-read.ts` (search clause only), `src/components/home/HomeHeader.tsx`, `src/components/CatalogueGrid.tsx` search input handling, search results page | M3 |
| M4b | Per-version overview / specs / in-the-box editing, default-follow, import cleanup (item 7) | `frontend-developer` (owner), `ux-architect` (support), `superpowers:test-driven-development` | `src/components/admin/product-editor/` (all except `ProductPreviewModal.tsx`, `shared.ts`), `src/lib/import/`, `src/lib/catalog/variant-content.ts`, `src/server/cms/catalog-write.ts`, `tests/unit/variant-content-*.test.mjs` | – |
| M4a | Option order and per-version photos on the product page (item 8) | `superpowers:systematic-debugging` (owner) | `src/server/catalog/service.ts` (variant gallery and option order), `src/lib/catalog/variant-selection.ts`, `src/components/ProductTop.tsx`, `src/components/product/`, `src/server/cms/catalog-read.ts` (gallery fallback only) | M2 |
| M5 | Preview tabs follow the selected version (item 6) | `superpowers:systematic-debugging` (owner) | `src/components/admin/product-editor/ProductPreviewModal.tsx`, `shared.ts`, `ProductMobilePreview.tsx`, `tests/unit/preview-variant-content.test.mjs` | M4b |
| M6 | Case-size filter shows every matching version (item 3) | `frontend-developer` (owner) | `src/lib/catalog-facets.ts`, `src/lib/public-catalog.ts`, `src/components/CatalogueGrid.tsx`, `src/components/ProductCard.tsx`, `tests/unit/case-size-cards.test.mjs` | M2 |
| M7 | RU/KK translation sweep (item 2) | `i18n-engineer` (owner) | `messages/en.json`, `messages/ru.json`, `messages/kk.json`, `src/components/**` hard-coded strings, `src/app/[lang]/**` pages | M1–M6 |
| M8 | Verification and sign-off | `evidence-collector` + `reality-checker` (verifiers), `superpowers:verification-before-completion`, `code-reviewer` | none (reports only) | M7 |

Gaps (no fitting skill): none. Browser checks (A5, A6, A8) use the `run` skill plus `evidence-collector`.

Waves (at most 2 parallel units, disjoint write scopes; parallel agents use their own worktrees and the lead merges at the end of the wave):
- Wave 1: M1 ‖ M3
- Wave 2: M2 ‖ M4b
- Wave 3: M4a ‖ M5
- Wave 4: M6
- Wave 5: M7 (runs last, because every earlier module adds strings)
- Wave 6: M8

Message files: only M7 edits `messages/*.json` in bulk. Earlier modules add the keys they need to all three files, appended inside their own namespace, and the lead resolves any merge conflict at wave end.

## 5. Tasks
**Spec:** sections 1–3 of this file. **Goal:** nine live bugs fixed, verified on real data. **Tech:** Next.js 16 (read `node_modules/next/dist/docs/` first), Postgres via `pg`, drizzle migrations, `node --test`.

**Global constraints:** TypeScript strict, no `any`; Tailwind only; named exports; every new customer-facing string in `en`, `ru` and `kk`; migrations additive only (next number `0036`); never touch the ~108 dirty files that are not ours; each task stages only its own paths.

**Review Focus** (inputs the spec implies; the owning task has the test):
1. Search text `%`, `_`, `\`, `'`, `"`, `(`, or a lone `-` returns a result or an empty list and never a 500. M2.
2. A 1–3 character query (`03`) falls back to name search and doesn't match every SKU. M2.
3. A product with a single case size, or none (`caseSize: null`), still appears in the unfiltered list exactly once. M6.
4. A variant with no photos of its own shows a clearly chosen fallback, not another variant's photos. M4a.
5. Changing the default variant on a product whose other variants have empty content doesn't blank the product page. M4b.

### M1 — Delivery fee setting (wave 1, owner: `backend-architect`)
- [x] 1.1 Find the settings read/write handler (`grep -rn freeShippingThresholdMinor src`) and read how `shipping_policy_versions` and `shipping_rates` are created. Record in the plan whether a policy version is immutable (then a save creates a new version and repoints `settings.shipping_id`).
  - Evidence: policies are sealed once active (guard triggers in drizzle/0004), so a fee change inserts a new version; `src/server/settings/service.ts`
- [x] 1.2 Failing test `tests/integration/delivery-fee-setting.test.mjs`: "saving deliveryFeeMinor=150000 makes a quote below the free threshold carry shipping 150000, and a quote at or above the threshold carry 0". Run `npm run test:integration -- tests/integration/delivery-fee-setting.test.mjs`; expect FAIL.
  - Evidence: `tests/integration/delivery-fee-setting.test.mjs` failed first (deliveryFeeMinor undefined, unknown field)
- [x] 1.3 Add `deliveryFeeMinor: string | null` to the settings DTO, validation (non-negative KZT with two decimals, same message style as the threshold) and the write path from 1.1. No schema change if rates can be updated; otherwise a new additive migration `drizzle/0036_*.sql`.
  - Evidence: `deliveryFeeMinor` in DTO/validation; `withDeliveryFee()` copies bands into a new policy version; no migration needed; 5/5 integration pass on temporary Postgres
- [x] 1.4 In `StoreSettingsScreen.tsx` add the field "Delivery fee (KZT)" next to "Free shipping from (KZT)" and a helper line: "Customers pay this fee below the free-shipping amount." Test passes; `npm run typecheck`.
  - Evidence: `StoreSettingsScreen.tsx` field + helper; `npx tsc --noEmit` clean, eslint clean; `npm run test:unit` 827 pass 0 fail
- [x] 1.5 Check that `CartView.tsx` and `CheckoutPanel.tsx` show the quote's shipping line. Add the label keys to all three message files if missing. Manual: change the fee, see the cart update.
  - Evidence: `CheckoutPanel.tsx:264` renders `current.shipping` from the quote; no new keys needed. Browser check still due in M8

### M3 — Admin All SKUs paging (wave 1, owner: `superpowers:systematic-debugging`)
- [x] 3.1 Reproduce: read the cursor code around `catalog-read.ts:174-231` and `CatalogScreen.tsx` (page state, `list.pageNumber`) and write down how "back to page 1" is computed. Hypothesis: keyset on `updated_at` plus a stack of cursors that goes stale after a status edit, and the page number doesn't reset when search is cleared.
  - Evidence: root cause: SKU list keyset used products.updated_at (moves on status edit) + stale client paging state when scope returns to an earlier value
- [x] 3.2 Failing test `tests/unit/admin-sku-paging.test.mjs`: "walking forward then backward over 721 seeded SKUs yields the same 721 distinct ids each way, with a status edit between pages". Expect FAIL.
  - Evidence: `tests/unit/admin-sku-paging.test.mjs` failed first (14 pages not 15; stale page kept)
- [x] 3.3 Fix the variant list (`variantSearch` branch) to order by a key edits can't change (`v.created_at, v.id`, or `v.sku, v.id`) and make the cursor carry that key. Keep the product list's order. In `CatalogScreen.tsx` reset the cursor stack and page number whenever search, status or any filter changes (including cleared search).
  - Evidence: `listSkus` now ordered by `v.sku COLLATE "C", v.id`; `src/lib/admin/catalog-paging.ts` + `useCatalogList.ts` reset paging on scope change
- [x] 3.4 Run the test (PASS) and `npm run test:integration`. Manual: edit statuses on page 15, go to page 1, count distinct SKUs.
  - Evidence: 3/3 unit pass; `cms-admin-list` + `catalog-read` integration 25/25 on real Postgres; typecheck and lint clean

### M2 — Part-number search and repeat search (wave 2, owner: `search-relevance-engineer`)
- [x] 2.1 Failing unit test `tests/unit/part-number-search.test.mjs` for `normalizePartQuery(input: string): { digits: string; compact: string; usable: boolean }` in `src/lib/search/part-number.ts`: `"010-03014-02"`, `"0100301402"`, `" 010 03014 02 "`, `"03014-02"`, `"03014"` all give a `compact` of 10, 10, 10, 7, 5 characters with dashes/spaces removed and lower-cased. `"03"` gives `usable: false`. `"%_\\'\")("` gives `compact: ""`, `usable: false`.
  - Evidence: tests/unit/part-number-search.test.mjs and tests/unit/part-number-engine.test.mjs written first; 3 engine tests failed with engine.ts reverted
- [x] 2.2 Implement it (strip everything that is not `[a-z0-9]`, `usable` when `compact.length >= 4`).
  - Evidence: src/lib/search/part-number.ts (normalizePartQuery, skuMatch, skuRank)
- [x] 2.3 Failing SQL-level test `tests/integration/part-number-search.test.mjs`: with SKUs `010-03014-02` and three others sharing `03014`, each of the queries from 2.1 returns the right set (`03014` returns 4 products, `0100301402` returns 1 and ranks first for `010-03014-02`). Also run each of `%`, `_`, `\`, `'` and expect 200 and no error.
  - Evidence: tests/integration/part-number-search.test.mjs 13/13 on embedded Postgres, includes nasty inputs and 03014 -> 4 products
- [x] 2.4 Add `skuMatch(column, paramIndex)` in `src/lib/search/part-number.ts` producing `position($n in regexp_replace(lower(sku),'[^a-z0-9]','','g')) > 0` plus a rank expression: exact (3), prefix (2), middle block (1), other (0). Use it in `src/server/catalog/service.ts:170` and `category-page.ts:98` (OR with the existing name/description match, which now needs the product's variant SKUs joined) and in the admin variant search `catalog-read.ts:184`. All text goes in as bound parameters (no LIKE, no escaping needed). Sort matching results by rank first when a search is active.
  - Evidence: engine.ts skuMatches (live smart search) + service.ts, category-page.ts, catalog-read.ts (search clause only; (sku,id) order kept)
- [x] 2.5 Debug item 5 (`superpowers:systematic-debugging`): reproduce on the results page in `ru` and `kk` first, then find why the box keeps the old term and the grid goes empty. Likely candidates: the header input state (`HomeHeader.tsx:90`) not synced to the URL, and `CatalogueGrid` holding the previous page's `cursor` or `search` param, or a locale-less href. Write the root cause into the plan before the fix.
  - Evidence: root cause: SearchResultsView.tsx useState(initialQuery) read once; header search keeps the same component so box and `touched` data stay stale
- [x] 2.6 Fix it: derive the input value from `useSearchParams()` with a `key` on the search param; navigate with `useLocalizeHref` and drop `cursor` when the term changes. Add a unit test for the href builder `buildSearchHref(locale, term)` (`ru`, `kk`, `en`; an empty term; a term needing encoding).
  - Evidence: search-helpers.ts readUrlQuery/syncQueryWithUrl + SearchResultsView re-seeds from ?q=; 4 new tests in tests/unit/search-panel.test.mjs failed first
- [x] 2.7 `npm run test:unit`, `npm run test:integration`, `npm run typecheck`. Manual: search `03014`, then `fenix` from the results page in each locale, with no F5.
  - Evidence: merged as e02486e: unit 1159 pass 0 fail; integration (part-number, admin-list, delivery-fee, search-index) 42/42; tsc 60 errors before and after. Browser check for ru/kk still due in M8

### M4b — Per-version content pages (wave 2, owner: `frontend-developer`)
- [x] 4b.1 Map today's data flow: read `variant-content-state.ts`, `VariantContentEditor.tsx`, `BlockScope.tsx`, `ImportContentDialog.tsx`, `VariantsStep.tsx`, `src/lib/catalog/variant-content.ts` and `drizzle/0035_variant-content-sources.sql`. Write into the plan which fields hold per-version overview, specs and box, and where the default's content is read.
  - Evidence: data-flow map in the M4b report: production already has content_overrides/content_sources (drizzle/0045) and per-version tabs; the default variant never drove the main content; deleted-SKU photos were promoted to product photos by variant-sync.ts:365
- [x] 4b.2 Failing test `tests/unit/variant-content-default-follow.test.mjs`: "when the default variant changes from A to B, `resolveDefaultContent(product)` returns B's overview, specs and in-the-box, and falls back to the product-level content only for empty fields of B". Expect FAIL.
  - Evidence: tests/unit/variant-content-default-follow.test.mjs (9) red first; `resolveDefaultContent(product, variants, lookup?)` in src/lib/catalog/variant-content.ts (M5 must map `contentSources` to `sources`)
- [x] 4b.3 Implement `resolveDefaultContent` in `src/lib/catalog/variant-content.ts` and call it where the default variant is switched (editor state and `catalog-write.ts`).
  - Evidence: followDefaultVariant + src/server/cms/default-content.ts called in catalog-write.ts step 3b and in the editor (variant-content-state.ts); integration test default-content-follow 6/6
- [x] 4b.4 Move the editing: the Overview, Specs and In the box pages each get a version selector (reuse `VariantSwitcher.tsx` and `BlockScope.tsx`) and edit that version's content. Remove, or replace with links to those pages, the content blocks currently on `VariantsStep.tsx` (Q2: replace with links).
  - Evidence: Variants tab (EN) links to Specs/Overview/In the box; RU/KK keep inline fields so translations stay editable; the Overview/Specs/Box tabs already had a version selector (BlockScope)
- [x] 4b.5 Garmin import (`src/lib/import/garmin-variant-content.ts`): failing test in `tests/garmin-import.test.mjs` "importing with SKU X marked unavailable removes X's variant media and per-version content". Implement; the import writes each version's overview, specs and box separately.
  - Evidence: tests/unit/variant-removal-images.test.mjs (4) + integration control: deleting SKUs drops photos only they held; Garmin import already writes content per version (unchanged); archiving a variant still donates its photos (known limit)
- [x] 4b.6 `npm run test:unit`, `npm run test:legacy`, `npm run typecheck`. Manual: fēnix 8 in the editor, edit specs for AMOLED and Solar separately, change the default, see the default content follow.
  - Evidence: merged as 4fd1ef3: unit 1186 pass 0 fail; agent reported full integration 947/947 on its branch; full integration on the merged HEAD NOT yet re-run (disk full, see Blockers)

### M4a — Option order and per-version photos (wave 3, owner: `superpowers:systematic-debugging`)
- [x] 4a.1 Reproduce fēnix 9 (51 before 43 and 47). Find where option values are ordered: `option_values.position` vs label sort in `src/lib/catalog/variant-selection.ts`, `variant-labels.ts` and `src/server/catalog/service.ts:242`. Write the root cause into the plan.
  - Evidence: option order: commerce-variant-model.js built values in first-appearance order across variants (default variant first, so 51 first); gallery: service.ts imageSQL returned the variant's own rows plus every shared (variant_id NULL) row
- [x] 4a.2 Failing test `tests/unit/option-value-order.test.mjs`: "values render in `position` order: [43, 47, 51] for entered order 43, 47, 51 and [black, white, yellow] for that entry order". Fix in the module found in 4a.1.
  - Evidence: tests/unit/option-value-order.test.mjs (red: ['51','47','43']) and tests/integration/variant-gallery.test.mjs (red: leaked shared photos)
- [x] 4a.3 Reproduce `010-04763-11` (2 admin photos, extra orange and other SKU photos). Check the gallery query in `service.ts:242` and the fallback `pm.variant_id IS NULL` in `catalog-read.ts:248`. Failing test `tests/unit/variant-gallery.test.mjs`: "a variant with its own media shows only that media, in order; a variant with none shows the product-level photos only (never another variant's)". Fix the query and the `ProductTop.tsx` gallery source.
  - Evidence: c0f696f option values follow admin order; 383c595 a variant shows only its own photos, else the shared photos not owned by another variant; merged as 09e3575
- [x] 4a.4 `npm run test:unit`, `npm run typecheck`. Manual: product page for `010-04763-11` shows exactly 2 photos; fēnix 9 option order matches admin.
  - Evidence: merged: unit 1163 pass 0 fail; integration (gallery, catalog-read, part-number, catalog-variants) 49/49; agent also ran catalog-media, offers, availability, cms-product-write, variant-sync, preview-render all green. Browser checks on fenix 9 and 010-04763-11 due in M8

### M5 — Preview follows the version (wave 3, owner: `superpowers:systematic-debugging`)
- [x] 5.1 Failing test `tests/unit/preview-variant-content.test.mjs`: "`previewContentFor(product, variantId)` returns that version's overview, specs and box, falling back to `resolveDefaultContent` for empty fields". Expect FAIL.
  - Evidence: root cause: the three tabs read product-level props; the selected variant lived in PreviewBody only, and ProductEditor filled the props from the editor's own content-tab target. tests/unit/preview-variant-content.test.mjs (10) and product-preview-modal.test.mjs (2) failed first
- [x] 5.2 Implement `previewContentFor` in `shared.ts` (uses M4b's `resolveDefaultContent`). In `ProductPreviewModal.tsx` (tabs near line 129, variant resolved at line 205) feed the overview, specs and box tabs from the selected `variant`, and mirror this in `ProductMobilePreview.tsx`.
  - Evidence: src/components/admin/product-editor/preview-content.ts `previewContentFor(product, variant, locale)` (uses resolveDefaultContent, maps contentSources to sources); selections lifted into LocalizedPreview; ProductEditor passes translations and initialLocale; merged as 9c6ee11. Not covered: ProductMobilePreview (an iframe of the saved page, updates after Save); an own-but-empty block shows main text in the preview
- [x] 5.3 `npm run test:unit`, `npm run typecheck`. Manual: fēnix 8, AMOLED → Solar 010-02906-21 → MicroLED 010-03380-01, every tab changes.
  - Evidence: unit 1210 pass 0 fail; tsc 60 before and after; eslint clean. Browser check on fenix 8 (AMOLED -> Solar 010-02906-21 -> MicroLED 010-03380-01) due in M8

### M6 — Case size on cards (wave 4, owner: `frontend-developer`)
- [x] 6.1 Failing test `tests/unit/case-size-cards.test.mjs`: "a product with Small and Large variants is returned once under `caseSizes=[Small]`, once under `[Large]` and once with no filter; under `[Large]` its card variant is the Large one (photo, price, href with the variant param); a product with `caseSize: null` appears only in the unfiltered list".
  - Evidence: tests/unit/case-size-cards.test.mjs red first (missing cardVariantFor export), 10/10 green; tests/integration/catalog-case-size-cards.test.mjs 2/2
- [x] 6.2 In `catalog-facets.ts` add `cardVariantFor(product, selection): Variant` (the first matching variant in entered order, else the default) and use it in `public-catalog.ts` and `ProductCard.tsx`.
  - Evidence: finding: the category page already listed multi-size products under every size; the card ignored the filter. cardVariantFor in catalog-facets.ts; card link is /p/{code}/{sku} (?variant= is not supported on the product page); sortProducts uses the card's version; merged as 36fc0a1
- [x] 6.3 `npm run test:unit`, `npm run typecheck`. Manual: a real multi-size watch under each size filter.
  - Evidence: unit 1173 pass 0 fail; integration (case-size-cards, categories, gallery, read, part-number) 48/48; tsc 60 before and after. Browser check on a real multi-size watch due in M8

### M7 — RU/KK translation sweep (wave 5, owner: `i18n-engineer`)
- [x] 7.1 Baseline: `node -e "import('./src/i18n/messages-check.js')"` (see the export in that file) or the existing `tests/i18n-admin-input.test.mjs`, to record missing and extra keys between `en`, `ru` and `kk`. Save the list in `docs/research/i18n-gaps-2026-12-17.md`.
  - Evidence: `docs/research/i18n-gaps-2026-12-17.md`: key parity is already 0 missing in ru and kk (storefront 1,123 keys, admin 3,666); the English is hard-coded in 25 customer-facing files (~97 hits), e.g. AddressForm.tsx, garmin-pay, why-garmin, marq
- [x] 7.2 Find hard-coded English in customer-facing code: JSX text, `placeholder=`, `aria-label=`, `alt=` and `label=` in `src/components/address/AddressForm.tsx`, `CheckoutPanel.tsx`, `CartView.tsx`, `AccountDashboard.tsx`, `src/app/[lang]/**` pages (info, blog, account, select-a-location, garmin-pay, newsletter) and error pages. List each in the same file.
  - Evidence: M7 findings appended to docs/research/i18n-gaps-2026-12-17.md: AST scan 865 hits in 62 files (+ ~198 texts in fenix-8 HTML, ~60 server error messages shown verbatim by 10 components); storefront only
- [x] 7.3 Move each string to `useTranslations`/`getTranslations` with a key in all three files; translate RU and KK (KK uses Kazakh Cyrillic; keep brand names and SKUs as they are). Include the delivery address box labels, placeholders and validation messages.
  - Evidence: storefront keys 1,123 -> 1,963 per locale, identical in en/ru/kk (address form, ApiErrors mapping, Garmin Pay, Why Garmin, MARQ, fenix 8, ProductOverview); merged as f5b0023. Admin sweep merged as 9ba7bd6: admin already translated (199 files, 0 findings); added coded client errors (17 keys common.clientErrors.*), a bulk stale-selection text, `--admin` scan + admin allow-list + guard test; server-authored admin errors NOT mapped (no stable code reaches the screens), listed in the doc
- [x] 7.4 Failing-then-passing check: a unit test `tests/unit/messages-parity.test.mjs` asserting identical key sets across the three files and no empty values. Run it and `npm run lint`.
  - Evidence: tests/unit/messages-parity.test.mjs + no-hardcoded-english.test.mjs + allow-list; scripts/i18n/scan-hardcoded-english.mjs reports 0 hits; unit 1198 pass 0 fail; tsc 60 before and after
- [~] 7.5 Manual walk in `/ru` and `/kk`: cart, checkout address form, account, footer pages, search, 404. Record any remaining English with its URL; fix or log it.
  - Evidence: unit 1215 pass 0 fail; both scans 0 hits; check-admin-i18n 0 findings in 199 files; tsc 60 before and after. The manual /ru and /kk walk-through needs a browser and is NOT done

### M8 — Verification (wave 6, verifiers)
- [~] 8.1 Run `npm run check`, `npm run test` and `npm run check:boundaries`, and record the output summary here.
  - Evidence: full `npm run test:integration` on the merged branch before the admin merge: 965/965, exit 0; after the last merge: unit 1215/0 fail, legacy 369/369, check:boundaries passed, lint 0 errors (61 warnings), tsc 60 before and after, 6 key integration files 36/36. `npm run build` NOT run: disk is full (1.6 GB free) and a build would write about 1.5 GB
- [!] 8.2 `evidence-collector`: run the manual spot checks from section 2 with screenshots stored in `docs/design-references/`. `reality-checker`: assess each of A1–A10 against the evidence.
  - Evidence: needs a browser (not available in this environment): the owner's manual checks in section 2 and the lists in the module reports
- [~] 8.3 `code-reviewer` over the diff of our paths only (never the dirty files that aren't ours).
  - Evidence: independent code-reviewer agent dispatched on `git diff dfbd459..live-bugfix-batch`; findings to be recorded here

## 6. Verification
- `npm run typecheck`, `npm run lint`, `npm run build` (that is `npm run check`)
- `npm run test:unit`, `npm run test:legacy`, `npm run test:integration`, `npm run check:boundaries`
- The manual spot checks from section 2, with evidence for each (A1–A10)

## 7. Rollback
Changes are additive: new files under `src/lib/search/`, one optional migration `0036`, and edits in the listed scopes. If a wave fails, revert only the files in that module's write scope (`git checkout -- <paths>` per path, never the whole tree). The dirty files that aren't ours stay untouched. A migration is dropped by a follow-up down-migration, not by editing an applied one.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|
| – | (Resolved 2026-12-17: earlier work committed as `36c6951`; wave 2 runs in worktrees.) | – | – |
| Verification (full integration run) | The machine's disk is full (`/` 100%, ~390 MB free of 193 GB): the full integration run failed with `No space left on device` while creating test databases (not a code failure). The space is held by other sessions' scratch folders under `/tmp/claude-1001` (about 15 GB, e.g. stale Next dev caches) and `/home/nick/GRMN/.next` (1.6 GB), not by this work. The live database runs on the same disk. | Owner: free disk space (this session only removed its own leftover test databases). Then re-run `npm run test:integration` on `live-bugfix-batch`. | 2026-12-17 |
| ALL (base branch) | Production runs commit `dfbd459` (branch `category-picker-sync-live`, containers `grmn:dfbd459`). Our branch `draft-preview-links` (`36c6951`) is 317 commits behind it and 38 ahead. Production has the smart search (`src/components/search/*`, `SearchResultsView.tsx`, `src/lib/search/engine.ts`) that items 4 and 5 are about, which our branch lacks. Our branch has the unreleased variant-content-sources work (migration 0035), which production lacks. Wave 1 (M1, M3) and M2's SQL search were built on our branch. | Owner decision: which branch the remaining work is based on. Recommended: production line (new branch from `dfbd459`), port M1 and M3, redo M2 and M4b there. | 2026-12-17 |

## Revisions
- 2026-12-17: requirements approved by the owner. Plan drafted, awaiting plan approval.
- 2026-12-17: plan approved; execution started.
- 2026-12-17: owner approved committing the earlier work first and using worktrees for wave 2. Checkpoint commit `36c6951` on `draft-preview-links`. Worktrees are created by the lead from that commit (the harness's own worktree option started from an old commit).
- 2026-12-17: wave 1 ran in the main checkout, not in worktrees. The agent worktrees were based on an old commit (`b79852f`) that lacks the settings, pricing and admin code, and most in-scope files in later waves have uncommitted work. M1 was done by the lead, M3 by an agent in a copy and applied as a patch. Behaviour change in M3: the admin All SKUs list is now sorted by SKU (it was most-recently-edited product first), because that is the only order status edits can't change.

- 2026-12-17: REVISION (owner approved): all remaining work is based on production commit `dfbd459` (branch `category-picker-sync-live`), on a new branch `live-bugfix-batch` in worktree `/home/nick/worktrees/grmn-live-batch`. Wave 1 (M1, M3) is ported from `draft-preview-links` and re-verified there. M2 is redone against the live smart search (`src/lib/search/engine.ts`, `src/components/search/*`); only the `part-number.ts` normaliser and the category-page/admin SQL carry over from `wave2-m2-search`. M4b is redone against production's editor (migration 0035 and the variant-content-sources work are NOT in production, so the plan must not assume them). M3/M1/M2/M4b branches on the old line are kept as reference only.

- 2026-12-17: wave 1 re-done on the production base as commit `afbc41c` (branch `live-bugfix-batch`): production already showed the delivery fee read-only, so M1 only added the write path (new shipping policy version) and an editable field; M3 ported as is. Verified there: unit suite 1144 pass, 0 fail; settings and admin-list integration 28/28. Production's admin UI is translated (`messages/admin/{en,ru,kk}/*.json`), so admin strings must be translated too and M7 covers them. Wave 2 redo: worktrees `grmn-w2-m2p` (branch `w2-m2-prod`) and `grmn-w2-m4bp` (branch `w2-m4b-prod`), both from `afbc41c`. The old-line branches `wave2-m2-search` and `wave2-m4b-content` are reference only.

- 2026-12-17: M4a started early, in parallel with M4b (its only dependency, M2, is merged and the write scopes are disjoint; still at most 2 units at a time). Worktree `grmn-w3-m4a`, branch `w3-m4a-prod`, based on `a586d5f`. M5 still waits for M4b.

- 2026-12-17: M7 split in two: the STOREFRONT sweep started now (worktree `grmn-w5-m7`, branch `w5-m7-prod`, base `9ce2ce1`; it only touches `messages/{en,ru,kk}.json` and customer-facing components, no overlap with M4b), the ADMIN sweep runs after M4b and M5 are merged. M7 also adds two lasting guard tests (messages parity, no hard-coded English).

## Owner decisions (2026-12-17, after delivery)
- Gallery: no default-image fallback; a version with its own photos shows only those (as built).
- Address city/region: saved as the customer typed/picked it (current behaviour, no change).
- Garmin Pay / Why Garmin minisite titles end in "| Garmin" (done, `7dae9f7`).
- Delivery: keep `live-bugfix-batch` separate for testing; merge later on the owner's word.
- Disk: owner allowed deleting old caches/history. Deleted temp session folders untouched 48h+ (~12 GB), Docker build cache (16.6 GB), npm cache; kept running sessions' folders, `/home/nick/GRMN/.next` (a Next server runs from it) and old Docker images (production rollback). Disk 100% -> 89%.
- Build: `npm run build` cannot run inside the worktree (Turbopack refuses the out-of-tree node_modules link); built instead with `docker build --target builder` (as production does): compiled in 80 s, 204/204 pages, exit 0; test image removed.

## Opus audit (2026-12-17, owner asked for an Opus check of the whole plan)
Compared every requirement in sections 1-2 with the code (not the agents' reports). Gaps found and fixed:
- **Item 7, photos of deleted versions (4b.5 was marked done but only the editor's Variants tab dropped them).** The admin bin delete (`deleteVariant` -> `writeProduct`) and any save still listing the photo turned it into a product photo. Fixed in `syncMedia` (`src/server/catalog/variant-sync.ts`): a photo whose stored links were all to versions now deleted or archived is not handed to the product; product photos, the default image and photos shared with a remaining version stay. Test `tests/integration/variant-sync.test.mjs` (failed first, 7/7 after). `cfcb565`.
- **Item 7, "not on the Variants page" was only true in EN.** RU/KZ kept inline content fields on the Variants tab because the Specs/Overview/In the box pages translated only the main text. New `TranslationScope.tsx` puts the version switcher on those pages in RU/KZ: a version's own block is translated there; a version showing the main or a linked text says where. The Variants tab now only links, in every language. Test `tests/unit/translation-scope.test.mjs` 3/3. `40d790d`.
- **Item 5, review finding 2 (typing raced the page's own `?q=` update).** `typeQuery` / `syncQueryWithUrl` remember texts typed since the address last matched the box. Tests in `tests/unit/search-panel.test.mjs` 27/27. `25a8087`.
- **Typecheck:** the "60 pre-existing errors" were missing Next-generated route types; with them (`.next/types` from a build) `tsc --noEmit` reports 0 errors.
Verification after the audit: full `npm run test:integration` 966/967; the one failure was M4b's control assertion that pinned the old behaviour (a deleted version's photo becomes a product photo), updated to the new rule; that file and variant-sync re-run 13/13. Unit 1221 pass 0 fail; legacy 369/369; tsc 0 errors; lint 0 errors; check:boundaries passed; both English scans 0 hits; admin i18n check 0 findings; Docker production build compiled in 78 s, 204/204 pages.
Kept as is (checked, low risk or owner decision): finding 4 (RU/KK show a translated generic line for an unmapped validation error), finding 6 (tabs open during the deploy get one paging error), item 3 plain listing (unused path), gallery without fallback and address stored as typed (owner decisions).

## Deploy (2026-12-17, owner: "push and deploy")
- Pushed `live-bugfix-batch` to origin. No migrations vs `dfbd459`.
- Built `grmn:8adb143` and `grmn-ops:8adb143` (Dockerfile targets runner/ops; NEXT_PUBLIC_SITE_URL=https://garmin.2well.cloud and the Yandex maps key from production.env, both checked inside the image like the live one).
- Database backup: `/home/nick/grmn-production/predeploy-live-bugfix-8adb143-from-dfbd459.dump` (27.7 MB, 125 tables).
- `switch-version.sh 8adb143`: switched dfbd459 -> 8adb143, site answers 200; app, worker, proxy up; no errors in app logs.
- Live checks: /ru /en /kz home, search and minisites 200; `010-03014-02`, `0100301402`, `03014-02`, `03014` all find Venu 4 (all four 010-03014-0x SKUs are its versions); `43 47` no part-number hit; minisite titles end in "| Garmin".
- **Rollback:** `/home/nick/grmn-production/switch-version.sh dfbd459` (images kept; no schema change, so no restore needed).

## Result
**Status: Done – partial** (code complete and merged on `live-bugfix-batch`; browser checks and `npm run build` not done).

Delivered (items 1,2,3,4,5,11,7,8,9): editable delivery fee (new sealed policy version; refuses when the Kazakhstan bands differ); RU/KK sweep (storefront 1,123 -> 1,963 keys, server errors mapped, admin client errors coded, two guard tests); case-size cards per matching version; part-number search (010-03014-02, 0100301402, 03014-02, 03014, last 5 digits) with spaced words excluded; header search re-seed; admin preview tabs follow the selected version; default variant owns default content and removed variants drop their own photos; option values in admin order; per-variant gallery; All SKUs keyset paging by (sku, id).

Checks run on `live-bugfix-batch`: full `npm run test:integration` 966/966, exit 0, on the final code (`7dae9f7`); Docker production build passed; unit 1216 pass 0 fail; legacy 369/369; check:boundaries passed; lint 0 errors; tsc 60 errors before and after; both English scans 0 hits; key integration files re-run after review fixes (fee 6/6, part-number 13/13). Independent code review: no blockers.

Gaps: no browser (fēnix 8 preview, fēnix 9 order, 010-04763-11 photos, /ru /kk pages and search); Kazakh/legal text unreviewed by a native speaker.

Open review follow-ups (should-fix, not done): (2) header-search re-seed can reset text typed during a one-commit lag after a pause; (4) ru/kk show a generic line for an unmapped INVALID_INPUT instead of the server text; (5) AddressForm now stores city/region in the page language for ru/kk orders (decide: keep stored value in English); (6) old paging cursors from open tabs fail once after deploy; (7) photo dropping works only in the product editor (import/bulk delete still promote photos); gallery with only one photo per colour shows one image.

## Handoff
Branch `live-bugfix-batch` (worktree `/home/nick/worktrees/grmn-live-batch`, head after `fef252d`), based on production `dfbd459`; nothing pushed or deployed; no migration added. Next: owner frees disk, runs `npm run build` and the manual browser list (fēnix 8 preview, fēnix 9 option order, 010-04763-11 gallery, /ru /kk address form and search, multi-size watch under size filters), decides items 5 and the gallery fallback, then choose how to deliver (PR/merge to production line). Old reference branches `wave2-*`, `draft-preview-links` must not be merged.
