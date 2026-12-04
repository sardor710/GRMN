# Compare page — Download PDF — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done | 5 | 20/20 | 2026-12-04 | Deployed to production 2026-12-04 (grmn:f6a4c0a); rollback switch-version.sh d283199 |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** a customer on `/compare` taps **Download PDF** and gets a beautiful, shareable comparison file of exactly the products they are comparing.
- **Why (owner):** "so they will have beautiful comparison file" — a clean branded document a customer can keep, forward or print.
- **Deliverables:**
  1. A "Download PDF" button on the compare page (shown only when ≥1 product is compared). It must not appear inside the PDF.
  2. A server route that builds the PDF from the same data as the page: `/[lang]/compare/pdf?item=…[&diff=1]` → `application/pdf`, `Content-Disposition: attachment`.
  3. PDF layout:
     - **Garmin logo** (the same vector logo as the site header) at the top.
     - **No website chrome:** no header/menu, footer, Shop/Add/remove buttons, search, "+" tile or grey placeholder slots.
     - **Columns = products compared:** 2 products → 2 columns, 3 → 3, etc. (the site always draws 5 slots; the PDF does not).
     - Per product: photo, name, variant/SKU, **price in ₸** (sale/original price as on the page; never `$`).
     - A small **"Prices as of <date>"** line (owner chose prices + date line).
     - The spec groups and rows; if `diff=1` (Differences only) is on, only the differing rows.
     - **Every page:** a small watermark-style **clickable link** to the same comparison at the bottom, and a **QR code at bottom right** that opens the same comparison.
- **Constraints:**
  - Built server-side with `@react-pdf/renderer` (vector PDF, selectable text, clickable links) + a QR library; no headless Chrome, no Docker/server changes (owner picked option 1).
  - EN / RU / KZ: the PDF uses the page's language; an embedded font with Cyrillic + Kazakh letters.
  - Prices only ₸/KZT, never `$` (owner rule). A legacy price with no KZT rate shows the page's own "price unavailable" treatment, never a guessed number.
  - Images: react-pdf embeds only JPG/PNG. Live catalog images are JPG/PNG; WebP/AVIF uploads are converted (or skipped with a neutral placeholder) — never a broken PDF.
  - Link/QR target = canonical absolute URL on `NEXT_PUBLIC_SITE_URL` (garmin.2well.cloud), with the locale prefix, `item=` list and `diff=1` if on; no search text.
  - Built on the live branch `legal-pages` (d283199); deploy only on the owner's "deploy" (always run compose from /home/nick/GRMN).
- **Non-goals:** emailing the PDF; customising the PDF (choosing rows); PDF for pages other than compare; changes to the on-screen compare layout beyond the button.
- **Assumptions (my calls, owner may correct):**
  - The PDF language = current page language; file name like `garmin-compare-<date>.pdf`.
  - Page size A4; portrait for 1–3 products, landscape for 4–5 so columns stay readable.
  - Products the server could not read (`unavailable`) are left out of the PDF.
  - The route is not indexed (`noindex`) and not added to the sitemap.
- **Open questions:** none blocking.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| A1 | Route returns a valid PDF (`%PDF-` header, `application/pdf`, attachment) for 1, 2 and 5 items, and a clean 400/redirect for 0 items | auto | integration/unit test + `curl -I` on staging |
| A2 | PDF with 2 products has exactly 2 product columns (no empty cells) | auto | test extracts PDF text / layout widths; manual screenshot |
| A3 | Every page carries the link annotation to the same compare URL and a QR whose decoded text equals that URL | auto | test reads PDF link annotations per page; QR decoded from a rendered page image |
| A4 | Garmin logo present; no header/footer/menu/button text (e.g. "Shop", "Add", "Return to shopping") | auto + manual | text extraction negative check; visual review |
| A5 | Prices in ₸ with "Prices as of" date line; no `$` anywhere | auto | text extraction |
| A6 | RU and KZ PDFs render Cyrillic/Kazakh letters (no tofu/blank) | manual + auto | text extraction contains e.g. "Ә/Қ/Ү"; rendered page image review |
| A7 | `diff=1` leaves only differing rows | auto | unit test against `isDifferentRow` |
| A8 | Button on the page downloads the file; button is not in the PDF | manual | headless browser (tools/browser) click + download |
| A9 | Typecheck, unit, integration tests and production build pass | auto | `npx tsc --noEmit`, `npm test`, `npm run test:integration`, docker build |

