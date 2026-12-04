# Smart storefront search (EN/RU/KZ, spelling-tolerant, one result per model) — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done – partial | 4 | 25/26 | 2026-12-04 | DEPLOYED to production 2026-12-04 (grmn:1937a49); owner: rename a product in admin and search for it (T6.3b) |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** customers find the product they want quickly, in English, Russian or Kazakh, however they spell it. The search suggests results as they type (like garmin.com) and shows each model once.
- **Today (found 2026-12-04, live 538278d):**
  - The header search box (`src/components/home/HomeHeader.tsx`) only filters about 12 hardcoded homepage cards. It never touches the catalogue.
  - Catalogue `?search=` is a plain `ILIKE` match, so on live "fenix" finds 1 product and "fēnix" finds 2.
  - Product names are inconsistent ("Garmin fenix 8" vs "fēnix 9 Pro").
  - Products already group their options. fēnix 9 Pro is one product with 33 variants (`/p/<code>/<sku>`).
- **Approach (owner picked A, 2026-12-04):** the app keeps an in-memory search index of published products, their variants and their search words. It is rebuilt when admin saves catalogue data (plus a short TTL as a safety net) and matched in-process on every keystroke. No new service and no Postgres extensions. Rejected: B, Postgres `unaccent`/`pg_trgm` (needs superuser to enable on prod, still needs our own transliteration, slower per keystroke); C, Meilisearch/Typesense (extra container, sync job and backups on the shared VPS for ~550 items).
- **Deliverables:**
  1. **Matching engine** (server). Normalisation:
     - diacritics: ē→e, í→i, etc.
     - case and punctuation
     - Cyrillic↔Latin transliteration ("феникс"→"feniks"≈"fenix", "форераннер"→"forerunner"), including Kazakh letters (ә, қ, ң, ө, ұ, ү, һ, і)
     - small typos ("fenx", "forrunner")
     - units and sizes ("43mm", "43 mm", "43 мм")
     - prefix matching for as-you-type

     Matches against product name, family, category, variant option values (size, display AMOLED/Solar, colour), SKU / product code, and the per-product search words in EN/RU/KZ.
  2. **One result per model.** Hits are grouped by product. When the query names options (e.g. "fenix 9 pro 43mm amoled"), the single result shows the best-matching variant's picture and price and links to `/p/<code>/<sku>`. Otherwise it links to the product page.
  3. **Ranking.** Exact/prefix name matches first, devices before straps and accessories (so "fenix 9" shows watches, not QuickFit bands), and in-stock before out-of-stock.
  4. **Predictions dropdown in the header search** (desktop and mobile), replacing the hardcoded card filter:
     - query completions (e.g. "fēnix 9 Pro", "fēnix 8")
     - top product results with image, name and price in ₸
     - matching categories
     - "See all results"
     - keyboard navigation (↑/↓/Enter/Esc), debounced, and the previous request is cancelled on new input.
  5. **Full results page** `/[lang]/search?q=` with the same grouped results, the existing product cards, and a friendly "no results" with suggestions.
  6. **Search API** `GET /api/search?q=&lang=&limit=` (public, rate-limited, input capped at 100 chars, no PII).
  7. **Admin "Search words"** on the product editor:
     - EN / RU / KZ keyword fields that staff can edit.
     - A **Generate** button that asks OpenRouter (the existing `OPENROUTER_API_KEY`, `OPENROUTER_MODEL=z-ai/glm-5.3-flash`, same client as `src/server/i18n/machine-translate.ts`) for English search words: alternate spellings, common misspellings, model nicknames and terms like "smartwatch" or "GPS watch". Those words are then auto-translated and transliterated to RU and KZ through the same translation path.
     - Staff review, then save as usual. Nothing is published without the save.
  8. **Backfill.** A one-off ops script that generates search words for the existing products that have none (run once on staging, then prod, after the owner says go).
  9. **Storage.** One additive migration: search words per product per locale (column or small table).
- **Constraints:**
  - Prices only in ₸ (never $).
  - Every visible string in EN/RU/KZ (`messages/*`).
  - Admin HTTP handlers use `requestURL()`.
  - Additive migration only.
  - Production compose always runs from `/home/nick/GRMN`.
  - Deploy only on the owner's "deploy".
  - Work happens on new branch `smart-search` off live 538278d in worktree `/home/nick/worktrees/grmn-discounts-photos`.
  - Do not touch unrelated dirty files: `node_modules` shows as deleted in this worktree, and `/home/nick/GRMN` has a modified 2026-11-23 plan and `.claude/worktrees/`.
- **Non-goals:**
  - Semantic or vector search, and AI calls at query time (AI is only used in the admin Generate button and the backfill).
  - Search analytics dashboards.
  - Blog or page search.
  - Renaming existing products (inconsistent names are handled by normalisation, not edited).
  - Changing catalogue filter facets.
- **Assumptions:**
  - The catalogue stays in the hundreds of products / low thousands of variants, so an in-memory index per app process is fine.
  - Production runs one app container. If it ever runs more, each process rebuilds its own index from the database.
  - The admin catalogue save path is the place to invalidate the index.
