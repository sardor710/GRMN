# Category picker follows the Categories page — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Executing | 3 of 3 | 16/19 | 2026-12-17 | Deploy requested by owner; browser check of the picker still open |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** In the admin, the category picker in the product editor shows the same category structure as the Categories page (Menu / Accessories / Series), so staff never see a different list in two places and an accessory can no longer look like it belongs under Smartwatches. Owner, 2026-12-17: "sync categories page and in product page categories … accessories is in different heading … fix the logic for other menu categories also".
- **Deliverables:**
  1. The product-editor picker (`src/components/admin/product-editor/CategoryPicker.tsx`) is rebuilt on the Categories page's tree: the same top menu items with their headings and links, a separate Accessories section (accessory categories and their types), and the Series section. Same names, same order, same hidden/visible rules.
  2. The same rule for every top menu item (Smartwatches, Sports & Fitness, Outdoor, Marine, Aviation, Women, …), not just Smartwatches.
  3. A product's selected categories shown as chips with the same path the Categories page uses, so chips and tree agree.
  4. A shared tree-reading module used by both screens, so they cannot drift apart again.
  5. ru/kk strings for anything new (the admin is fully translated).
- **Constraints:**
  - What is saved is unchanged: `product_categories` rows keyed by category key, exactly one primary. No migration, no change to the category write API or to how the storefront lists products.
  - Server-side authorization stays as it is; the picker may only read what a product editor is already allowed to read.
  - Next.js 16 and this repo's conventions (AGENTS.md); TypeScript strict, no `any`, named exports, Tailwind; client code must not import `src/server/**`.
  - Existing products keep their categories, primary star and search behaviour.
  - Work on the live code line (branch off `admin-i18n-live`). Nothing is deployed or pushed unless asked.
- **Non-goals:** Changing which products appear on storefront category pages; changing compatibility links or "type links"; re-assigning any product's categories; editing the Categories page itself beyond sharing code; touching the storefront menu.
- **Assumptions (my calls, correct me):**
  - A1: "categories page" is the admin Categories page and "product page categories" is the picker in the product editor (confirmed by the owner).
  - A2: A category that appears under several headings is listed under each heading in the picker, and ticking either ticks the same stored category.
  - A3: Hidden-from-menu categories stay selectable (they are real categories), shown in the same "More categories" place the Categories page uses, marked hidden.
  - A4: Accessory categories are listed in the Accessories section, and under a menu heading only where the Categories page itself shows them under that heading (e.g. an "Accessories" heading), never among the Products heading's placements.
  - A5: The picker reads the tree the Categories page already loads (`/api/admin/catalog/categories`), or a read-only equivalent if the permission differs.
- **Open questions:**
  - Q1 (answered at planning): yes. `GET /api/admin/catalog/categories` and the taxonomy endpoint the picker uses today both need only `catalog:read` (`src/server/cms/catalog-service.ts:72,75`), so no new endpoint.
  - Q2: When a product is in a category that no longer appears anywhere in the tree (archived or unplaced), show it as a chip with a warning instead of dropping it. Confirm.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| R1 | The picker's sections, headings and order equal the Categories page's for the same data | auto | unit test comparing both built from one fixture |
| R2 | An accessory category (e.g. Bands) never appears among a menu item's Products placements, and appears under a heading only where the Categories page shows it there | auto | unit test on the picker tree |
| R3 | Ticking a category under two headings stores one `product_categories` row; primary rules unchanged | auto | unit + existing product save tests |
| R4 | Saved categories for existing products are unchanged after the change | auto | `node --conditions=react-server --test` product category integration tests |
| R5 | ru and kk have every new key; no hard-coded English | auto | `node scripts/check-admin-i18n.mjs --all`, `node scripts/check-admin-i18n-keys.mjs`, admin-i18n unit tests |
| R6 | tsc, eslint (touched files) and the unit suite pass | auto | `npx tsc --noEmit`, `npx eslint <files>`, `npm run -s test:unit` |
| R7 | Picker and Categories page side by side show the same structure for a real catalog | manual | local dev DB, both screens, screenshots |