Manual spot checks: open 2-, 3- and 5-product PDFs (EN, RU, KZ) as page images and judge "beautiful": aligned columns, readable specs, logo crisp, link + QR on every page, nothing cut off across page breaks.

## 3. Anti-drift
- **Primary objective:** a customer gets a good-looking, correct, tailored comparison PDF in one tap, with a link/QR back to the same comparison.
- **Proxy signals (not success by themselves):** "route returns 200", "tests pass", "PDF opens". Success needs the rendered pages looked at, in all three languages, with 2 and 5 products.
- **Intended scope:** compare page button + PDF route + PDF document component + font/logo/QR assets + tests. Nothing else on the site changes.
- **Completion target:** full delivery on a branch off `legal-pages`, verified on staging; production deploy only after the owner says "deploy".

## 4. Modules and skill map
**Architecture:** a GET route handler builds the PDF on the server with `@react-pdf/renderer` from `getCompareItems` + `buildCompareRows` (the same reads as the page). Pure layout logic (columns, orientation, URL, rows, prices) lives in a plain `.ts` module so `node --test` can test it. The react-pdf document is a `.tsx` component. Images are fetched and normalised to PNG/JPEG with `sharp` (already in node_modules via Next). Fonts are Roboto TTF (Apache-2.0) in `public/fonts/pdf/`, which the Dockerfile already copies.
**Tech:** Next 16.2.1 route handler, React 19.2.4, `@react-pdf/renderer` ^4.9, `qrcode` ^1.5, `sharp`. Dev only: `pdfjs-dist` for tests.

| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 Layout logic | Pure, tested model of what the PDF shows | `superpowers:test-driven-development` (owner) | `src/lib/compare/pdf/model.ts`, `tests/unit/compare-pdf-model.test.mjs` | – |
| M2 PDF document + route | `/[lang]/compare/pdf` returns the PDF | agent_direct (lead), `superpowers:systematic-debugging` (support if react-pdf/Next bundling breaks) | `src/lib/compare/pdf/*`, `src/app/[lang]/compare/pdf/route.ts`, `public/fonts/pdf/`, `package.json`, `next.config.ts`, `messages/*.json` | M1 |
| M3 Button | "Download PDF" button on the page | `frontend-developer` practices (agent_direct, lead) | `src/components/CompareTool.tsx`, `tests/unit/compare-tool.test.mjs`, `messages/*.json` | M2 |
| M4 Verify + review | Evidence: PDFs looked at in EN/RU/KZ with 2/3/5 items, QR decoded, review done | `evidence-collector` practices (lead) + `code-reviewer` agent (verifier) | scratchpad only (+ fixes) | M3 |

Gaps: none. Waves are serial (each module feeds the next, and M2 and M3 both touch `messages/*.json`):
- Wave 1: M1 · Wave 2: M2 · Wave 3: M3 · Wave 4: M4

## Global constraints
- Prices only ₸/KZT via `formatKzt` (`src/lib/money.ts`); never `$`. Unconverted legacy price → `formatUnconverted` (number with no sign), exactly as the page does. `null` price → "—".
- The PDF has no site chrome. Allowed text: logo, title, product names/variant labels, prices, "Prices as of", spec groups/rows, footer link.
- Link/QR URL = `localizedUrl("/compare", locale)` + `?` + `compareSearch(items, { onlyDifferences })` (no `q=`). Absolute, on SITE_URL.
- Maximum 5 items (`COMPARE_MAX_ITEMS`); 0 readable items → 303 redirect to the compare page (same query).
- Branch `compare-pdf` off `legal-pages` d283199, in worktree /home/nick/worktrees/grmn-discounts-photos.

## Review focus
1. A product image that is WebP/AVIF, 404s or times out → the PDF still renders, with a neutral grey box. Tested in M2 (`loadPdfImage`).
2. A very long spec value or many rows → rows wrap and break across pages; the header row of product names repeats on each page (`fixed`). Checked in M4 with the 5-item EN PDF.
3. A query with 6+ `item=` values or junk → the same parsing as the page (`parseCompareItems`, max 5). Tested in M1.
4. Kazakh letters (Ә Ғ Қ Ң Ө Ұ Ү Һ І) render. Tested in M2 (pdfjs text contains "Қ" for a kk fixture) and looked at in M4.
5. An item whose read failed (`unavailable`) → left out, and the PDF still renders with the rest. Tested in M2.