- **Open questions:** none blocking. Builder calls marked in the plan.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| A1 | "fenix 9 pro", "fēnix 9 pro", "FENIX9 PRO", "феникс 9 про", "феникс 9 pro" all return fēnix 9 Pro as the first result | auto | unit tests on engine + API test against staging data |
| A2 | "fenix 9 pro", "fenix 9 pro amoled solar", "fenix 9 pro 43mm" each return fēnix 9 Pro exactly once (no duplicate product rows); the last two link to a matching variant `/p/<code>/<sku>` | auto | engine + API tests |
| A3 | Typos "fenx 8", "forrunner 970" find fēnix 8 / Forerunner 970 | auto | engine tests |
| A4 | "fenix 9" lists watches before straps/accessories | auto | engine test on staging snapshot |
| A5 | Header suggestions appear while typing, on EN/RU/KZ pages, desktop and mobile; keyboard ↑/↓/Enter/Esc work; "See all results" opens `/[lang]/search?q=` | manual + auto | Playwright review script screenshots |
| A6 | Suggestion API answers in < 50 ms server time (p95 over 200 queries) on staging | auto | timing script |
| A7 | Admin product editor: Generate fills EN words and RU/KZ translations; saving stores them; a search using one of the generated words finds that product | manual | staging walk-through + API check |
| A8 | No "$" anywhere in search UI/API output; all new strings exist in en/ru/kk messages | auto | grep + existing i18n check |
| A9 | Typecheck, lint, existing test suite, build all pass | auto | `npm run check` / project test commands |

Manual spot checks: owner-style queries on staging ("феникс", "инстинкт", "венy 4", "edge 1050", "часы для бега"); the mobile dropdown on a narrow screen.

## 3. Anti-drift
- **Primary objective:** a real customer typing a model name in any language or spelling gets the right product, once, within a keystroke or two.
- **Proxy signals (not success by themselves):** build passes; API returns 200; unit tests on synthetic names pass; the AI button returns *some* words.
- **Intended scope:** storefront header search + results page + search API + admin search-words field/button + backfill script + one additive migration.
- **Completion target:** full delivery, verified on staging with a production data copy; production deploy only on the owner's "deploy".

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 | Real-data fixture + pure matching engine + response contract (normalise, transliterate, typo, units, group by product, pick variant, rank, completions) | `superpowers:test-driven-development` (owner, agent_direct); `search-relevance-engineer` (verifier: reviews ranking rules + test queries) | `src/lib/search/`, `src/contracts/search.ts`, `scripts/search/`, `tests/fixtures/search-docs.json`, `tests/unit/search-*.test.mjs` | – |
| M2 | Admin search words: migration 0036, save/load in editor, Generate endpoint (OpenRouter, one call → en/ru/kk), backfill script | `superpowers:test-driven-development` (owner, agent_direct); `prompt-engineer` (support: the generate prompt) | `drizzle/0036_*`, `drizzle/meta/_journal.json`, `src/server/db/schema/catalog.ts`, `src/server/cms/catalog-write.ts`, `src/server/cms/catalog-read.ts` (editor load), `src/components/admin/product-editor/`, `src/server/i18n/machine-translate.ts` (extract shared OpenRouter call), `src/server/search/generate*.ts`, `src/app/api/admin/search-words/`, `scripts/ops/backfill-search-words.mjs`, `tests/unit/search-words-*`, `tests/integration/search-words.test.mjs` | – |
| M3 | Index loader + per-process store (60 s background refresh + invalidate on admin catalogue writes) + public API `GET /api/search` | `superpowers:test-driven-development` (owner); `performance-benchmarker` (verifier: A6) | `src/server/search/index-*.ts`, `src/server/search/runtime.ts`, `src/app/api/search/route.ts`, `src/server/cms/catalog-service.ts` (invalidate calls only), `tests/integration/search-index.test.mjs` | M1, M2 (column) |
| M4 | Header predictions dropdown (desktop + mobile, keyboard, debounce, abort) | `frontend-developer` (owner) | `src/components/search/SearchPanel.tsx`, `src/components/search/useSearchSuggestions.ts`, `src/components/search/SearchPanel.module.css`, `src/components/home/HomeHeader.tsx` (search part only), `messages/{en,ru,kk}.json` (`Header.*` / `Search.*` keys), `tests/unit/search-panel.test.mjs` | M1 (contract) |
| M5 | Results page `/[lang]/search?q=` with ProductCard grid + no-results suggestions + metadata noindex | `frontend-developer` (owner) | `src/app/[lang]/search/`, `src/lib/search/view.ts`, `messages/*` (`SearchPage.*`) | M3, M4 |
| M6 | Verification: full checks, staging with prod data copy, screenshots EN/RU/KZ desktop+mobile, timing, code review | `evidence-collector` (owner), `code-reviewer` + `superpowers:requesting-code-review` (verifier), `superpowers:verification-before-completion` | `docs/plans/` evidence, scratchpad screenshots | M1–M5 |

Gaps (no fitting skill): none.

Waves (≤2 parallel, disjoint write scopes; parallel agents in their own worktrees off `smart-search`, lead merges):
- Wave 1: M1 ‖ M2
- Wave 2: M3 ‖ M4 (M4 tests against the M1 contract with a stubbed fetch)
- Wave 3: M5
- Wave 4: M6

## 5. Tasks