Manual spot checks: open a smartwatch product and a band product in the editor; confirm the band's picker shows it under Accessories › Bands, not under Smartwatches; compare with the Categories page tabs.

## 3. Anti-drift
- **Primary objective:** one category structure in both admin screens.
- **Proxy signals (not success by themselves):** "picker renders", "types compile", "tests pass" without a side-by-side comparison on real data.
- **Intended scope:** admin picker, shared tree module, its translations and tests. Nothing on the storefront, in the database schema or in deploy.
- **Completion target:** full delivery on a branch (not deployed).

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 | Pure builder turning the Categories tree into the picker's sections (menu items › headings › categories, More, Accessories, Series, Other), plus path and search helpers | `superpowers:test-driven-development` (owner), `software-architect` (support: shape review) | `src/lib/admin/category-picker-tree.ts`, `tests/unit/category-picker-tree.test.mjs` | – |
| M2 | One shared, cached loader for the Categories tree that both screens use; cleared by the same invalidation as the taxonomy cache | `superpowers:test-driven-development` (owner) | `src/components/admin/catalog/taxonomy-cache.ts`, `src/components/admin/catalog/useCategoryTree.ts`, `tests/unit/taxonomy-cache.test.mjs` | – |
| M3 | `CategoryPicker` rebuilt on M1 + M2: sections, chips with the shared path, hidden/removed markers, orphan chip warning, search, ru/kk strings | `frontend-developer` (owner), `i18n-engineer` (support: ru/kk wording) | `src/components/admin/product-editor/CategoryPicker.tsx`, `src/components/admin/catalog/TaxonomyTree.tsx` (only if reused), `messages/admin/{en,ru,kk}/products.json` | M1, M2 |
| M4 | Verification and delivery: side-by-side check on real data, review, plan Result | `code-reviewer` + `superpowers:verification-before-completion` (verifier), `evidence-collector` (verifier) | `docs/plans/2026-12-17-category-picker-sync-xl.md` | M3 |

Gaps (no fitting skill): none. `CategoriesScreen` itself is not edited; it only keeps calling `invalidateTaxonomy()`.

Waves (disjoint write scopes; parallel agents use their own worktrees off `admin-i18n-live`):
- Wave 1: M1 ‖ M2
- Wave 2: M3
- Wave 3: M4

## 5. Tasks
Working branch: `category-picker-sync-live`, created from `admin-i18n-live` in `/home/nick/worktrees/grmn-access-live`. Tests are run per file with `node --experimental-strip-types --test <file>` (unit) or `node --conditions=react-server --test <file>` (integration). Next 16 conventions: read `node_modules/next/dist/docs/` only if a Next API is touched (none planned).