## 5. Tasks
### M1 — Layout model (wave 1, owner: `superpowers:test-driven-development`)
Files: create `src/lib/compare/pdf/model.ts`, `tests/unit/compare-pdf-model.test.mjs`.
Produces:
```ts
export interface PdfColumn { name: string; variantLabel: string | null; image: string; price: string; original: string | null }
export interface PdfModel { orientation: "portrait" | "landscape"; columns: PdfColumn[]; groups: CompareGroup[]; url: string; fileName: string; pricesAsOf: string }
export function buildPdfModel(input: { items: CompareItem[]; groups: CompareGroup[]; locale: Locale; onlyDifferences: boolean; now: Date; siteUrl?: string }): PdfModel
export function pdfOrientation(count: number): "portrait" | "landscape"   // ≤3 portrait, 4–5 landscape
export function pdfFileName(now: Date): string                            // "garmin-compare-2026-12-01.pdf" (UTC+5 Almaty date)
```
- [x] (evidence: failed first — module missing) Write failing tests: orientation 1/2/3 → portrait, 4/5 → landscape; 2 items → `columns.length === 2` and every row in `groups` has `values.length === 2`; `onlyDifferences` keeps only `isDifferentRow` rows and drops empty groups; `url === "https://garmin.2well.cloud/ru/compare?item=a~A1&item=b~B1&diff=1"` for ru + diff (kk → `/kz/`); prices: `{minor:"40000000"}` ru → contains "₸", en → "KZT", never "$"; with `compareAt` higher → `original` set; unconverted → no currency sign; `pricesAsOf` is a localized date string; variant label taken from `item.variants` for the chosen sku, null when no variants. — verify: `node --conditions=react-server --test tests/unit/compare-pdf-model.test.mjs` FAILS (module missing)
- [x] (evidence: `compare-pdf-model.test.mjs` 9/9 pass) Implement `model.ts` (pure; imports only `compare-items`, `money`, `i18n/seo-core`). — verify: same command PASSES
- [x] Commit `feat(compare-pdf): layout model` (b97f7b3)

### M2 — PDF document + route (wave 2, owner: lead)
Files: create `src/lib/compare/pdf/ComparePdfDocument.tsx`, `src/lib/compare/pdf/images.ts`, `src/lib/compare/pdf/render.ts`, `src/app/[lang]/compare/pdf/route.ts`, `public/fonts/pdf/Roboto-{Regular,Medium,Bold}.ttf` + `LICENSE`, `tests/integration/compare-pdf.test.mjs`. Modify `package.json`, `next.config.ts` (add `serverExternalPackages: ["@react-pdf/renderer"]` if the build needs it), `messages/{en,ru,kk}.json` (`Compare.pdfPricesAsOf`, `Compare.pdfFooter`, `Compare.pdfScan`).
Interfaces: `loadPdfImage(src: string, origin: string): Promise<Buffer | null>` (relative → read `public/` file first, else fetch `origin+src`; absolute → fetch with 5 s timeout; JPEG/PNG passed through; else `sharp(...).png()`; any failure → null). `renderComparePdf(model: PdfModel, labels: { pricesAsOf: string; footer: string; scan: string }): Promise<Buffer>`.
- [x] (evidence: @react-pdf/renderer 4.9.2, qrcode 1.5.4, pdfjs-dist 6.5.438; Roboto 3 classic v3.016 hinted TTF — license is OFL-1.1 (not Apache), OFL.txt added; fontkit: Ә Ғ Қ Ң Ө Ұ Ү Һ І ₸ all present) `npm i @react-pdf/renderer@^4.9 qrcode@^1.5 && npm i -D pdfjs-dist @types/qrcode`; download Roboto TTF from google/fonts (apache/roboto static) into `public/fonts/pdf/`. — verify: `npm ls @react-pdf/renderer qrcode` ok, TTFs contain the glyph "Қ" (fontkit check)
- [x] (evidence: placed in `tests/unit/compare-pdf-render.test.mjs` — needs no DB; renders in a child process without `--conditions=react-server` via `tests/helpers/render-compare-pdf.mjs`, because react-pdf needs the client React build; 4/4 pass) Write failing integration test `compare-pdf.test.mjs`: render a 2-item model and a 5-item model via `renderComparePdf`; with pdfjs assert: starts with `%PDF-`; page 1 text has the product names, "₸" and the pricesAsOf line, no "$", no "Shop"/"Return to shopping"/"Add"; **every** page has a Link annotation whose `url` equals `model.url`; every page has one image XObject more than the product photos on it (the QR); kk model text contains "Қ"; image loader returns null for a 404 URL and a webp buffer becomes PNG. — verify: `node --conditions=react-server --test tests/integration/compare-pdf.test.mjs` FAILS
- [x] (evidence: written as `render.ts` with createElement so node loads it; sample 2/5-item EN + 2-item KZ PDFs rendered to PNG and looked at; QR decoded = URL on every page; fixed: group title orphaned at page end, underlined QR label) Implement `ComparePdfDocument.tsx`: A4 page in `model.orientation`; `fixed` top bar with the Garmin logo (`<Svg><Path d={GARMIN_LOGO_PATH}>` from `src/components/icons.tsx`, black) + title; `fixed` product header row (photo, name, variant, price, struck original); spec groups as tables (group title band, label cell spanning full width above the values like the site, then N equal value columns); `fixed` footer: light-grey link text (`<Link src={url}>`) left, QR (`qrcode.toDataURL(url, { margin: 0 })`, 56 pt) bottom right, page number "n / N". Style: Roboto, black/greys, thin #dcdcdc rules, Garmin-clean. — verify: test PASSES
- [x] (evidence: tsc clean; `serverExternalPackages: ["@react-pdf/renderer"]` added; live check moved to M4 staging — no local DB/.env.local in this worktree) Implement `route.ts` `GET` (runtime nodejs, dynamic): `initPageLocale`-equivalent locale from params; `parseCompareItems(searchParams)`, `getCompareItems`, `buildCompareRows(..., tc("specs"))`, `buildPdfModel`, `renderComparePdf`; 0 items → 303 to `/{lang}/compare?{same query}`; response headers `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="<fileName>"`, `Cache-Control: private, no-store`, `X-Robots-Tag: noindex`. — verify: `npm run dev`, `curl -s -D- "localhost:3000/en/compare/pdf?item=<a>&item=<b>" -o /tmp/x.pdf` → 200 + `%PDF-`; with no items → 303
- [x] (13dd22f; tsc + eslint on new files clean) `npm run typecheck && npm run lint` clean; commit `feat(compare-pdf): server-built comparison PDF`

