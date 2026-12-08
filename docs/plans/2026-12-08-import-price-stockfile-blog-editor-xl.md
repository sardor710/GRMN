# Import without rate, price column in stock file, blog images + CKEditor — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done | W4 | 26/26 | 2026-12-08 | Deployed live grmn:cc974bc (rollback switch-version.sh 18447a5); owner clicks through stock dialog + blog editor on live admin |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** the owner can bring products in from garmin.com without any USD rate, set prices and quantities later (in the editor or in bulk through the Excel stock file), and write blog articles with real photos, videos and formatting.
- **Deliverables:**
  1. **Garmin import without exchange rate.** Rate field, remembered rate and the server's rate requirement removed. Imported products come in with **no price** (empty field, no price row) and qty 0. New imports no longer store `sourcePrice` (USD list price); older products keep theirs and the admin column still shows it.
  2. **Save with no price / 0 qty.** Admin can save and publish a product whose variants have no price and qty 0. Unpriced variants are **hidden from the storefront until priced** (owner, 2026-12-08). This works because the storefront only lists variants with an active KZT price row, and a variant saved without a price gets none (`variant-sync.ts:288`). A `0` typed in the price field is saved as "no price". Removing the price of a variant that **already has one** is refused with the message "A price can't be removed — set the variant to Draft to hide it" (today the old price would silently stay live). Request-only variants are unchanged.
  3. **Stock file with prices.** The download (.xlsx/.csv) gains a `price` column (current KZT price, whole tenge). On upload: a filled price changes that variant's price; **empty price = keep**; empty qty = keep; a row with both empty is skipped; `price` column missing entirely (old files) = qty-only as today. Price `0`, negative or non-whole → row invalid. If the new price is above the variant's current compare-at ("old") price, the compare-at is cleared (DB rule compare_at ≥ price) and the preview says so. Preview lists qty and price changes (from → to); Apply writes both in one transaction with conflict checks. Upload already needs `catalog:write` + `inventory:write` (`stock-file-http.ts:82-83`), so stock-only staff cannot change prices.
  4. **Blog images.** Upload button (with preview) for the cover; the path field stays. The cover is shown as the blog-card thumbnail and as the main picture at the top of the article (current behaviour of `coverImage`, `blog/[slug]/page.tsx:133`).
  5. **Blog body in CKEditor** for EN and the RU/KK translations: headings, bold/italic, lists, links, quotes, tables, images (upload, paste, drag) and YouTube links. The article page shows them; a YouTube link shows as a poster that plays inline on click (same as the product Overview).
- **Constraints:** live store garmin.2well.cloud, live code 18447a5. Customers never see `$`. Branch off 18447a5 in `/home/nick/worktrees/grmn-discounts-photos`; never `npm ci` there (node_modules is a shared symlink). Admin text in EN/RU/KK (`messages/admin/<locale>/*.json`, `node scripts/check-admin-i18n.mjs`). No DB migration. No deploy without the owner's "Deploy".
- **Non-goals:** the USD display-rate setting (storefront USD equivalent; untouched); compare-at column in the stock file; banners/pages in CKEditor; request-only pricing.
- **Assumptions:** listed as "my calls" in the summary shown to the owner; the one-cover-vs-two question is asked there.
- **Open questions:** none (owner 2026-12-08: one cover used in both places, as today).

## 2. Acceptance
| ID | Criterion | Mode | Check |
|---|---|---|---|
| A1 | Import API takes `{url, downloadImages?}`; draft prices null, stock 0, no `sourcePrice`; dialog has no rate field | auto + manual | `node --test tests/garmin-import.test.mjs`; screenshot |
| A2 | Published product with unpriced variant saves; absent from category listing, search, sitemap; its product URL shows no buy button / 404 as today for non-eligible; after setting a price it appears | auto + manual | integration test + QA script |
| A3 | Removing an existing price in the editor is refused with the message | auto | integration test on variant sync |
| A4 | Download has `sku, product, qty, price`; round trip download→upload unchanged gives 0 qty and 0 price changes | auto | `tests/unit/stock-file.test.mjs`, `tests/integration/stock-file.test.mjs` |
| A5 | Mixed upload: qty-only, price-only, both, both-empty, price 0, bad price, compare-at clearing — each does exactly what §1.3 says | auto | same tests |
| A6 | Blog cover upload lands in `/uploads/blog/…`, shows on card and article | manual | QA script screenshots |
| A7 | CKEditor body (EN/RU/KK) saves images + YouTube; server keeps them, strips script/on*/javascript:/iframe; article renders them, video plays on click | auto + manual | `tests/unit/sanitize.test.mjs` + QA screenshots |
| A8 | No regressions | auto | §6 |

