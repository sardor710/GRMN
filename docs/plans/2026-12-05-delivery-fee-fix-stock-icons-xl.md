# Delivery fee fix + stock file icons — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done – deployed | – | 6/6 | 2026-12-05 | Live on grmn:6b01ae9; rollback switch-version.sh 8354288 |

## 1. Requirement
- **Goal:** the owner can set a delivery price on any product in the product editor, and the stock import/export controls are icon-only with an easier-to-follow process.
- **Root cause found (live logs, 2026-12-05):** the product editor passes the product's *public key*; `/api/admin/products/selling` looks the product up by internal `products.id`, so every real product gets **404** → the delivery panel shows an error and nothing can be edited. QA fixtures used the same value for both, so tests missed it. The pre-order / request-only checkboxes in the same panel are broken for the same reason.
- **Deliverables:**
  1. **Fix:** the Selling panel loads and saves for real products (resolve by public key or id).
  2. **Delivery field, always visible:** "Delivery price (₸)" input + "Free delivery" tick box.
     - Fee entered and Free unticked → that fee per unit (fees add up across fixed-fee items).
     - Free ticked → store rule: free at/above the minimum order, below it the delivery fee from Settings.
     - Works for any product regardless of its price. The data model already supports this (mode free/fixed + fee); this is a UI change only.
     - New, unsaved product: the field shows, with "Save the product first", and becomes editable right after the first save.
  3. **Stock file controls:** replace the three text buttons with two icon buttons (with tooltips):
     - ⬇ **Download** → small menu: "Current stock" / "Empty template" (Excel or CSV).
     - ⬆ **Upload** → dialog with a 3-step guide (1 download, 2 change qty, 3 drop the file here), drag-and-drop, then the existing preview (old → new, errors) and Apply.
- **Constraints:** no migration; keep the DB rule (free ⇒ no fee stored); prices only in ₸; deploy only on "deploy".
- **Non-goals:** weight-based delivery calculation; changing checkout delivery maths; the stock file format itself.
- **Assumptions:** "regardless its price" means any product, cheap or expensive, can have a delivery fee.
- **Open questions:** none blocking.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| A1 | Selling API returns 200 when given a product's public key (and still by id) | auto | integration test `product-selling` |
| A2 | Owner sets 15 000 ₸ on a product in the editor; product page shows "Delivery: 15 000 ₸"; cart charges it | auto + manual | test + browser |
| A3 | Ticking Free switches back to the store rule; fee field greys out | manual | browser |
| A4 | Pre-order / request-only ticks save on a real product | auto | integration test |
| A5 | Products page shows two stock icons with tooltips; download menu gives stock + template; upload dialog shows the steps, preview and Apply | manual | browser screenshot |
| A6 | unit + integration + lint + typecheck + Docker build pass | auto | npm scripts |

Manual spot checks: after deploy, open a live product in admin and set a delivery price.

## 3. Anti-drift
- **Primary objective:** the owner can actually set a delivery price in the live admin.
- **Proxy signals:** green tests (they passed before while the live panel was broken) — must be checked with public key ≠ id.
- **Intended scope:** SellingPanel, selling service lookup, stock buttons and dialog. Nothing else.
- **Completion target:** full delivery, deploy on owner's "deploy".

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 Selling lookup fix | Selling API works with the editor's public key | `superpowers:test-driven-development` (owner) | `src/server/catalog/selling.ts`, `tests/integration/product-selling.test.mjs` | – |
| M2 Delivery field UI | Always-visible price + Free tick | agent_direct (owner), `superpowers:verification-before-completion` (verifier) | `src/components/admin/product-editor/SellingPanel.tsx`, `tabs/GeneralTab.tsx` | M1 |
| M3 Stock icons + guided dialog | Two icon buttons, 3-step upload dialog | agent_direct (owner) | `src/app/admin/products/_components/{CatalogScreen,StockFileDialog}.tsx` | – |
| M4 Verify + review | Tests, lint, typecheck, Docker build, browser check | `code-reviewer` (verifier), headless browser | `scripts/qa/`, plan | M1–M3 |

Gaps: none. Waves: W1 = M1 → M2 (same author, serial); M3 after (small, serial, no agents needed). W2 = M4.