### M3 — Button (wave 3, owner: lead)
Files: modify `src/components/CompareTool.tsx`, `messages/{en,ru,kk}.json` (`Compare.downloadPdf`: "Download PDF" / "Скачать PDF" / "PDF жүктеу"), `tests/unit/compare-tool.test.mjs`.
- [x] (evidence: failed first, 'button rendered') Failing test in `compare-tool.test.mjs`: with 2 items the tool renders a link `data-compare-pdf` whose href is `/en/compare/pdf?item=fenix-8~F8-47&item=band~B-1` (plus `&diff=1` when the differences toggle is on) and `download` attribute; with 0 items no such link. — verify: `npm run test:unit` FAILS on that test
- [x] (evidence: compare-tool.test.mjs 23/23; a product without variants is `item=band` with no sku, as on the page) Add the link next to the "Show only differences" control, styled as the site's outline button (`g-btn`), download icon from lucide; href built with `compareSearch(items, { onlyDifferences })` and the current locale path. — verify: test PASSES, `npm run test:unit` all green
- [x] Commit `feat(compare-pdf): download button` (bdead29)

### M4 — Verify + review (wave 4, verifier: `code-reviewer` agent)
- [x] (evidence: see M5 rows — typecheck clean, lint 0 errors, unit 803/0, integration 729/729, legacy 351/351, boundaries pass) Full checks: `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run test:integration` (needs local DB as before), `npm run check:boundaries`. Record counts.
- [x] (evidence: grmn:bdead29 then grmn:baaaa94 built from git archive with 2well origin + Yandex arg; staging env → grmn:baaaa94 (backup env.bak-feff097-pre-compare-pdf); 10 PDFs 2/3/5 × en/ru/kz + en-5 diff all 200 application/pdf, attachment filename garmin-compare-2026-12-01.pdf, no-store, X-Robots noindex; 0 items → 303 compare page) Build app image `grmn:<commit>` (2well origin + Yandex build args, as in memory) and run it on staging (`grmn-staging`, 127.0.0.1:58444 Host staging.grmn.internal). Download PDFs for 2, 3, 5 items × en/ru/kz (+ diff=1 once) into the scratchpad.
- [x] (evidence: 248/248 pages across 10 PDFs: QR decodes (render scale 3) to the exact compare URL, one link per page = same URL, no `$`, no raw item= text; pages en-2 14, en-5 26, ru-5 42, kz-5 41, en-5-diff 19; looked at en/ru/kz pages; Chromium click on /ru/compare → button 'Готовим PDF…' aria-busy, download garmin-compare-2026-12-01.pdf %PDF-; phone width (iPhone 13) button visible. Burst of 7: gate 503s, but queued requests waited up to 54 s (one nginx 504) → queue cut to 2 + skip aborted (5260e45). Storefront page 0.6 s → 4.1 s while a 12 s RU-5 render runs (react-pdf max event-loop stall 94 ms but many slices) → owner decision: worker thread (new module) or accept) Render every page to PNG with pdfjs in Playwright (`/home/nick/tools/browser`), look at each image; decode the QR on each page with `jsqr` and compare with the URL. Click the button in the browser and confirm a download arrives.
- [x] (evidence: code-reviewer: no important bugs; fixed should-fix 1 bad % path, 2 /uploads read from UPLOAD_DIR (unit test with unreachable origin), 4 30 s deadline + 5 min/20 MB PDF cache, nits 6 busy message, 7 sr-only status; 3 sharp confirmed in image. e72187d on staging: repeat download 0.47 s identical bytes; en-3 p1 4 images (3 photos incl. /uploads Venu 4 + QR); en-3 16/16, kz-5 41/41, ru-2-diff 4/4 pages QR+link ok; integration 729/729, unit 798 pass 0 fail, boundaries pass) Dispatch `code-reviewer` on `git diff d283199..HEAD`; fix confirmed findings (one repair per finding), rerun checks.
- [x] (evidence: Result filled 2026-12-04; staging stopped) Fill Result, stop staging, report to the owner. No production deploy without "deploy".