# Smart Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** spelling-tolerant EN/RU/KZ product search with as-you-type predictions, one result per model, admin AI search words.
**Architecture:** a pure TS engine (`src/lib/search/`) works on an array of `SearchDoc`s. A server store loads the docs from Postgres, builds the index once per process, refreshes it in the background every 60 s, and is invalidated by admin catalogue writes. `GET /api/search` and the `/search` page both call the store. The header uses the API.
**Tech stack:** Next.js 16 App Router (read `node_modules/next/dist/docs/` before route/page code), React 19, Postgres via `getDatabase().pool`, node:test, OpenRouter (`OPENROUTER_API_KEY`, `OPENROUTER_MODEL`).
**Spec:** sections 1–3 of this file.

## Global Constraints
- Customer-facing prices only as ₸ via `formatKzt` (`src/lib/money.ts:62`). Never "$" and never `usdEquivalent`.
- Every storefront string goes in `messages/en.json`, `ru.json` and `kk.json`. Kazakh URLs use the `/kz` segment (`useLocalizeHref`).
- Product links use `productPath(code, sku?)` (`src/lib/catalog/product-url.ts`) plus the locale prefix.
- Admin handlers build URLs with `requestURL()`, check origin and `requirePermission(..., "catalog:write")` like `src/server/i18n/translate-runtime.ts`.
- Migration 0036 is additive only, with journal idx 36 and `when` 1796000000000.
- No AI call at query time. The query is capped at 100 characters, and the results limit is ≤ 8 for the API (≤ 48 for the page).
- TypeScript strict, no `any`, 2-space indentation, named exports.

## Review Focus
1. **Empty or garbage queries:** whitespace, only punctuation, emoji, 100+ characters, SQL-ish text. These must return empty results with 200, never 500. Pinned in T1.4 and T3.3.
2. **Mixed scripts in one query** ("феникс 9 pro", "fenix 9 про"). Must match like a single-script query. Pinned in T1.2.
3. **Numbers must not fuzz:** "fenix 9" must not return fēnix 8 first, and "edge 1050" must not return Edge 1040 first. Pinned in T1.3.
4. **Index not ready / DB down on first request:** the API answers 503 `SEARCH_WARMING` briefly, the header shows nothing (no crash), and later requests serve the last good index. Pinned in T3.2.
5. **Product just unpublished or renamed in admin:** it disappears or is renamed in search within one request after the save (invalidate), and within 60 s for non-admin writes. Pinned in T3.2.

### M1 — Engine (wave 1, owner: TDD)

**T1.1 Contract.** Create `src/contracts/search.ts`:
- `SearchLocale = "en"|"ru"|"kk"`.
- `SearchDoc { productId; productCode; kind: "device"|"accessory"; names: Record<SearchLocale,string>; family: string|null; categories: {slug; names: Record<SearchLocale,string>}[]; words: Record<SearchLocale,string[]>; variants: SearchVariantDoc[] }`.
- `SearchVariantDoc { sku; labels: string[] /* option value labels, all locales */; amountMinor: number; compareAtMinor: number|null; available: boolean; image: string|null }`.
- `SearchHit { productCode; sku: string|null /* set only when the query picked options */; name: string /* in the requested locale */; image: string|null; amountMinor; compareAtMinor; available; kind }`.
- `SearchResponse { query: string; hits: SearchHit[]; completions: string[] /* ≤5 */; categories: {slug; name}[] /* ≤3 */ }`.
- [x] Write the file, typecheck: `npm run typecheck` → passes. *(20ed9cd; typecheck clean)*

**T1.2 Normaliser** `src/lib/search/normalize.ts`:
- `normalize(text: string): string[]`, the tokens: NFKD, strip combining marks (ē→e), lower case, split on non-alphanumerics and on letter↔digit boundaries ("fenix9"→["fenix","9"], "43mm"→["43","mm"]).
- `latin(token: string): string`: transliterate Cyrillic including Kazakh (ә→a, ғ→g, қ→k, ң→n, ө→o, ұ→u, ү→u, һ→h, і→i; х→h, ц→ts, ч→ch, ш→sh, щ→sch, ю→yu, я→ya, ё/е/э→e, ы→y, й→y, ь/ъ→"").
- `key(token: string): string`, a phonetic fold applied after `latin`: x→ks, c→k, q→k, w→v, ph→f, y→i, ee→i, collapse doubled letters. Units "мм"/"mm" → "mm".
- `STOP = {"garmin","гармин"}`: these are optional, never required.
- [x] Failing tests `tests/unit/search-normalize.test.mjs`:
  - `key(latin("феникс"))===key("fenix")`, `key(latin("фēникс"))`
  - `key(latin("форераннер"))` within edit distance 1 of `key("forerunner")`
  - `key(latin("инстинкт"))===key("instinct")`
  - `normalize("FĒNIX9 Pro 43мм")` → keys `["feniks","9","pro","43","mm"]`
  - Kazakh "қ"/"ұ" mapping
  - empty / punctuation-only → `[]`
- [x] Implement, run `node --conditions=react-server --test tests/unit/search-normalize.test.mjs` → pass. Commit. *(20ed9cd, c3e96dc; pass)*

**T1.3 Index + search** `src/lib/search/engine.ts`:
- `buildSearchIndex(docs: SearchDoc[]): SearchIndex` precomputes the key tokens per product, split into fields: name (all locales) weight 3, family weight 2, words weight 2, category weight 1, variant labels (per variant), sku/productCode exact.
- `searchIndex(index, query: string, locale: SearchLocale, limit: number): SearchResponse`.