### M1 — Picker tree builder (wave 1, owner: `superpowers:test-driven-development`)
- [x] M1.1 Branch and fixture. `git switch -c category-picker-sync-live`. Write `tests/unit/category-picker-tree.test.mjs` with a hand-built `CategoryTree` fixture (types from `src/components/admin/categories/category-api.ts`) holding: a top item "Smartwatches" with a Products heading (placements Running, Multisport), an "Accessories" heading linking to the accessory category Bands, a custom-href link (no category), a hidden link, a removed link; a top item with "More categories" (`others`); accessories Bands › QuickFit 20 mm; two series; one `TaxonomyNode` that appears nowhere. — verify: file parses (`node --experimental-strip-types --check` equivalent: run it, expect failures only on the missing module) — **done:** fixture in tests/unit/category-picker-tree.test.mjs
- [x] M1.2 Failing tests, with these assertions: (a) `menu[0].headings` equals the Categories page order (`sortedGroups`: by `column`, then as stored) and heading text equals `headingName(...)`; (b) Bands is not in any `products: true` heading's nodes; (c) the custom-href link yields no selectable node; (d) a hidden link yields `hidden: true`, a removed one is dropped; (e) a category listed under two headings appears under both with the same `key`; (f) Accessories section lists Bands with types `[QuickFit 20 mm]`; (g) the unplaced taxonomy node lands in `other`; (h) `pickerPath(tree, "bands")` is `["Accessories", "Bands"]` and for a placement `["Smartwatches", "Products", "Running"]`; (i) `filterPickerTree(tree, "run")` keeps ancestors of matches and returns the keys to expand. — verify: `node --experimental-strip-types --test tests/unit/category-picker-tree.test.mjs` fails with "not a function"/missing export — **done:** red: ERR_MODULE_NOT_FOUND before module existed
- [x] M1.3 Implement in `src/lib/admin/category-picker-tree.ts` (pure, no React, no `src/server` imports, relative imports with `.ts` so Node strips types): `export interface PickerNode { key: string; name: string; kind: string; hidden: boolean; productCount: number }`, `PickerHeading { id: string; title: string | null; products: boolean; hidden: boolean; nodes: PickerNode[] }`, `PickerMenuItem { node: PickerNode; headings: PickerHeading[]; more: PickerNode[] }`, `PickerAccessory { node: PickerNode; types: PickerNode[] }`, `CategoryPickerTree { menu: PickerMenuItem[]; accessories: PickerAccessory[]; series: PickerNode[]; other: PickerNode[] }`, `buildCategoryPickerTree(tree: CategoryTree, taxonomy: readonly TaxonomyNode[]): CategoryPickerTree`, `pickerPath(tree: CategoryPickerTree, key: string): string[] | null` (first place the key appears), `filterPickerTree(tree: CategoryPickerTree, query: string): { tree: CategoryPickerTree; expanded: Set<string>; matches: number }` (reuse `normalizeSearch` from `src/lib/admin/taxonomy-tree.ts`). Names are the English `name.en` (category names are data). — verify: M1.2 file passes, 0 failures — **done:** src/lib/admin/category-picker-tree.ts, 14/14 pass
- [x] M1.4 Edge cases tested and passing: empty tree, a link whose category key is missing from `taxonomy`, 200-node tree builds in one pass (no per-node scans of `taxonomy`; build a Map once). — verify: same file, all pass; `npx tsc --noEmit` clean — **done:** edge cases covered, tsc clean
- [x] M1.5 Commit `feat(admin): picker tree builder that mirrors the Categories page` (trailers per repo rule). — verify: `git show --stat HEAD` lists only the two M1 files — **done:** commit 6ee7ff8 (two files)

### M2 — Shared categories-tree loader (wave 1, owner: `superpowers:test-driven-development`)
- [x] M2.1 Failing tests added to `tests/unit/taxonomy-cache.test.mjs`: `loadCategoryTree()` fetches `/api/admin/catalog/categories` once for two concurrent calls, serves the cached copy afterwards, `invalidateTaxonomy()` clears both caches, a non-OK answer throws `TaxonomyLoadError` with reason `http`/`postgres` (501), a body without a `menu` array throws reason `invalid`. — verify: `node --experimental-strip-types --test tests/unit/taxonomy-cache.test.mjs` fails on the new tests only — **done:** 3 new tests red ('not a function')
- [x] M2.2 Implement `loadCategoryTree(force?: boolean): Promise<CategoryTree>` and `cachedCategoryTree(): CategoryTree | null` in `src/components/admin/catalog/taxonomy-cache.ts` (same style as `loadTaxonomy`; type imported from `../categories/category-api.ts` with `import type`, no runtime import so the unit test still loads). Extend `invalidateTaxonomy()` to clear it. — verify: file passes; the existing tests in it still pass — **done:** taxonomy-cache.test.mjs 4/4
- [x] M2.3 Add `useCategoryTree()` in `src/components/admin/catalog/useCategoryTree.ts`, mirroring `useTaxonomy()` (same error wording keys under `products.catalog.taxonomy`), returning `{ tree, nodes, error, loading, retry }` where `nodes` is the flat taxonomy from `useTaxonomy()`, so one hook gives M3 both inputs. — verify: `npx tsc --noEmit` clean, `npx eslint src/components/admin/catalog` — **done:** useCategoryTree.ts; tsc + eslint clean
- [x] M2.4 Commit `feat(admin): one cached loader for the Categories tree`. — verify: `git show --stat HEAD` — **done:** commit d3be8e1 (3 files)