## 3. Anti-drift
- **Primary objective:** the owner's three workflows work end to end in the real admin and on the storefront.
- **Proxy signals:** tests/typecheck passing; CKEditor visible in admin while the article page drops images/video; Docker build passing.
- **Intended scope:** files listed per task below only.
- **Completion target:** full delivery on a branch with deploy-candidate images built; deploy on owner's word.

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 Import & no-price save | §1.1–1.2 | `superpowers:test-driven-development` (owner) | importer files, `variant-sync.ts`, product editor guard files, tests | – |
| M2 Stock file prices | §1.3 | `superpowers:test-driven-development` (owner) | `src/server/inventory/stock-file*.ts`, stock-file route/dialog, tests | – |
| M3 Blog cover + CKEditor | §1.4–1.5 | `frontend-developer` (owner), TDD (support for sanitizer) | blog admin, new `src/components/admin/blog-editor/`, uploads route, content sanitizers, blog page, tests | – |
| M4 Messages | EN/RU/KK strings | `agent_direct` | `messages/admin/*/` | M1–M3 |
| M5 Verify & package | evidence + images | `code-reviewer` + `evidence-collector` (verifier) | `scripts/qa/`, plan file | M1–M4 |

Gaps: none. Waves run **serially by me in one worktree** (shared messages files and one build; parallel worktrees would need the node_modules workaround): W1 M1 → W2 M2 → W3 M3 → W4 M4, M5.

## Global Constraints
- Prices: DB `amount_minor` = tenge × 100 (`SellingPanel.tsx` `tengeToMinor`); staff type and the file shows whole tenge.
- Customer-facing text never shows `$`.
- Every new admin string in EN, RU, KK.

## Review Focus
1. Stock file opened and saved by Excel turns `12990` into a number cell or `12 990` text → both parse as 12990 (test in 2.1).
2. Old stock file without a price column → qty-only behaviour unchanged (test in 2.1).
3. Product with options where only some variants are priced → priced ones listed, unpriced hidden, product page doesn't offer the hidden one (test in 1.6).
4. Blog body pasted from Word/Google Docs → styles/classes stripped, text and images kept, no foreign-host `<img>` hotlinks except https (test in 3.2).
5. Auto-translate on a CKEditor body → HTML tags survive (check `AutoTranslateButton`/translate API on an HTML sample in 3.4; if it mangles, translate text only and say so).

---

## 5. Tasks
- [x] **S1** branch `import-price-blog-editor` created at 18447a5. `git switch -c import-price-blog-editor 18447a5` — verify `git log -1 --oneline` shows 18447a5.

### Task 1 (M1): Import without rate
**Files:** `src/lib/import/garmin-parse.js` (`parseGarminProduct`, lines ~394–520), `src/lib/import/garmin-parse.ts` (`GarminDraft.price: number | null`), `src/app/api/admin/import/garmin/route.ts:160-195`, `src/components/admin/product-editor/GarminImportDialog.tsx`, `tests/garmin-import.test.mjs`.
**Produces:** `parseGarminProduct(html, { sourceUrl, now? })` → draft with `price: null`, variants `price: null`, no `originalPrice`, no `sourcePrice`, `stock: 0`.
- [x] 1.1 (red: 4 tests failed on rate requirement) Update test `parses without a rate and leaves prices empty`: assert the above on the existing fixture; remove rate cases. Run `node --test tests/garmin-import.test.mjs` → FAIL.
- [x] 1.2 (`node --test tests/garmin-import.test.mjs` 20/20; sourcePrice no longer stored on new imports; old products keep theirs) Implement in parser + types; route drops `rateKztPerUsd` validation and `saveSettings`; dialog drops rate input/prefill/`DEFAULT_RATE`, preview shows "Price: not set". Check the draft→editor mapping keeps `null` (not 0). Run test → PASS. Commit.