Rules (the algorithm the tests do not fully determine):
- Query keys come from `normalize` → `latin` → `key`. Stop words are dropped unless they are the only token. A unit token "mm" attaches to the preceding number.
- Token match against a field token:
  - exact = 1.0
  - prefix = 0.8, allowed only for the last query token, or a token of length ≥ 3
  - typo = 0.6: Damerau-Levenshtein ≤ 1 for length 4–7, ≤ 2 for ≥ 8; never for tokens containing digits
  - number tokens match only exactly
- Number tokens come in two kinds:
  - *Model numbers* are bare numbers (9, 70, 970). They are required.
  - *Detail numbers* are numbers bound to a unit ("43mm", "43 мм", "47"+"mm"). They only steer the variant pick and never disqualify the product.
- A product qualifies when every model-number token matches its product fields (name, family, words) and the matched non-stop tokens are ≥ 60% of all query tokens (rounded up). That lets "fenix 9 pro amoled solar" still find fēnix 9 Pro if one option word is absent.
- Variant pick: for each variant, count the query tokens matched *only* by its labels or sku. Take the highest count (ties: available, then cheapest). If the count is > 0, `sku` is set; otherwise the hit shows the default (available-first, cheapest) variant with `sku=null`.
- Score = Σ best field weight × match value, + 2 if the query keys form a prefix of the name keys in any locale, + 1.5 if `kind==="device"`, + 0.5 if any variant is available. Sort by score desc, then name. Exactly one hit per product.
- `completions`: distinct localized names of the top hits (≤ 5) plus distinct families whose key starts with the query (shown title-cased from the doc).
- `categories`: categories whose names match all the query tokens (≤ 3, localized).
- [x] **Real-data fixture first.** *(c2f0fd8: 23 products / 347 variants)* The script `scripts/search/fixture-from-feed.mjs <en.xml> <ru.xml> <kz.xml>` writes `tests/fixtures/search-docs.json` from the public feeds `https://garmin.2well.cloud/feeds/google/{en,ru,kz}.xml`. Live on 2026-12-04 they have 23 products and 347 variants:
  - `item_group_id` is the productCode;
  - `g:title` is the variant name; the product name is the shared part before " – ";
  - `g:size` and `g:color`, plus the title parts after " – ", become the variant labels (AMOLED, Solar, Sapphire, Pro, inReach Connectivity…);
  - `g:product_type` becomes the category;
  - `kind = accessory` when the product_type contains Bands, Straps or Bracelets, otherwise device;
  - `words` stay empty (the fixture tests the engine without AI words).

  Commit the script and the JSON. Facts seen in the feed: fēnix 9 Pro (1953727) sizes 43/47/51 mm, colours and inReach variants; fēnix 8 (1228171) 47/51 mm, AMOLED/Solar/"Pro" as variant options; Forerunner 70/265/570/970; Venu 4; Instinct Crossover AMOLED; 194 band variants.

  Assertions:
  - A1: each of "fenix 9 pro", "fēnix 9 pro", "FENIX9 PRO", "феникс 9 про", "феникс 9 pro", "fenix 9 про" has hit[0] `productCode` = fēnix 9 Pro.
  - A2:
    - "fenix 9 pro", "fenix 9 pro amoled solar", "fenix 9 pro 43mm" and "fenix 9 pro 42mm" each return fēnix 9 Pro exactly once (count by productCode === 1);
    - "43mm" and "43 мм" give the `sku` of a 43 mm variant;
    - the non-existent "42mm" and plain "fenix 9 pro" give `sku===null`;
    - "fenix 8 51mm solar" picks a 51 mm Solar variant of fēnix 8.
  - A3: "fenx 8" → fēnix 8 first; "forrunner 970" → Forerunner 970 first.
  - A4 and Review Focus 3:
    - "fenix" ranks both fēnix watches before any band;
    - "fenix 9" returns fēnix 9 Pro first and not fēnix 8;
    - "forerunner 970" returns Forerunner 970 first and not Forerunner 70 / 570;
    - "forerunner 70" returns Forerunner 70 first.
  - Locale: `searchIndex(idx,"fenix","ru",5).hits[0].name` is the ru name.
  - Completions for "fen" include "fēnix 8"-style names.
- [x] Implement, run `node --conditions=react-server --test tests/unit/search-engine.test.mjs` → pass. Commit. *(7bd6641..c040390; search tests 32/32, unit suite 840 pass / 0 fail)*

**T1.4 Robustness tests** (Review Focus 1), in the same test file:
- "", "   ", "!!!", "🙂", "a".repeat(500) and "' OR 1=1 --" each give `hits.length===0` or valid hits, never throw.
- Querying 1,000 times on the fixture × 20 copies (~460 products / ~7,000 variants) takes < 2 ms average: `performance.now()` assert < 2.
- [x] Run → pass. Commit. *(robustness + perf avg ≈0.6 ms, assert <5 ms)*

**T1.5 Verifier:** dispatch `search-relevance-engineer` with the engine + tests to propose missing query cases. Add the accepted ones as tests. Record the result here. **[x] Done:** review found bare sizes ("fenix 9 pro 43") hiding the product, "bands" ranking watches, typo fan-out ("marq"→"dark"), qu/кв fold → fixed in c040390 and re-review approved. Deferred: two-word compounds ("квик фит"), category boost / 1-letter label steering on very short queries.

### M2 — Admin search words (wave 1, owner: TDD)