## 5. Tasks
- [x] **T1 (M1)** — evidence: new test failed (INVALID_INPUT), then `product-selling` 4/4 pass. Failing test in `product-selling.test.mjs`: fixture product with `public_key` ≠ `id`; GET and POST (delivery, variants) by public key → 200 and the change lands on that product; unknown key → 404. Then `selling.ts`: add `resolveProductId(db, key)` = `SELECT id FROM products WHERE id::text=$1 OR public_key=$1` (404 if none) and use it in `readProductSelling`, `setDelivery`, `setVariants`; DTO `productId` echoes the key it was given. Run `node --test tests/integration/product-selling.test.mjs`.
- [x] **T2 (M2)** — evidence: browser QA 06–09 (Free default, 15 000 saved, PDP "Delivery: KZT 15,000.00", Free restores store rule, untick restores 15 000); Free tick optimistic with revert. `SellingPanel`: one row — "Delivery price (₸)" input (always shown) + "Free delivery" checkbox.
  - Typing a fee and leaving the field / Enter → save `fixed` with that fee, untick Free.
  - Ticking Free → save `free`; the input greys out but keeps the typed number in the browser so unticking restores it.
  - Unticking Free with an empty input → focus the input, hint "Enter the delivery price".
  - Help line under it explains the two rules in plain words.
  - New unsaved product: show the row disabled with "Save the product first"; GeneralTab passes the key once saved.
- [x] **T3 (M3)** — evidence: QA 01–02 (two icons, no text, menu with 4 links, Escape closes). `CatalogScreen`: replace three buttons with two square icon buttons (`Download`, `Upload`, `title` + `aria-label` "Download stock file" / "Upload stock file"). Download opens a small popover: "Current stock" and "Empty template", each with Excel / CSV. Upload opens `StockFileDialog` in upload mode.
- [x] **T4 (M3)** — evidence: QA 03–05 (3 steps, file → preview → Apply → done). `StockFileDialog` upload mode: numbered steps 1 Download (links to current stock / template), 2 Change only the qty column; rows you delete are not touched, 3 Drop the file here or Choose file (drag-and-drop zone). Then the existing preview → Apply.
- [x] **T5 (M4)** — evidence: lint 0 errors, typecheck clean, unit 912/912, integration 789/789 (+1 new), legacy 359/359, boundaries pass; Docker images grmn:6b01ae9 / grmn-ops:6b01ae9 built; code review: no blockers, 5 medium/low UI findings all fixed (queued saves, missing-price message, retry, stray drops, plain options group). `npm run test:unit`, integration + legacy suites, `npm run lint`, `npm run typecheck`, `node scripts/check-boundaries*`; Docker build `grmn:<sha>` / `grmn-ops:<sha>`; code review on the diff.
- [x] **T6 (M4)** — evidence: `scripts/qa/delivery-stock-icons-2026-12-05.mjs` 19/19 on 3 consecutive runs (screenshots in docs/plans/2026-12-05-qa-shots). Earlier intermittent failures = dev-server self-reload closing the editor (dev only; HMR reconnect seen in logs). Browser QA (local, webpack dev, product with public_key ≠ id): set 15 000 ₸ → product page "Delivery: 15 000 ₸", cart charges it; tick Free → store rule; stock icons, menu, upload dialog steps + preview. Screenshots in `docs/plans/2026-12-05-qa-shots/`.

## 6. Verification, rollback, cleanup
- Verification: T5 + T6 evidence recorded here.
- Deploy (on "deploy"): backup, switch to new images (no migration), `restart proxy`. Rollback: `switch-version.sh 8354288`.
- Cleanup: remove temp QA DB and scratch files created by this run.

## 7. Result
- **Delivered:** selling panel works by the editor's public key (live bug: 404 for every product); always-visible Delivery price + Free tick; stock file = two icons (download options, guided 3-step upload with drag-and-drop).
- **Checks:** see T5/T6.
- **Gaps:** production-mode browser run not possible locally (prod build requires https AUTH_BASE_URL); checked in dev mode + Docker build. Server change is covered by the integration test with public key ≠ id.
- **Deploy (on "deploy"):** backup; set APP_IMAGE/OPS_IMAGE to grmn:6b01ae9 / grmn-ops:6b01ae9 (`switch-version.sh 6b01ae9` does this + up -d), then `restart proxy`; no migration. Rollback `switch-version.sh 8354288`.

## Handoff
Branch `preorder-request-stock` (worktree /home/nick/worktrees/grmn-discounts-photos), HEAD after 6b01ae9 = plan docs. Live is 8354288. Candidate images grmn:6b01ae9 / grmn-ops:6b01ae9 built and verified. Deploy only on the owner's "deploy", from /home/nick/GRMN.