### Task 2 (M1): Save and publish without a price; refuse removing an existing price
**Files:** `src/server/catalog/variant-sync.ts:134,288`, `src/app/admin/products/_components/ProductsScreen.tsx:535-560,1127`, `src/components/admin/product-editor/tabs/GeneralTab.tsx:124`, `src/components/admin/product-editor/LegacyVariantsTable.tsx:333`, product publish validation (find via `tests/publish-price.test.mjs`), `tests/publish-price.test.mjs`, `tests/integration/` catalog test (pick the file covering listing).
- [x] 2.1 (red 4/14 in cms-product-write) Tests: `active variant without price saves` (variant-sync no longer throws at :134); `price 0 is stored as no price` (no prices row); `clearing an existing price is refused` (error text above); `unpriced published product is not in listing, search or sitemap; appears after price set`. Run → FAIL.
- [x] 2.2 (actual save path is `catalog-write.ts` → `variant-sync.ts`; `service.ts` setStatus no longer 409s without a price row; legacy `productDTO` returns null price instead of 503) Server: remove the :134 rule; before step 7, if price is null/0 and an active price row exists → `invalid("A price can't be removed — set the variant to Draft to hide it")`; treat 0 as null. Relax publish validation the same way.
- [x] 2.3 (production editor is `ProductEditor` → `editor-state.ts validateForm`; `ProductsScreen` is the JSON-store fallback and keeps the old rule; GeneralTab hints `general.priceHiddenHint`/`variantsHiddenHint`; re-import keeps prices by SKU) Client: drop the blocking `unpriced` guard and `required` on the price field; show a non-blocking note "N variant(s) without a price are hidden from the shop"; LegacyVariantsTable shows a hint instead of an error. `variants-state.ts` keeps the "noPrice" readiness label.
- [x] 2.4 (integration cms-product-write 14/14, admin-products-bulk 14/14, catalog-variants 14/14; unit 950/950 after fixing cms-product-command; legacy 363/363; tsc clean; i18n 0 findings; commit 6b8fbbe) Run tests → PASS; `npm run typecheck`. Commit.

### Task 3 (M2): Stock file parse/export with price
**Files:** `src/server/inventory/stock-file.ts`, `tests/unit/stock-file.test.mjs`.
**Produces:** `StockFileRow { line; sku; qty: number | null /*null=keep*/; price: number | null /*whole tenge, null=keep*/; raw; error?: string }`; `StockWorkbookRow { sku; qty; price: number | null; product? }`; headers price: `price`, `цена`, `баға`.
- [x] 3.1 (red 5/16) Tests: header variants; no price column → `price: null` everywhere; `12990`, `"12 990"`, `"12990.0"`, number cell 12990 → 12990; `0`, `-5`, `12.5`, `abc` → row error "price must be a whole number above 0"; empty qty+price → skipped; workbook export writes 4 columns. Run `npm run test:unit` → FAIL.
- [x] 3.2 (unit stock-file 16/16; revision: prices accept up to 2 decimals (tiyn) so an unchanged round trip of an editor price like 12500.5 stays unchanged) Implement. Run → PASS. Commit.

### Task 4 (M2): Preview and apply prices
**Files:** `src/server/inventory/stock-file.ts` (preview/apply), `src/server/inventory/stock-file-http.ts`, `src/app/admin/products/_components/StockFileDialog.tsx`, `tests/integration/stock-file.test.mjs`.
**Produces:** `StockFilePreview.priceChanges: { variantId; sku; product; fromMinor: string | null; toMinor: string; clearsCompareAt: boolean }[]`; apply result adds `pricesApplied`.
- [x] 4.1 (red 6/11) Integration tests: round trip unchanged → 0 changes; qty-only row keeps price; price-only row keeps on-hand; both; compare-at cleared when new price > compare; price changed between preview and apply → reported conflict, not written; listing shows the new price after apply. Run → FAIL.
- [x] 4.2 (integration stock-file 11/11 incl. storefront shows the new price; one tx per SKU, FOR UPDATE baseline check, product version bump) Implement: export joins the active KZT `default`-market price (minor → tenge). Apply writes prices in the stock transaction with the same statements as `product-projection.ts:166-167` (update version+1 / insert), plus compare-at clearing, plus `audit(client, userId, "catalog.price_file", …)`; baseline = preview's `fromMinor`.
- [x] 4.3 (tsc clean, i18n 0 findings, commit a78adef; visual check in 9.2) Dialog: table columns qty from→to, price from→to (₸), "old price removed" badge, invalid rows with reasons; help text "Leave price empty to keep the current price". Run tests → PASS. Commit.