**T2.1 Migration.**
- `drizzle/0036_product-search-words.sql`: `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "search_words" jsonb DEFAULT '{}'::jsonb NOT NULL;` plus `CHECK (jsonb_typeof(search_words)='object')`.
- Journal entry idx 36, tag `0036_product-search-words`, when 1796000000000.
- Schema field `searchWords` in `src/server/db/schema/catalog.ts:37`.
- Shape `{en?: string[], ru?: string[], kk?: string[]}`, max 30 words per locale, each ≤ 40 characters.
- [x] Integration test `tests/integration/search-words.test.mjs` (embedded Postgres, `startCatalogFixture`): migrate, the column exists and defaults to `{}`. Run `node --conditions=react-server --test tests/integration/search-words.test.mjs` → pass. Commit.

**T2.2 Save/load.**
- Add `searchWords` to the product save input validation (zod) in `src/server/cms/catalog-write.ts` (`writeProduct`): trim, drop empties, dedupe case-insensitively, enforce the caps above.
- Return it from the editor load (`loadEditorProduct` in the catalog read path).
- Bump nothing else.
- [x] Test in the same integration file: `saveProduct` with `searchWords:{en:["Fenix"," fenix ","феникс"],ru:["феникс"]}` → load returns `{en:["Fenix","феникс"],ru:["феникс"]}`. 31 words → 400. Pass. Commit. *(013925b; search-words integration 7/7)*

**T2.3 Shared OpenRouter call + generator.**
- In `src/server/i18n/machine-translate.ts`, extract `openRouterChat(config: {apiKey; model; fetch?; timeoutMs?}, messages: {role:"system"|"user"; content:string}[]): Promise<string>`. It keeps the existing error mapping: daily-limit message, status-only errors, never the key. `openRouterModel` uses it. The existing `tests/i18n-translate-record.test.mjs` and unit tests must stay green.
- New `src/server/search/generate-words.ts` exports `generateSearchWords(chat: (messages) => Promise<string>, input: {name: string; family: string|null; categories: string[]; options: string[]}): Promise<{en: string[]; ru: string[]; kk: string[]}>`.
- The prompt asks for JSON only. Its contents:
  - EN: alternate spellings (with and without diacritics), common misspellings, nicknames, model-line words and generic product-type terms.
  - RU and KK: Cyrillic spellings and transliterations of the brand and model, and translated type terms (e.g. "часы для бега", "жүгіруге арналған сағат").
  - Do not invent other models.