### M3 — Picker UI (wave 2, owner: `frontend-developer`; i18n support: `i18n-engineer`)
- [x] M3.1 Read `src/components/admin/product-editor/CategoryPicker.tsx`, `src/components/admin/catalog/TaxonomyTree.tsx` and `src/components/admin/categories/CategoryTree.tsx` for the visual language (indentation, chips, star). Decide reuse of `TaxonomyTree` vs a small local tree; keep the existing public props `{ value: CategoryRef[]; onChange(next) }` and the helpers `toggleCategory` and `setPrimaryCategory` unchanged. — verify: written note in the task evidence
- [x] M3.2 Rebuild `CategoryPicker` on `useCategoryTree()` + `buildCategoryPickerTree()`: sections "Menu", "Accessories", "Series", "Not in the menu" (only when non-empty). Under Menu: top item › heading › categories, with a "More categories" row group. Checkbox + primary star behaviour exactly as today (exactly one primary). Hidden categories carry a "hidden" tag; categories listed under several headings tick together. — verify: `npx tsc --noEmit`, `npx eslint src/components/admin/product-editor/CategoryPicker.tsx`
- [x] M3.3 Chips use `pickerPath()` (e.g. "Smartwatches › Products › Running"); a selected key missing from the tree shows as a chip with a warning marker and a remove button (Q2), never dropped silently. Search uses `filterPickerTree()` and keeps the existing "no match" state. — verify: unit tests from M1 still pass; manual R7 later
- [x] M3.4 Strings: add keys under `products.categoryPicker.*` in `messages/admin/{en,ru,kk}/products.json` (section names, "More categories", "Not in the menu", hidden tag, missing-category warning, plural result count); identical key trees, ru plurals one/few/many/other, kk one/other; reuse wording already in `messages/admin/{ru,kk}/categories.json` for "More categories" and "Accessories". Remove keys that become unused (`categoryPicker.group` and the old panel titles in `TAXONOMY_SECTIONS` usage) only if nothing else reads them. — verify: `node scripts/check-admin-i18n.mjs --scope products` 0 findings; `node scripts/check-admin-i18n-keys.mjs` 0 missing; `node --experimental-strip-types --test tests/unit/admin-i18n.test.mjs tests/unit/admin-i18n-keys.test.mjs` pass
- [x] M3.5 Regression for R3/R4: run the existing product save and category tests. — verify: `node --conditions=react-server --test tests/integration/category-admin.test.mjs`, `tests/integration/catalog-categories.test.mjs` and the product-categories integration file found by `grep -l product_categories tests/integration/*.mjs`, each one at a time, all pass
- [x] M3.6 Commit `feat(admin): product category picker follows the Categories page`. — verify: `git show --stat HEAD`

### M4 — Verify and deliver (wave 3, verifier: `code-reviewer`, `evidence-collector`)
- [ ] M4.1 Local side-by-side (R7): start the dev server with the local database (own PID, not port 3100, `--webpack`), open Admin ▸ Categories ▸ Menu and a smartwatch product and a band product in the editor; capture screenshots to `docs/design-references/category-picker/`; confirm Bands is under Accessories and not among Smartwatches' Products. Repeat for each top menu item. — verify: screenshots exist; each top item's headings match
- [x] M4.2 Whole-repo checks: `npx tsc --noEmit`; `npx eslint` on touched files; `npm run -s test:unit` (expect 0 fail); `node scripts/check-admin-i18n.mjs --all` (0 findings); keys check (0 missing). — verify: outputs recorded below
- [ ] M4.3 Review: `code-reviewer` on the branch diff (correctness, a11y of the tree: roles, keyboard, labels; no `src/server` import in client code). Apply real findings, one repair round. — verify: findings list recorded
- [ ] M4.4 Fill Result and Handoff in this file; do not push or deploy unless the owner asks. — verify: `git diff --stat` shows only planned files