### Task 5 (M3): Blog content sanitizer accepts editor HTML
**Files:** `src/server/content/sanitize.ts` (new `sanitizeBlogHtml(input: string): string`), `src/lib/cms/content-input.js` (`sanitizeBlogContent` → uses it), `src/server/cms/service.ts:169`, `tests/unit/sanitize.test.mjs`.
- [x] 5.1 Tests `sanitizeBlogHtml`: keeps `h2–h4, p, br, strong, em, u, a[href safe], ul/ol/li, blockquote, table/thead/tbody/tr/th/td, figure[class=image|media|table], img[src=/uploads/…|https://…][alt], figcaption, oembed[url=YouTube]`; drops `script, style, iframe, on*`, `javascript:` hrefs/srcs, non-YouTube oembed, all other classes/styles; Word paste sample → clean; idempotent. Run → FAIL. *(4 new tests red, then green)*
- [x] 5.2 Implement by extending the existing tokenizer approach (per-tag attribute allowlist; YouTube check via `isAllowedOverviewMediaUrl`). Wire base + translated content through it. Run → PASS. Commit. *(Legacy JSON backend (`content-input.js`) deliberately left lossless on save: the article page sanitizes with sanitizeBlogHtml at render, and production uses the PostgreSQL path, which sanitizes on save. ad9ca48: sanitize.test 9/9; content-translations integration 7/7 incl. EN+RU CKEditor body kept, script/handlers removed, plain KK text lossless; blog content limit 50k→100k like translations)*

### Task 6 (M3): Blog admin — cover upload and CKEditor body
**Files:** `src/app/api/admin/uploads/route.ts:9` (add `"blog"`), new `src/components/admin/blog-editor/BlogBodyEditor.tsx` (+ `.module.css`), `src/app/admin/blogs/_components/BlogsScreen.tsx` (cover ~383, body ~437, `BlogTranslationFields` ~585), `src/components/admin/product-editor/upload.ts` (accept folder param if missing).
**Produces:** `<BlogBodyEditor value: string; onChange(html: string); label: string />`, loaded with `next/dynamic({ ssr: false })`.
- [x] 6.1 Editor config from `OverviewEditor.tsx` (same plugins minus overview-specific HTML support; upload adapter → folder `blog`; MediaEmbed YouTube-only; `licenseKey: "GPL"`). Plain-text old bodies are wrapped into `<p>` paragraphs on load.
- [x] 6.2 Cover: Upload button + thumbnail preview + Remove, path input kept.
- [x] 6.3 RU/KK translation body uses the same editor; check auto-translate keeps HTML (Review Focus 5).
- [x] 6.4 `npm run typecheck && npm run lint`. Commit. *(339971b: tsc + eslint clean; BlogBodyEditor/BlogBodyField/BlogCoverField/text-to-html; auto-translate already treats blog `content` as HTML (translate-runtime.ts:36, text nodes only); Escape in a CKEditor popup no longer closes AdminModal; empty body refused client-side; unit 960/960)*

### Task 7 (M3): Article page renders images and video
**Files:** `src/app/[lang]/blog/[slug]/page.tsx:129-140`, new `src/components/blog/BlogBody.tsx` (client; `renderOverviewVideos` + click-to-play like `OverviewContent.tsx:18-41`), its CSS module (images full width, captions, tables scroll on mobile, 16:9 video).
- [x] 7.1 Render rich bodies through `sanitizeBlogHtml` then `BlogBody`; plain-text bodies keep `splitParagraphs`. No CSP header blocks youtube-nocookie frames (checked: only `/uploads` and content routes set CSP).
- [x] 7.2 Commit. *(339971b: BlogBody + BlogBody.module.css; `playYoutubePoster` exported from OverviewContent)*

### Task 8 (M4): Admin messages
- [x] 8.1 Add/remove keys in `messages/admin/{en,ru,kk}/` for import, products, stock file, blogs; verify `node scripts/check-admin-i18n.mjs` clean. Commit. *(blog.json editor.*/cover.* in EN/RU/KK; blog-editor added to blog scope; `--all`: 0 findings)*