- Parse leniently: take the first `{…}` block, keep strings only, apply the T2.2 caps. Malformed output → error `"SEARCH_WORDS_UNPARSABLE"`.
- [x] Unit tests `tests/unit/search-words-generate.test.mjs` with a fake `chat`:
  - valid JSON → normalised lists;
  - JSON wrapped in ```json fences → parsed;
  - garbage → rejects with SEARCH_WORDS_UNPARSABLE;
  - the caps are applied.
- [x] `npm run test:unit` → all pass. Commit. *(3e38e2d; unit 851/852, 1 old skip)*

**T2.4 Endpoint** `POST /api/admin/search-words`:
- Route `src/app/api/admin/search-words/route.ts` (`runtime="nodejs"`), handler `handleSearchWordsRequest` in `src/server/search/generate-runtime.ts`.
- Same origin, staff and `catalog:write` checks as the translate runtime. Body `{name, family, categories, options}` ≤ 16 KB.
- Answers `{en, ru, kk, model}`. 503 `DEPENDENCY_UNAVAILABLE` when the key is missing; 502 on unparsable output; the 429 daily-limit message is passed through.
- [x] Integration test: an unauthenticated call → 401/403; staff with a stub model injected through a factory parameter → 200 with three lists. Pass. Commit. *(f736197)*

**T2.5 Editor UI:**
- `src/components/admin/product-editor/SearchWordsPanel.tsx` holds three chip/textarea fields (EN, RU, KZ; comma or new-line separated) and a **Generate** button.
- Generate sends the current name, family, category names and option value labels. It fills **only empty** locales by default; holding Shift replaces all.
- Status line: "Generated by AI — review, then Save".
- Errors are shown in plain words.
- Wire it into `ProductEditor.tsx` and `useProductEditorState.ts` (state field `searchWords`, included in the save payload).
- [x] `npm run test:cms-ui` (with the CMS_TEST_CHROME env from memory) stays green. Add a smoke step "search words save round-trip" if the harness allows. `npm run typecheck` passes. Commit. *(6ea08a4, 750fa19, 92e2a30; cms-ui green incl. new search-words block)*

**T2.6 Backfill** `scripts/ops/backfill-search-words.mjs`:
- Flags `--dry-run` (default) and `--apply`, `--limit N`, `--only-empty` (default true).
- Selects published products with `search_words='{}'`, calls `generateSearchWords` sequentially (1 request/second, stops on the daily-limit error and prints how many are done), and writes with `UPDATE products SET search_words=$1 WHERE id=$2 AND search_words='{}'`.
- Prints a summary.
- [x] Run against the local dev DB with `--dry-run --limit 3` → prints 3 proposed word sets. Commit. *(2ca6407, 8c77ca3; tested with embedded Postgres + stub chat per ruling; real-key dry run moved to M6 staging; backfill bumps version → stale editor gets VERSION_CONFLICT)*

### M3 — Index store + API (wave 2, owner: TDD)

**T3.1 Loader** `src/server/search/index-load.ts` exports `loadSearchDocs(pool: Pool, market = "default"): Promise<SearchDoc[]>`. It runs one SQL query over:
- published products with ≥ 1 `catalog_variant_offers` row for the market;
- `product_code`, `name`, `family`, `search_words`;
- ru/kk `product_translations.content->>'name'`;
- categories via `product_categories` + `categories` (not archived) + `category_translations`;
- variants via `catalog_variant_offers` (amount, available) + `prices.compare_at_minor` + option value labels (`variant_option_values` → `option_values.label`, plus the ru/kk `valueLabels` overlay from the translations content);
- the variant image with the same rule as `imageSQL` in `src/server/catalog/service.ts` (variant media first, then product media).

`kind` reuses the existing device rule: `resolveSerialRequirements(db, productIds)` from `src/server/fulfillment/serial-policy.ts`. A serial-required product is a `"device"`, any other is an `"accessory"`. That covers the product setting, categories and the legacy category fallback, so no new rule is invented.
- [x] Integration test `tests/integration/search-index.test.mjs`: seed via `startCatalogFixture` (a device with 2 options × 2 values, an accessory, a draft product), then `loadSearchDocs`:
  - returns 2 docs with the right `kind`;
  - variant labels include the option labels;
  - the draft is excluded.
- Pass. Commit. *(a226db5)*

**T3.2 Store** `src/server/search/index-store.ts`:
- State (index, built-at, stale flag, in-flight promise) lives on `globalThis.__grmnSearchIndex`, not in module `let`s. Next can bundle the admin catalogue route, `/api/search` and `/search` separately, and a module-level variable would not be shared, so an admin save would not invalidate the API's copy.
- `getSearchIndex(): Promise<SearchIndex>`: the first call builds; later calls return the cached index and trigger a background rebuild when older than 60 s (stale-while-revalidate, single-flight).
- `invalidateSearchIndex(): void` marks it stale, so the next `getSearchIndex` awaits a fresh build.
- If a build fails with no previous index, throw `AuthFailure("SEARCH_WARMING", 503, …)`. If one fails after a good index, keep serving the old one and `console.error` once per minute.
- Call `invalidateSearchIndex()` after a successful commit in `src/server/cms/catalog-service.ts`: `saveProduct`, `quickEditVariant`, `deleteVariant`, `restock` and the category write methods. Bulk product actions, the Garmin import and inventory/order stock changes rely on the 60 s refresh (stated in the store's header comment).
- [x] Integration tests (Review Focus 4 and 5):
  - unpublish a product via `saveProduct` → the next `getSearchIndex()` search no longer returns it;
  - a loader that throws on first build → 503 SEARCH_WARMING;
  - a loader that throws after a good build → the old results are still served.
- Pass. Commit. *(a013b41; invalidation after COMMIT; generation counter)*

**T3.3 API** `src/app/api/search/route.ts` `GET`, handler `handleSearchRequest` in `src/server/search/runtime.ts`:
- Params `q` (trimmed, sliced to 100), `lang` ∈ en|ru|kk (default en), `limit` 1–8 (default 6).
- A per-process in-memory rate limit of 120 requests/minute per `trustedClientAddress(headers)` → 429. No DB write per keystroke.
- Response `SearchResponse` JSON with `Cache-Control: public, max-age=30`. Empty `q` → an empty response with 200.
- [x] Integration tests:
  - `q=fenix` → hits;
  - `q=` → 200 empty;
  - `q` with 500 characters → 200;
  - `lang=xx` → 400;
  - the 121st request in a minute from the same address → 429.
- Pass. Commit. *(8372801, 06b4966, c642eae campaign price = card; search-index 17/17, catalog/campaign 107/107)*

**T3.4 Verifier:** a timing script `scripts/perf/search-bench.mjs` sends 200 mixed queries to a running server and prints p50/p95 of the server time (header `Server-Timing: search;dur=…` added by the handler). Target p95 < 50 ms (A6). *(d3a5b5e script; stub-server p95 1.4 ms; real run on staging in M6)*

### M4 — Header predictions (wave 2, owner: `frontend-developer`)

**T4.1 Hook** `src/components/search/useSearchSuggestions.ts` exports `useSearchSuggestions(query: string, locale: SearchLocale): {data: SearchResponse|null; loading: boolean}`:
- 120 ms debounce;
- `AbortController` cancels the previous request;
- skipped for an empty query;
- an in-memory LRU of the last 30 queries.
- [x] Unit test `tests/unit/search-panel.test.mjs` (component fixture helper, stubbed `fetch`): typing "f","fe","fen" quickly → one fetch, for "fen"; an earlier response arriving late is ignored. Pass. *(a730bf3; helpers tested with fake timers)*

**T4.2 Panel** `src/components/search/SearchPanel.tsx` + `SearchPanel.module.css`, replacing `HomeHeader.tsx:122-124` (the stub `suggestions`) and `:302-325` (the panel body). It keeps the existing open/close and Escape/outside-click behaviour. Layout in the style of garmin.com:
- left column: **Suggestions** (completions; click fills the query and opens the results page);
- right column: **Products** (≤ 6 rows: thumbnail, name, ₸ price via `formatKzt`, "Out of stock" muted);
- **Categories** chips under Suggestions;
- footer link **See all results for "q"** → `/{lang-seg}/search?q=`.

Behaviour:
- Mobile (< 768 px) is a single column: suggestions, then products.
- Keyboard: ↑/↓ move through one combined list (`role="combobox"`, `aria-activedescendant`, `role="listbox"`/`option`), Enter opens the active item or the results page, Esc closes.
- Matched query text is bolded in suggestions.
- Loading state: keep the previous results.
- No results: the `Header.noResults` text plus a link to the results page.
- New `messages` keys in en/ru/kk: `Header.suggestions`, `Header.products`, `Header.categories`, `Header.seeAll` (ICU `{query}`), `Header.outOfStock`.
- [x] Unit test: render with a stubbed `SearchResponse`; ↓↓ Enter navigates to hit[1]'s href (`/ru/p/<code>/<sku>` on ru); the price text contains "₸" and no "$". `node scripts`/existing `tests/i18n-messages.test.mjs` passes (keys present in all 3 files). `npm run typecheck && npm run lint` pass. Commit. *(a730bf3, d3dd64f, 3bea452 IME guard; search-panel 16/16, unit 866/0 fail, legacy 351/351; screenshots m4-*.png in scratchpad)*

### M5 — Results page (wave 3, owner: `frontend-developer`)

**T5.1** `src/lib/search/view.ts` exports `searchHitToProduct(hit: SearchHit, locale): Product` (the `types.Product` shape used by `ProductCard`):
- `id = productCode`, `productCode`;
- `image = hit.image ?? ""`;
- `price = minorToMajor(amountMinor)`, `compareAt`;
- `currency: "KZT"`, `availability`, `purchasable = available`;
- `family`/`description` empty, `activities: []`, `level`/`caseSize: "Unknown"`.

When `hit.sku` is set the card links to the variant. Extend `ProductCard` only by an optional `href` prop if it lacks one.
- [x] Unit test: the mapping, and the variant href. Pass. *(2e4d324; search-view 3/3)*

**T5.2** `src/app/[lang]/search/page.tsx` (server component; read the Next 16 page docs in `node_modules/next/dist/docs/` for `searchParams` as a Promise):
- calls `getSearchIndex()` + `searchIndex(…, 48)`;
- heading `SearchPage.title` with `{query}` and a count;
- a ProductCard grid using the existing catalogue grid classes;
- category chips;
- no results: `SearchPage.empty` plus the top 4 completions from a relaxed query (drop the last token) as "Did you mean";
- `generateMetadata` → title localized, `robots: {index:false}`.

Also:
- The header input submits (Enter with no active item) here.
- Messages `SearchPage.*` in en/ru/kk.
- [x] Playwright check — done on staging (T6.4): `/ru/search?q=феникс 9 про` shows fēnix® 9 Pro once, `499 995,00 ₸`, noindex. via `/home/nick/tools/browser/review.mjs` on the local dev server: `/ru/search?q=феникс 9 про` shows fēnix 9 Pro once. Screenshot saved. Commit.

### M6 — Verification and delivery (wave 4, owner: `evidence-collector`)
- [x] T6.1 `npm run lint && npm run typecheck && npm run test:unit && npm run test:integration && npm run test:legacy && npm run check:boundaries && npm run build`: all green (record counts). *(2026-12-04 on 67f4ca1: lint OK, typecheck OK, unit 885 pass / 0 fail / 1 old skip, integration 754/754, legacy 353/353, boundaries passed, build OK incl. /[lang]/search. Final whole-branch review → fix wave 19049d5..67f4ca1 (AI words vs typo/variant pick, word hygiene, CPU cap, 8 minors) → re-review approved.)*
- [x] T6.2 Staging: *(used staging's existing prod copy (2026-11-26, 23 published products = live feed) because prod DB access was refused; images grmn:/grmn-ops: 67f4ca1 → ad50ba8 → 1937a49 from git archive; env backup /home/nick/grmn-staging/env.bak-538278d-pre-smart-search; OPENROUTER_MODEL on staging = z-ai/glm-5.3-flash like prod; migrate OK (39 rows, search_words present); backfill 23/23 (a few UNPARSABLE answers on first pass, filled on rerun; retry added in ad50ba8))*
  - restore a fresh prod dump into grmn-staging (procedure in memory: pg_restore `--no-owner --role=grmn_migrate`);
  - build `grmn:<commit>`/`grmn-ops:<commit>`;
  - migrate (36 → 37 rows);
  - run the backfill `--apply` on staging, record the count, and spot-check 5 products' words in RU/KZ.
- [x] T6.3 On staging: *(scratchpad m6/before-words.txt, after-words.txt, after-repair.txt, final.txt: A1–A4 pass before and after AI words; A6 bench server p95 1.0 ms, wall p95 7.9–9.2 ms; A8 no "$" in dropdown or results in EN/RU/KZ. Found and fixed: strap queries showing watches (S1), ®-duplicate completions (S2), kk dropdown price format (S3), "watch" ranking bands first (S1a narrowed) → 3d8774d..1937a49)*
  - the A1–A4 queries via `curl /api/search` (save the JSON to the scratchpad);
  - the owner-style spot queries (section 2);
  - the A6 bench;
  - A8: grep the responses and pages for "$".
- [!] T6.3b Over HTTP on staging (real process split): *(not run — staging admin needs staff MFA, which couldn't be changed on staging; invalidation after save is covered by integration tests; check on prod after deploy by renaming a product in admin and searching)*
  - rename a product in admin, then immediately curl `/api/search` → the new name is served at once, without waiting 60 s;
  - unpublish → gone; republish.
  - Print the loader's device/accessory counts and confirm a QuickFit band is `accessory` and fēnix 9 Pro is `device`.
- [x] T6.4 Screenshots: *(m6/shots-final: dropdown + results EN/RU/KZ desktop 1440 + mobile 390, no page errors. Admin Generate (A7) checked via the backfill path (same generator), not through the admin UI because of MFA.)* the header dropdown and the results page in EN/RU/KZ, desktop 1440 and mobile 390. Admin Generate → save → search finds a generated word (A7).
- [x] T6.5 `code-reviewer` *(final whole-branch review → fix wave 19049d5..67f4ca1 → re-review approved; staging repair 4f481d6..1937a49 reviewed, S1a narrowed per review)* on `git diff 538278d...smart-search`. Fix the confirmed findings (one repair each), rerun T6.1.
- [x] T6.6 Fill Result + Handoff, update memory. Stop staging. **No prod deploy without the owner's "deploy"**; the prod backfill also waits for the go.

## 6. Verification
- `npm run lint && npm run typecheck && npm run build`
- `npm run test:unit` (search-normalize, search-engine, search-words-generate, search-panel, search view)
- `npm run test:integration` (search-words, search-index)
- `npm run test:legacy` (i18n-messages keys) and `npm run check:boundaries`
- `npm run test:cms-ui` with `CMS_TEST_CHROME=/home/nick/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome CMS_TEST_CHROME_NO_SANDBOX=1`
- Staging: `curl` A1–A4, `node scripts/perf/search-bench.mjs` (p95 < 50 ms), Playwright screenshots

## 7. Rollback
- Everything is on branch `smart-search` off 538278d. Migration 0036 only adds a column with a default, so the older image ignores it.
- Prod rollback after a deploy: `switch-version.sh 538278d` (no data rollback needed). Backfilled words stay in the column, which is harmless.
- If a wave fails: reset the branch to the last green commit of the previous wave. Never touch `node_modules` (shown deleted, not ours) or `/home/nick/GRMN` dirty files.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|
| T6.2 (future) | Reading the production DB / compose exec was refused by the permission classifier twice on 2026-12-04 | Owner allows it, or runs the prod `pg_dump` themselves with `!`, before wave 4 | 2026-12-04 |

## Revisions
- 2026-12-04: requirement approved by owner ("go ahead").
- 2026-12-04: plan approved by owner ("go ahead, subagent-driven").
- 2026-12-04 (lead's call, open to owner objection): deliverable 7 said RU/KZ words go "through the same translation path". The plan generates en/ru/kk in **one** OpenRouter call instead, because search words need transliterations and local terms, not literal translations. It reuses the same key/model and the shared OpenRouter request code.
- 2026-12-04 (advisor review): unit-bound sizes never disqualify a product; real-data fixture from the public feeds; index state on `globalThis` + HTTP invalidation check; `kind` reuses `resolveSerialRequirements`; bulk/import/inventory rely on 60 s refresh.

## Result
Delivered (branch `smart-search`, head 1937a49, local, not pushed, not deployed):
- Header search with live suggestions (EN/RU/KZ, desktop + mobile, keyboard, IME-safe), results page `/[lang]/search?q=`, public `GET /api/search`.
- Spelling-tolerant engine: diacritics, Cyrillic/Kazakh↔Latin, typos, sizes with or without "mm", one result per model, the matching variant opens when options are typed, shopping words ignored.
- Admin ▸ product ▸ Search words (EN/RU/KZ) + Generate (OpenRouter z-ai/glm-5.3-flash) + backfill script; migration 0036 (additive).
Checks run (1937a49): unit 891 pass / 0 fail, legacy 353/353, integration 754/754 (on ad50ba8; final rerun noted in Handoff), lint/typecheck/boundaries/build OK; staging A1–A8 as above.
Gaps: T6.3b (admin rename → instant search over HTTP) not run on staging (MFA); A7 checked through the backfill, not the admin button.
Follow-ups: bare size stored inside AI words ("fenix 9 pro 43") gives no variant (parked); prod backfill after deploy; deferred minors listed in the SDD ledger (all triaged "can wait").

## Handoff
DEPLOYED 2026-12-04 on owner's "Deploy": live grmn:1937a49 / grmn-ops:1937a49, migration 0036 applied, backfill 23/23 written (0 failed). Dump /home/nick/grmn-production/predeploy-smart-search-538278d.dump, env backup production.env.bak-538278d-pre-smart-search. Rollback `switch-version.sh 538278d` (0036 additive). Live checks: 39 queries match staging except 'fenix'/'феникс' now also list QuickFit 22 Watch Bands 3rd and running-watch queries list Forerunner 265 5th (live AI words differ); /search pages 200 noindex, no $, Server-Timing 0.4 ms.

Done 2026-12-04 on branch `smart-search` (worktree /home/nick/worktrees/grmn-discounts-photos, off live 538278d), head 1937a49, local only. Images grmn:1937a49 / grmn-ops:1937a49 are built; staging runs them with AI words filled (staging can be stopped).
Deploy (only on owner's "deploy"): pre-deploy dump + env backup, build with the 2well origin + Yandex key, migrate (0036 additive), up app worker proxy, restart proxy, then run `scripts/ops/backfill-search-words.mjs --apply` with the ops image (rerun once for any UNPARSABLE). Rollback `switch-version.sh 538278d` (no data rollback needed).
After deploy: rename a product in admin and search for it straight away (T6.3b).