## 6. Verification
- `npx tsc --noEmit` · `npx eslint <touched files>` · `npm run -s test:unit` · `node scripts/check-admin-i18n.mjs --all` · `node scripts/check-admin-i18n-keys.mjs` · the three category integration files above (one at a time).
- Manual: R7 screenshots on the local database.
- `npm run check` and `next build` are not claimed: the local build needs `--webpack`, and `OverviewEditor.module.css` is known to fail under webpack (unrelated, unchanged); the Docker build at deploy time is the real build check.

## 7. Rollback
Additive and client-side only: no migration, no API, no stored-data change. To undo, revert the branch's commits (`category-picker-sync-live`) or restore `CategoryPicker.tsx` and `taxonomy-cache.ts` from `admin-i18n-live`. Nothing is deployed by this plan. Unrelated dirty files in other trees are untouched.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-12-17: requirement approved by the owner.
- 2026-12-17: plan approved by the owner; execution started.
- 2026-12-17: wave 1 merged (3b641e2); link-level hidden flag now also marks a picker node hidden.
- 2026-12-17: plan drafted. A4 and R2 refined after reading the data model: menu headings such as "Accessories" may legitimately link to accessory categories, so the rule is "never among the Products placements" and "same place the Categories page shows it". Q1 answered (same `catalog:read` permission).

## Result
Delivered: picker rebuilt on the Categories tree (commit b335bcb + series-folder fix); shared loader; builder; ru/kk strings.
Checks run: tsc clean; eslint clean on touched files; unit 1136 pass / 0 fail; admin-i18n --all 0 findings, keys 0 missing; integration category-admin 15/15, catalog-categories 10/10 and the ten product_categories files pass (M3 agent). Data check on the live catalog (read-only): the builder reproduces the Categories page's menu items and headings; Bands sits only under Accessories › Bands and under Accessories-type headings, 0 accessory categories among Products placements.
Gaps: the picker component itself was never rendered or clicked in a browser (no browser tooling in this session): R7 and M4.1/M4.3 are open. A signed-in look at a product editor on live is the first thing to do.
Follow-ups: owner review of ru/kk wording.

## Handoff
Plan drafted, not approved. Next: owner approves the plan; then create branch `category-picker-sync-live` from `admin-i18n-live` and run wave 1 (M1 ‖ M2) in separate worktrees. Live code line only; nothing deployed.

## Follow-up 2026-12-17: top items are not categories (owner request, not deployed)
- Picker: a top menu item is a heading without a tickbox; only the categories inside it are pickable (`CategoryPicker.tsx`).
- Storefront: a top menu item's page (e.g. All Smartwatches) lists products from its Products heading (placements and everything below them, plus products filed on the item itself) and leaves out any product also filed under an accessory category. Items without placements, and every other category, keep the plain "category and everything below it" rule (`factsSQL` in `src/server/catalog/category-page.ts`).
- Cause found on live: QuickFit bands were filed under `wearables-smartwatches-accessories` / `wearables-mapping`, children of Smartwatches that are not in its Products heading.
- Effect on live data (read-only replica of the query): All Smartwatches 35 → 31 products; removed: QuickFit 20 and 22 Watch Bands, Quick Release Bands (20 mm), Descent T2 Transceiver (also filed as accessory). They stay on their own category pages.
- Tests: `tests/integration/catalog-categories.test.mjs` (new case); unit 1137/0; catalog-categories 11/11, category-admin 15/15, catalog-read 19/19, catalog-compatibility-public 3/3; i18n 0 findings.