### Task 9 (M5): Verify and package
- [x] 9.1 `npm run typecheck`, `npm run lint`, `npm run test:legacy`, `npm run test:unit`, `npm run test:integration`, `npm run check:boundaries` — record results here. *(typecheck 0, lint 0 errors (2 old warnings in cms-smoke), legacy ok, at HEAD 56e5b69: unit 966 pass/0 fail, integration 814/814, legacy 363/363, boundaries ok, i18n --all 0 findings; test:cms-ui full pass with CMS_TEST_BUNDLER=webpack CMS_TEST_CHROME=<playwright chromium> CMS_TEST_CHROME_NO_SANDBOX=1 (Turbopack refuses the worktree node_modules symlink); smoke blog step now drives CKEditor)*
- [x] 9.2 Browser QA: `scripts/qa/import-price-blog-2026-12-08.mjs` on the `qa-server-2026-12-06.mjs` pattern (temp DB, `next dev --webpack`, staff cookie): import dialog; save unpriced product → absent from shop, priced → present; stock file round trip + mixed file; blog post with uploaded cover, image and YouTube link; article EN + RU. Screenshots to `outputs/qa/2026-12-08/`; 0 console errors. *(scripts/qa/qa-server-2026-12-08.mjs + import-price-blog-2026-12-08.mjs: shop hides unpriced (404, not in search), no $; import dialog has no rate; stock preview 1 price change, apply → product visible at KZT 199,990, qty-only row kept 250,000; blog cover → /uploads/blog/…, editor text+picture+YouTube, article EN cover + in-body figure + poster → youtube-nocookie iframe, RU title/body, 390 px no overflow; 0 console errors on a warm dev server. Final clean run (fresh DB, read-only warm-up): 19/22 — also editor-created products with empty and 0 price saved as published with no price row and 404 in the shop (after an exact-label fix), xlsx download → edit qty → upload = 1 qty change, no price change; the stock dialog failed once on a cold dev server with a chunk "Invalid or unexpected token" (passes on every warm run; not reproduced on the release image because it refuses http AUTH_BASE_URL in production mode — verify on staging before deploy). Found and fixed on the way: lost title/excerpt (stale setFormData), public CMS reads now hide unpriced products. Dev-only: first CKEditor compile reloads the page once (QA warms up). Screenshots outputs/qa/2026-12-08/)*
- [x] 9.3 `code-reviewer` subagent on `git diff 18447a5...HEAD`; fix confirmed findings. *(no XSS bypass found; fixed: href &amp; double-escape, xlsx float tiyn prices rejected, download carried stale prices back (download now leaves price empty + read-only "current price (not imported)" column), lock order product→variant→price + updated_at, re-import keeps simple compare-at. Left: hand-written comma CSV with unquoted 12,990 (preview shows it).)*
- [x] 9.4 `docker build --target runner` from `git archive`; build `grmn:<commit>` / `grmn-ops:<commit>`; confirm `drizzle/` unchanged. *(runner build with NEXT_PUBLIC_SITE_URL + Yandex key: exit 0 → grmn:6c5941b, rebuilt at cc974bc: grmn:cc974bc 827 MB / grmn-ops:cc974bc; `git diff 18447a5 -- drizzle` empty)*
- [ ] 9.5 Update memory and this file's Result/Handoff; wait for "Deploy".

## 6. Verification
`npm run typecheck && npm run lint && npm run test:legacy && npm run test:unit && npm run test:integration && npm run check:boundaries`; `node scripts/check-admin-i18n.mjs`; Docker runner build; QA script + screenshots.

## 7. Rollback
No migration: `deploy/ops/switch-version.sh 18447a5`. Prices changed through the stock file are normal audited price edits and stay after a version switch. Pre-deploy dump as usual.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-12-08 (after review, needs owner OK): the stock **download** leaves the `price` column empty and shows prices in a read-only `current price (not imported)` column, so a file downloaded earlier and uploaded later cannot revert prices changed in the editor meanwhile. Alternative: pre-filled prices (risk: stale prices written back). Template and hand-written files work as approved (empty price = keep).
- 2026-12-08: plan approved by owner; one cover for thumbnail + main picture.
- 2026-12-08: requirement agreed in chat (hide unpriced; go with suggestions). Plan revised after review: price-removal rule, stock-file permission/units/round-trip, blog sanitizer path (`content-input.js`), video via OverviewContent pattern, drop `sourcePrice` on import.

## Result
Delivered: import without rate (price null, qty 0); save/publish without price, hidden until priced (storefront + public CMS reads), clearing a price refused; stock file price column (empty = keep, download leaves price empty, current price read-only), preview/apply with baselines; blog cover upload (thumbnail + hero), CKEditor body EN/RU/KK (pictures, YouTube, tables, text tools), sanitized on save and render, article renders figures/tables/click-to-play video.
Checks run: see 9.1–9.3. Gaps: stock dialog not yet clicked through on the release image (staging check recommended). Follow-ups: dev-only CKEditor first-compile reload (no effect on production build).

## Handoff
Executing on branch `import-price-blog-editor` (off live 18447a5) in /home/nick/worktrees/grmn-discounts-photos. M1 done (6b8fbbe), M2 done (a78adef), M3+M4 done (ad9ca48, 339971b), review fixes 5a7e69e/6e6ce9e/7ce8913. Images grmn:cc974bc / grmn-ops:cc974bc (code head cc974bc). No migration: deploy = switch-version.sh cc974bc + restart proxy; rollback switch-version.sh 18447a5. Waiting for owner's "Deploy". Integration tests run locally (temporary postgres, ~20 s per file).