### M5 — Render in a worker thread (wave 5, owner: lead; approved by owner 2026-12-04)
- [x] (evidence: 0c2fc47 — document.mjs, worker.mjs, render.ts client; gate signal) Move the react-pdf document into plain JS `src/lib/compare/pdf/document.mjs` (no TS, no logo/QR imports: both are passed in) and add the worker entry `src/lib/compare/pdf/worker.mjs`. `render.ts` becomes the main-thread client: QR made in the main thread, one long-lived worker (`execArgv: []`, so no react-server condition), jobs by id, ref'd only while busy, `AbortSignal` terminates the worker (a timed-out render really stops). Gate passes an AbortSignal that fires at its deadline.
- [x] (evidence: PDF unit tests 21/21; tick test discriminates: same layout in main thread 3/131 ticks, worker 133/167; unit 802 pass 0 fail 1 skip; legacy 351/351; typecheck clean, lint 0 errors; boundaries pass) Tests: render tests call `renderComparePdf` directly (child-process helper removed); new test: main event loop lag stays < 150 ms during a 5×60-row render; new test: an aborted render rejects and the next render still succeeds; gate test: signal fires on timeout.
- [x] (evidence: local next build: .next/standalone has src/lib/compare/pdf/{worker,document}.mjs + node_modules/@react-pdf/*, yoga-layout, fontkit, pdfkit, react; worker rendered a PDF from that folder; image grmn:0c2fc47 has them under /app) Standalone: `outputFileTracingIncludes` for the route brings document.mjs + worker.mjs and @react-pdf/renderer with its deps into `.next/standalone`; prove by running the built standalone server and downloading a PDF.
- [x] (evidence: staging env → grmn:0c2fc47. During one RU-4 render (12.8 s): /ru 0.10–0.20 s (was 9.2 s), product 0.30 s, compare 1.06 s (idle 0.81). Burst of 5 PDFs: 3×200 + 2×503 (gate), pages 0.05–1.07 s with one 2.05 s at burst start (was 12.5 s). en-3 16/16, kz-3 18/18, ru-2-diff 4/4 pages QR+link ok, no $, photos on p1 (3+QR). App mem 449 MiB after renders. Advisor review → fix f6a4c0a: each worker has its own job map (a dying worker no longer fails the next render after a timeout; new overlap test fails on 0c2fc47, passes now). grmn:f6a4c0a on staging: RU-5 (583 rows) 200 in 15.9 s (render 14.9 s) while /ru 0.08–0.15 s, product 0.31–0.39 s; KZ-5 200 (11.6 s); ru-5 42/42, kz-5 41/41 pages QR+link ok, no $; mem 455 MiB; integration 729/729 (on 0c2fc47; f6a4c0a only changes render.ts + its unit test), unit 803 pass 0 fail) Staging re-measure with grmn:<commit>: home page time while a 4–5 product RU PDF renders and during a burst (target: close to idle 0.3–0.6 s); QR/link sweep on one PDF per language; full checks.

## 6. Verification
`npm run typecheck` · `npm run lint` · `npm run test:unit` · `npm run test:integration` · `npm run check:boundaries` · docker build of the app image · staging download of 2/3/5-item PDFs in en/ru/kz with page images reviewed and QR decoded on every page.

## 7. Rollback
All changes are additive on branch `compare-pdf`. Code: `git reset --hard d283199` on that branch only. Production (after a deploy): `switch-version.sh d283199` (no migration, nothing stored). Staging: point back to the previous env file. Unrelated dirty files elsewhere (`/home/nick/GRMN` plan file, `.claude/worktrees/`) are not touched.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|
| ~~M4~~ resolved by M5 (0c2fc47) | Measured on staging e72187d: while ONE PDF renders (4 products RU, 10.6 s) the home page took 9.2 s (idle 0.3 s); during a 5-request burst a compare page took 12.5 s. react-pdf layout effectively blocks the app's single Node process. Not safe to deploy as is. | Owner: approve M5 = render in a worker thread (main thread stays free), then re-measure — APPROVED 2026-12-04, being done in M5 | 2026-12-01 |

## Revisions
- 2026-12-04: owner approved M5 ("yes, add the worker thread"): new module = worker thread for the PDF render.
- 2026-12-01 (execution, no scope change): advisor review → measured stall, added render gate, busy button, robots/nofollow, wider label column, larger QR + short footer text; RU/KZ 5-item PDFs have ~580 rows vs 388 EN because some products' translated spec labels don't match (same on the web compare page; catalog data, not in scope).
- 2026-12-01 (execution notes, no scope change): `npm i` replaced this worktree's tracked `node_modules` symlink (→ /home/nick/GRMN/node_modules) with a real folder; the shared folder is untouched and the symlink deletion is NOT committed.
- 2026-12-01: requirement drafted (owner: prices + date line; option 1 server-built PDF).
- 2026-12-01: requirement approved by owner; plan drafted.
- 2026-12-01: plan approved by owner; executing on branch `compare-pdf`.

## Result
Delivered: Download PDF button on /{lang}/compare (en/ru/kz) → GET /{lang}/compare/pdf: Garmin logo, only compared products (2 → 2 columns), photos, ₸ prices + "Prices as of" date, diff filter carried over, link + QR to the same comparison on every page, no site chrome; rendered in a worker thread (site stays fast), one render at a time + 5 min cache + 30 s deadline that stops the worker.
Checks run: unit 803/0, integration 729/729, legacy 351/351, typecheck, lint, boundaries; staging grmn:f6a4c0a: QR/link on every page of 2–5 product PDFs in all languages, page timings during renders.
Gaps: none for the request. DEPLOYED 2026-12-04 on owner's "deploy": live grmn:f6a4c0a / grmn-ops:f6a4c0a (env bak production.env.bak-d283199-pre-compare-pdf, dump predeploy-compare-pdf-d283199.dump); live checks: en-3 16/16, ru-5 42/42, kz-2-diff 4/4 pages QR+link, no $, pages 0.08–0.43 s during a 12.4 s render.
Follow-ups: RU/KZ catalog spec labels don't match across some products (~583 rows vs 388 EN), same on the web compare page.

## Handoff
Branch `compare-pdf` (worktree /home/nick/worktrees/grmn-discounts-photos, off live d283199, local, not pushed) at f6a4c0a + plan edits: feature complete; M5 moved the render into a worker thread (src/lib/compare/pdf/worker.mjs + document.mjs, loaded by path from process.cwd(); traced via outputFileTracingIncludes). Verified on staging with grmn:f6a4c0a (staging now stopped; env points to f6a4c0a (env backup env.bak-feff097-pre-compare-pdf) and the stall is gone. Next: owner says "deploy" → set production APP_IMAGE grmn:f6a4c0a per memory (rollback switch-version.sh d283199), then stop staging. Worktree node_modules is a real folder (tracked symlink deletion left uncommitted).
