# Draft preview links and mobile preview — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done | 4 of 4 | 15/15 | 2026-12-12 | Owner review; deploy only on the owner's word (see Handoff caveats) |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** Moderators can review draft products and draft blog posts on the real storefront through a private link, and can check and fix mobile layouts (iPhone 17 Pro Max, 440 px wide) for products, blogs and homepage hero banners. Drafts stay invisible on the public site.
- **Deliverables:**
  1. **Preview link for drafts.** Every draft product and draft blog post gets a long random token link. The link renders the real storefront page (`[lang]/p/[code]`, `[lang]/blog/[slug]`) without login. Public lists, search, sitemap, feeds and direct public URLs never show or serve the draft. The editor has a "Copy preview link" button, plus regenerate and revoke. The link stops working when the item is published, archived or revoked.
  2. **Mobile preview in the editors** (products, blogs, homepage hero banners). A phone frame (440 px viewport, iPhone 17 Pro Max reference) shows the real storefront render, updating live or on refresh. The moderator checks the layout there and fixes it.
  3. **Banner mobile crop.** Each homepage hero banner keeps one image. The moderator drags a focal point (slide) and sets a zoom on it, and the phone frame shows the result. The saved focal point and zoom apply to the mobile layout (up to 640 px) only. Desktop and tablet stay unchanged. Old banners without the new values render exactly as they do today (centre, no zoom).
- **Constraints:**
  - Next.js 16 with breaking changes: read `node_modules/next/dist/docs/` before writing route code (AGENTS.md).
  - TypeScript strict, no `any`, Tailwind utilities, named exports, mobile-first.
  - Additive changes only: migrations and fields must not break existing data (Postgres + drizzle, latest migration `0032`).
  - Preview responses must be `noindex` and `no-store`, and must not leak into the sitemap or feeds.
  - Tokens must be unguessable (≥128 bits) and revocable.
  - Preview must use the real storefront components, not a second copy (the current `ProductPreviewModal` is a re-creation).
- **Non-goals:**
  - The separate CMS `Banner` records (`hero`, `promo_pod`, `announcement`). They don't render on the storefront today.
  - Preview links for published, archived or other content types (categories, homepage).
  - A separate mobile image upload.
  - Access control beyond the token (per-person logins, expiry UI).
  - Tablet or other device previews.
- **Assumptions:**
  - "Banners" means the homepage `HeroBanner` slides, since they are the only banners the storefront renders.
  - The 640 px source in `HomeHero.tsx` is the phone breakpoint. The 16:17 image box and the title and button below the image are kept as they are.
  - Variant status `draft` is covered by the product's preview link. Variants don't get their own links.
  - A draft preview link is allowed to open all three languages (en, ru, kk).
- **Open questions:**
  - Token storage: a column on the product and blog tables, or a separate `preview_tokens` table. I propose a separate table so tokens stay out of public data and can be revoked. This is decided in the plan stage.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode (auto/manual) | Check |
|---|---|---|---|
| A1 | A draft product's token URL returns 200 with the product page, `noindex` and `no-store` | auto | route test + `curl -I` against dev server |
| A2 | The same draft's public URL returns 404, and the draft is absent from lists, search, sitemap and feeds | auto | route test + `curl` of `/sitemap.xml` |
| A3 | Same two checks as A1 and A2 for a draft blog post | auto | route test |
| A4 | A wrong, revoked or expired-by-publish token returns 404 | auto | route test |
| A5 | Tokens are ≥128-bit random and never appear in public API responses | auto | unit test + grep of public payloads |
| A6 | Hero banners without crop values render identically to today | auto | existing snapshot or DOM test + visual diff of the home hero at 440 px |
| A7 | Saved focal point and zoom change the hero image position on mobile only (≤640 px), not on desktop | auto | component test of generated CSS or style vars |
| A8 | Phone frame in the product, blog and banner editors loads the real storefront at 440 px width | manual | screenshots at 440 px |
| A9 | `npm run check` passes (lint, typecheck, build) | auto | `npm run check` |

Manual spot checks:
- Open a draft product preview link in a private window on a real phone and confirm it loads.
- Drag the banner focal point and zoom, and confirm the phone frame matches the live homepage on a phone after publishing.
- Revoke a link and confirm the old URL 404s.

## 3. Anti-drift
- **Primary objective:** A moderator can open a draft safely through a private link, see how product, blog and hero banner look on a 440 px phone, and fix the crop of a banner.
- **Proxy signals (not success by themselves):** the build passing, a modal that looks like a phone, a link that merely loads in the admin session. Success is a no-login link that renders the real storefront and a crop that actually changes the live mobile hero.
- **Intended scope:** product, blog and homepage hero banner editors, the two storefront routes, the token store, hero mobile CSS and styles. Nothing else.
- **Completion target:** full delivery of deliverables 1–3.

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 | Token store, service and admin API for preview links | `backend-architect` (owner), `superpowers:test-driven-development` (support) | `drizzle/0033_*`, `drizzle/meta/_journal.json`, `src/server/db/schema/content.ts`, `src/server/content/preview-links.ts`, `src/server/content/runtime.ts`, `tests/integration/preview-links.test.mjs` | – |
| M4 | Hero banner mobile crop: data, sanitizing, CSS | `frontend-developer` (owner), `superpowers:test-driven-development` (support) | `src/lib/cms/types.ts`, `src/lib/cms/homepage-schema.js`, `src/lib/cms/content-input.js`, `src/components/home/HomeHero.tsx`, `src/components/home/HomeHero.module.css`, `tests/unit/hero-mobile-crop.test.mjs` | – |
| M2 | Real storefront render of a draft by token | `frontend-developer` (owner), `backend-architect` (support, draft read queries) | `src/server/catalog/service.ts`, `src/server/cms/service.ts`, `src/lib/products.ts`, `src/app/[lang]/p/[code]/product-page.tsx`, `src/app/[lang]/blog/[slug]/`, `src/app/[lang]/preview/`, `src/app/robots.ts`, `next.config.ts`, `tests/integration/preview-render.test.mjs` | M1 |
| M3 | Shared admin pieces: phone frame and link panel | `frontend-developer` (owner), `ui-designer` (support, frame look) | `src/components/admin/preview/` | M1 (API shape) |
| M5a | Product and blog editors use the shared pieces | `frontend-developer` (owner) | `src/components/admin/product-editor/ProductEditor.tsx`, `src/app/admin/blogs/_components/` | M2, M3 |
| M5b | Banner editor: crop editor and live phone frame | `frontend-developer` (owner) | `src/app/admin/homepage/_components/`, `src/app/admin/preview/`, `src/components/admin/AdminLayoutShell.tsx`, `src/components/admin/homepage/` | M3, M4 |
| M6 | Verification, security and visual evidence | `evidence-collector`, `code-reviewer` + `superpowers:requesting-code-review`, `appsec-engineer` (verifiers), `superpowers:verification-before-completion` | `docs/plans/`, `docs/design-references/` (screenshots only) | all |

Gaps (no fitting skill): none

Waves (at most 2 parallel units, disjoint write scopes; parallel agents use their own worktrees via `superpowers:using-git-worktrees`, the lead merges at the end of each wave):
- Wave 1: M1 ‖ M4
- Wave 2: M2 ‖ M3
- Wave 3: M5a ‖ M5b
- Wave 4: M6

Decisions made in this plan (my calls, change them via a revision):
- Previews work with the PostgreSQL backend only. The legacy JSON backend answers 404 for any preview token, because it is being replaced (see `2026-11-10-postgresql-backend-migration-xl.md`).
- A new table `preview_links` stores the token itself, not a hash, so the editor can show the same link again. One active link per product or blog. A link is created the first time a draft is opened in an editor, then kept until revoked or regenerated.
- The preview works for items whose status is `draft` only. A published page with a pending draft version has no link (non-goal).
- The preview shows the saved state. The editor's phone frame reloads after each save. Unsaved edits are not shown, except for the banner crop, which is live.
- Phone frame is 440 × 956 (`IPHONE_17_PRO_MAX`). Crop is `{ x: 0–100, y: 0–100, zoom: 0.5–3 }`; default `{50, 50, 1}`. Zoom below 1 shows the page background around the image.
- Draft preview pages do not count traffic views and carry no JSON-LD.

## 5. Tasks
Global constraints: section 1 (Constraints) applies to every task. Work happens on branch `draft-preview-links` (from `traffic-dashboard-v2` HEAD 4bc964e, owner's choice 2026-12-12). Agents commit on their own worktree branches; the lead merges each wave into `draft-preview-links`. Nothing is merged into `traffic-dashboard-v2`, pushed or deployed unless the owner asks. Before route or page code, read the matching file in `node_modules/next/dist/docs/` (`01-app`). Test commands come from `package.json`: `npm run test:unit`, `npm run test:integration`, `node --test tests/<file>`.

Review Focus (failure modes the plan must pin with tests, most likely first):
1. A revoked, regenerated (old value), unknown or empty token returns 404, never the draft. Pinned in T2 and T8.
2. A draft that gets published stops answering on its old token. Pinned in T2 and T8.
3. The draft never appears through public reads: lists, `/api` public reads, sitemap, feeds, search. Pinned in T6 and T8.
4. The preview page does not record a traffic view and sends `noindex`, `no-store` and `no-referrer`. Pinned in T8.
5. A banner saved without `mobileCrop`, or with out-of-range or non-numeric values, never breaks the homepage. Pinned in T4 and T5.

### M1 — Token store (wave 1, owner: `backend-architect`)
- [x] **T1 Migration `0033_preview-links` and schema.** Files: `drizzle/0033_preview-links.sql`, `drizzle/meta/_journal.json` (idx 33, additive, idempotent like 0032), `src/server/db/schema/content.ts`. Table `preview_links(id uuid pk, product_id uuid null → products(id) ON DELETE CASCADE, page_id uuid null → pages(id) ON DELETE CASCADE, token text not null unique, created_by uuid → user, created_at timestamptz default now(), revoked_at timestamptz null)`. Check `num_nonnulls(product_id, page_id) = 1`. Partial unique indexes: one row per `product_id` and one per `page_id` where `revoked_at IS NULL`. Test first: `tests/integration/preview-links.test.mjs` → "migration creates preview_links and rejects a row with both targets". Verify: `node --conditions=react-server --test tests/integration/preview-links.test.mjs` passes.
- [x] **T2 Service `src/server/content/preview-links.ts`.** Interface (Produces for M2, M3):
  ```ts
  export type PreviewKind = "product" | "blog";
  export function createPreviewLinkService(deps: { pool: Pool; authorize: Authorize }): {
    ensure(headers: Headers, t: { kind: PreviewKind; id: string }): Promise<{ token: string; path: string } | null>; // null when target is not a draft
    regenerate(headers: Headers, t: { kind: PreviewKind; id: string }): Promise<{ token: string; path: string }>;    // revokes old, 409 when not a draft
    revoke(headers: Headers, t: { kind: PreviewKind; id: string }): Promise<void>;
    resolve(token: string): Promise<{ kind: PreviewKind; id: string } | null>; // public, no auth
  };
  ```
  `path` is `/preview/<token>`. Token = `randomBytes(32).toString("base64url")`. `resolve` returns a target only if the row is not revoked **and** the target's status is `draft` (`products.status`, `pages.status` of kind `blog`). Tests first (names): "ensure returns the same token twice", "regenerate invalidates the old token", "revoke makes resolve null", "publishing the product makes resolve null", "publishing the blog makes resolve null", "resolve of an empty or unknown string is null", "token has 43 chars of base64url (256 bits)", "ensure on a published target returns null", "ensure requires the permission that edits that resource". Verify: the same test file passes.
- [x] **T3 Admin API action.** `src/server/content/runtime.ts`: add `case "preview_link"` to the POST switch with body `{ action: "preview_link", op: "get"|"regenerate"|"revoke", kind, id }`; `get` calls `ensure`. Add `resolvePreviewLink(token: string)` export for the public route (uses `getDatabase().pool`, returns null on the legacy backend). Permission: product → the permission that edits products in `handleCatalogRequest`; blog → `content:write`. Test first: "POST preview_link get returns a path for a draft and 400 on unknown fields" in the T1 test file. Verify: `npm run test:integration -- ` (that file) passes; `npm run typecheck`.

M1 evidence (lead re-ran 2026-12-12): commit 6f97384 on `preview-w1-m1`, merged into `draft-preview-links`; `node --conditions=react-server --test tests/integration/preview-links.test.mjs` → 11 pass, 0 fail; agent also ran `content-publishing.test.mjs` 13/13. `npm run typecheck` shows 38 errors in files M1 did not touch (baseline to compare in M6). **Finding that changes later tasks:** the admin editor's product id is `products.public_key` (a non-uuid string for imports), not `products.id`; blog id is `pages.id`. The service takes these admin-facing ids and `resolve()` returns them, so M2 loads a product preview by `public_key`. Permissions: `catalog:write` (product), `content:write` (blog); the `/api/admin/content` route also needs `content:write` for staff.

### M4 — Hero mobile crop (wave 1, owner: `frontend-developer`)
- [x] **T4 Data and sanitizing.** `HeroBanner` in `src/lib/cms/types.ts` gets `mobileCrop?: { x: number; y: number; zoom: number }`. Add `normalizeMobileCrop(input: unknown): {x:number;y:number;zoom:number} | undefined` in `src/lib/cms/homepage-schema.js` (clamps x,y to 0–100 and zoom to 0.5–3, returns `undefined` for a missing, non-object or non-finite value, rounds to 2 decimals) and use it where hero banners are validated/saved (`homepage-schema.js` validation and `content-input.js` `sanitizeHomepageInput`; check both pass the field through the PostgreSQL save path in `src/server/cms/service.ts`). Tests first in `tests/unit/hero-mobile-crop.test.mjs`: "clamps 150 to 100 and zoom 9 to 3", "mobileCrop survives the PostgreSQL homepage save and `localizeHomepage` and reaches `HomeHero` props (if `src/server/cms/service.ts` strips the field, return `blocked`: that file is outside M4's scope)", "NaN and strings become undefined", "banner without mobileCrop round-trips unchanged", "default-crop banner (50,50,1) is stored". Verify: `node --conditions=react-server --test tests/unit/hero-mobile-crop.test.mjs`.
- [x] **T5 Render.** Zoom below 1 must show MORE of the image, so `transform: scale()` on a cover-fitted image is not enough: the image box is sized relative to the frame and the inline size/inset that `Image fill` sets are overridden in CSS. Seeded slides (`/homepage/hero/<key>-3-M.jpg` on phones) ignore the crop, and the editor hides the crop control for them. `HomeHero.tsx` maps `mobileCrop` to CSS variables `--crop-x`, `--crop-y`, `--crop-zoom` on the slide element (unset when no crop). `HomeHero.module.css`, inside `@media (max-width: 640px)` only: `.image { object-position: var(--crop-x, 50%) var(--crop-y, 50%); transform: scale(var(--crop-zoom, 1)); transform-origin: var(--crop-x, 50%) var(--crop-y, 50%); }` (values need `%`; build the variables with units). Nothing changes above 640 px. The `/homepage/hero/<key>-3-M.jpg` seeded slides stay as they are. Tests first (same file, using the repo's component fixture `tests/helpers/component-fixture.mjs`): "slide without crop has no crop variables", "slide with crop sets the three variables with units", and a rendered-rect check at 440 px: zoom 0.5 exposes more source width than zoom 1, and zoom 2 less (use a browser check if there is no harness; record it as manual evidence). Verify: that test file; `grep -n "crop" src/components/home/HomeHero.module.css` shows all rules inside the 640 px block.

M4 evidence (lead re-ran 2026-12-12): commit 4f98567 on `preview-w1-m4`, merged; `tests/unit/hero-mobile-crop.test.mjs` 11/11; full `tests/unit/*.test.mjs` 739 tests, 738 pass, 0 fail, 1 skipped (after the fix below). Agent's headless-Chromium check used a copy of the CSS in a standalone page at 485 px (not 440 px, not the Next app): visible source width 0.535 at zoom 0.5, 0.268 at zoom 1, 0.134 at zoom 2. **Real render at 440 px in the app is still NOT RUN; it is covered by T14 and M6 evidence.** **Out-of-scope fix by the lead (eb0fb0c):** `src/server/auth/admin-schemas.ts` `homepageInput` hero banner object is `.strict()` and rejected `mobileCrop`, so admin saves and the stored-block read in `service.ts:69` would have failed; added `mobileCrop` (finite x, y, zoom, strict, optional) plus `tests/unit/hero-mobile-crop-admin-schema.test.mjs` (red before, green after). The sanitizer still clamps values.

### M2 — Storefront render by token (wave 2, owner: `frontend-developer`)
- [x] **T6 Draft reads.** Add draft-capable reads, each behind an explicit flag so public paths are unchanged: `catalog.getProductPreview(productId: string, market: string, currency: "KZT", locale: Locale): Promise<ProductDetailDTO | undefined>` in `src/server/catalog/service.ts` (same shape as `getProductByCode`, without the `status='published'` and variant `active` filters; draft variants included) and `cms.previewContent(kind: "blog", pageId: string): Promise<CMSBlog | undefined>` in `src/server/cms/service.ts` (latest version via `contentSelect(false)`). Wrap them in `src/lib/products.ts` as `getProductDetailPreview(productId: string, locale: Locale): Promise<ProductDetail | undefined>`. Tests first in `tests/integration/preview-render.test.mjs` (fixture is a realistic draft: no active price, only draft variants, no media): "draft product is returned by getProductPreview", "the same draft is absent from getProductByCode, product lists and publishedProductCodes", "draft blog is returned by previewContent and absent from publicContent". Verify: that file passes.
- [x] **T7 Extract the views so the preview reuses them.** `product-page.tsx`: split into `loadTarget` + new `export function ProductPageBody(props: { locale: Locale; detail: ProductDetail; variant?: ProductDetailVariantDTO; path: string; preview?: boolean })`; when `preview` is true it omits `ProductViewMarker` and all JSON-LD. `ProductPageView` calls the body, output unchanged. `src/app/[lang]/blog/[slug]/page.tsx`: move the page body into `src/app/[lang]/blog/[slug]/article-view.tsx` as `export async function ArticleView(props: { locale: Locale; slug: string; rawBlog: CMSBlog; preview?: boolean })` (no JSON-LD in preview). Verify: `npm run typecheck`, `npm run lint`, and the existing tests still pass (`npm run test:unit`). A DOM comparison of a published product page before and after is part of M6 evidence.
- [x] **T8 Preview route and headers.** `src/app/[lang]/preview/[token]/page.tsx` (`dynamic = "force-dynamic"`): `resolvePreviewLink(token)` → `notFound()` when null; product → `getProductDetailPreview` + `ProductPageBody preview`; blog → `ArticleView preview`. `generateMetadata` returns `robots: { index: false, follow: false }`. `next.config.ts` `headers()` adds for `/:lang/preview/:path*`: `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`. `src/app/robots.ts` disallows `/*/preview/`. Tests first: "valid draft token → 200 and contains the draft name", "unknown, revoked, regenerated-old and post-publish tokens → 404", "response has no-store, noindex, no-referrer", "public /p/<code> of the draft → 404", "sitemap and feeds do not contain the draft", "preview does not insert a traffic view row", "no traffic row or log contains the token" (the global `PageViewTracker` in `src/app/[lang]/layout.tsx` must skip `/preview/*` paths), "draft product media is served to a logged-out visitor", "add-to-cart, wishlist and compare of a draft are rejected by the server". Verify: `node --conditions=react-server --test tests/integration/preview-render.test.mjs`; with the dev server, `curl -I http://localhost:3000/en/preview/<token>` shows the headers.

M2 evidence (lead re-ran 2026-12-12): commit 14d561c on `preview-w2-m2`, merged (a00f930); `tests/integration/preview-render.test.mjs` 16/16; agent also ran preview-links 11, catalog-read 18, catalog-product-code-service 4, content-publishing 13, compare-items 5, catalog-variants 14, cart-wishlist 9, all passing. After merging waves 1+2: unit suite 751 tests, 750 pass, 0 fail, 1 skipped; `npm run typecheck` in the main checkout reports 0 errors (worktrees showed 38 baseline errors because Next route types are not generated there). **NOT RUN: any real HTTP request to `/en/preview/<token>`; the route and its headers are covered by source-level and data-layer tests only. Must be run in T15 (also check that `/kz/preview/…` rewritten to `/kk` still gets the headers).** Findings: (1) draft product media is served to a logged-out visitor by `/media/<key>` and `/uploads/…` (no product-status check, `src/server/content/media.ts:125`); keys are random uuids, so this matters only if a key leaks, e.g. from the preview page's image URLs; left unchanged, **owner decision needed** (gate it, or accept). (2) cart, wishlist and compare reject drafts (tested). Deviations: `ProductPageBody` is `async` (legacy CMS reads inside it); extra header rule for bare `/preview/:path*` (the redirect `Location` carries the token); `getProductPreview` returns undefined for a product with zero non-archived variants; a variant with no active price shows 0.

### M3 — Shared admin pieces (wave 2, owner: `frontend-developer`)
- [x] **T9 `MobilePreviewFrame`.** `src/components/admin/preview/MobilePreviewFrame.tsx`, plus `device.ts` with `export const IPHONE_17_PRO_MAX = { width: 440, height: 956 } as const`. Props: `{ src: string | null; title: string; reloadKey?: string | number; emptyMessage?: string }`. Renders an `<iframe>` at 440 × 956 inside a rounded device frame, scaled with CSS to fit the available width, with a Reload button; `src === null` shows `emptyMessage`. Test first: "iframe has width 440 and height 956", "null src shows the message and no iframe", "changing reloadKey remounts the iframe". Verify: `npm run test:unit` (new `tests/unit/mobile-preview-frame.test.mjs`).
- [x] **T10 `PreviewLinkPanel` and client.** `src/components/admin/preview/preview-link-client.ts`: `getPreviewLink(kind, id)`, `regeneratePreviewLink(kind, id)`, `revokePreviewLink(kind, id)` calling `POST /api/admin/content` (T3 body). `PreviewLinkPanel.tsx` props `{ kind: PreviewKind; id: string | null; status: "draft" | "published" | "archived"; lang?: "en"|"ru"|"kk" }`: for a draft it shows the full URL (`<origin>/<lang>/preview/<token>`), Copy, Regenerate (with confirm) and Revoke; for a non-draft it says no preview link is needed; `id === null` (unsaved) shows "Save first". Tests first: "draft shows a copyable URL", "published shows no link", "regenerate asks for confirmation", "client sends the exact body". Verify: `npm run test:unit` (new `tests/unit/preview-link-panel.test.mjs`).

M3 evidence (lead re-ran 2026-12-12): commit 050c1aa on `preview-w2-m3`, merged; `tests/unit/mobile-preview-frame.test.mjs` + `preview-link-panel.test.mjs` 12/12; eslint on `src/components/admin/preview` clean. Limits: the repo component fixture has no DOM, so scaling (ResizeObserver), bezel look and real iframe reload are NOT verified; they are covered by M6 screenshots (A8). `revoke` then `Create link` calls `get`, and M1's `ensure` mints a new token when no live link exists.

### M5a — Product and blog editors (wave 3, owner: `frontend-developer`)
- [x] **T11 Product editor.** `ProductEditor.tsx`: add a "Mobile" button next to Preview that opens the frame (dialog/drawer) with `src` = the draft preview path when the product is a draft, else the public `/en/p/<code>`; add `PreviewLinkPanel`. Reload the frame after each save. Existing desktop Preview modal stays. Verify: `npm run typecheck`; manual: A8 screenshot at 440 px.
- [x] **T12 Blog editor.** New `src/app/admin/blogs/_components/BlogPreviewPanel.tsx` (frame + link panel for the open post), mounted from `BlogsScreen.tsx` in the edit form. Same rules as T11. Verify: `npm run typecheck`; A8 screenshot.

M5a evidence (lead re-ran 2026-12-12): commits 9747cc5 + 6deada7 on `preview-w3-m5a`, merged; `product-mobile-preview` + `blog-preview-panel` tests 12/12; full unit suite 763 tests, 762 pass, 0 fail, 1 skipped; eslint on touched files clean. Product status and code come from the saved payload (`editor.base`), not the unsaved form. Known limits: nothing run in a browser (A8 screenshots in T15); the blog modal closes on save, so the frame does not visibly refresh there (reopen the post to see the saved version); the draft link lags one render after a language switch; blog `archived` branch is unreachable.

### M5b — Banner editor (wave 3, owner: `frontend-developer`)
- [x] **T13 Embed route for the hero.** `src/app/admin/preview/hero/page.tsx` (staff-authenticated via `authorizeAdminPage`) renders the real `HomeHero` inside `NextIntlClientProvider` (English messages) and listens for `window.postMessage({ type: "hero-preview", banners: HeroBanner[], index: number })` from the same origin only, re-rendering with those banners. `AdminLayoutShell` renders children without admin chrome for `/admin/preview/*`. Test first: "message from another origin is ignored", "message from the same origin replaces the slides". Verify: new `tests/unit/hero-preview-embed.test.mjs`.
- [x] **T14 `HeroCropEditor`.** `src/components/admin/homepage/HeroCropEditor.tsx` props `{ image: string; value: {x:number;y:number;zoom:number}; onChange(v): void; banners: HeroBanner[]; index: number }`: the wide image with a draggable focal marker (pointer events, keyboard arrows for accessibility), a zoom slider 0.5–3 and a Reset button, and a `MobilePreviewFrame` with `src="/admin/preview/hero"` that receives `postMessage` on every change. Mounted in the Edit Hero Banner dialog in `HomepageScreen.tsx` (around line 1012); saved value goes into `HeroBanner.mobileCrop`; Reset removes it. Also fix the hint text at `HomepageScreen.tsx:999`. Tests first: "drag to 25%/60% emits {x:25,y:60}", "arrow key moves 1%", "zoom clamps to 0.5–3", "Reset emits undefined". Verify: new `tests/unit/hero-crop-editor.test.mjs`; `npm run typecheck`.

M5b evidence (lead re-ran 2026-12-12): commit e727ab6 on `preview-w3-m5b`, merged; `hero-preview-embed` 5 + `hero-crop-editor` 9 tests pass; after merging all waves: unit suite 778 tests, 777 pass, 0 fail, 1 skipped; `npm run typecheck` 0 errors in the main checkout; eslint clean on touched dirs. Extra file `src/app/admin/preview/page.tsx` (authorizes then 404s) was added because an existing test requires every `src/app/admin/*` folder to have a permission-checking `page.tsx`. **NOT RUN: real render of the embed and the crop editor in a browser (440 px layout, pointer drag, iframe postMessage round trip, `next/image` with uploaded hosts). Must be done in T15.**

### M6 — Verification (wave 4)
- [x] **T15 Full verification and review.** Run section 6 in full, record outputs here. `appsec-engineer` reviews T2, T3, T8 (token entropy, enumeration, caching, referrer leakage, same-origin checks). `code-reviewer` reviews the whole diff. `evidence-collector` captures A8 and A6 screenshots at 440 px (product, blog, banner, and the homepage hero before and after) into `docs/design-references/preview-links/`. Fix at most once per failed check, otherwise mark `[!]`.

## Live verification (lead, 2026-12-12, `npm run dev:stack -- --port 3200`, dev DB `storage/devdb`, test staff owner / product_manager / editor)
- Roles: `POST /api/admin/content` preview_link get for a draft product: owner 200, product_manager 200, editor 403 (no `catalog:write`), no cookie 401. (M1's note that the route needs `content:write` was wrong: the route does no permission check itself; the service checks `catalog:write` for products and `content:write` for blogs.)
- Product draft created through the admin editor (name, SKU, price, uploaded image) by the product_manager: link opens logged-out at 440 px with name, price and uploaded image; `/en/p/<code>` 404; sitemap has 0 matches; wrong token 404; headers on the 200 response: `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `<meta name="robots" content="noindex, nofollow">`. **`Cache-Control` was `no-cache, must-revalidate` in `next dev`, not `no-store`: must be re-checked against a production build.** `/kz/preview/<token>` also gets the headers; `/kk/…` and bare `/preview/<token>` redirect (the redirect keeps the token in the Location, `no-store` on it).
- Blog draft created through the admin editor by the editor role: link 200, public slug 404, sitemap and feed 0 matches; the editor dialog shows the real draft in the phone frame.
- Publishing (product via editor, blog via editor): both preview links then 404 and the public pages 200.
- Token leak: preview opened at 440 px, then a client-side navigation; the `/api/t` beacon body does not contain the token; no external hosts were requested; token appears in 0 rows of traffic tables (note: the headless beacon created no new `traffic_views` row, so the DB search alone is weak evidence; the beacon body check is the real evidence).
- Banner crop with an uploaded image at 440 px (real app): no crop img rect [0,0,440,468]; zoom 0.5 shows 53% of the image width, zoom 1 = 26.8% (same as the old cover), zoom 2 = 13.4%; x=0 aligns the left edge. The saved homepage at 440 px renders the same crop as the editor's phone frame (visual comparison of both screenshots); at 1280 px the crop slide has the same geometry as other slides; only the crop slide carries `data-mobile-crop` (1 of 9).
- Draft media: `/uploads/products/…` is served logged-out (200), as found by M2; needed for the preview to show images.
- Screenshots: `docs/design-references/preview-links/`.
- Observed, not fixed: the phone frame (956 px tall) is only scaled to the dialog width, so on a 900 px-high window the dialog has to be scrolled to see the bottom.

## Review results (lead, 2026-12-12)
Two read-only reviewers ran on `git diff 4bc964e..HEAD` (their sessions ended before the last part of each report could be re-requested; only what was received is recorded here).
- Security (appsec-engineer): token design sound (256-bit, unique-index lookup, 404 for everything else); authorization is enforced in the service per kind (no cross-kind IDOR). **HIGH-1 fixed:** the Google tag in `src/app/[lang]/layout.tsx` ran on preview URLs and would send the token as `page_location`; `Analytics` and `PageViewTracker` now share `src/lib/preview-path.ts` (`trackingSuppressed`) and stay off on `/preview/…` and inside the admin iframe (tests/unit/analytics-preview.test.mjs). **MEDIUM-1 fixed:** unpublishing used to revive an old shared link; migration 0033 now has triggers that revoke live links when a product or page leaves `draft` (two new integration tests, red before, green after). **Not changed (owner choices / follow-ups):** MEDIUM-2 no token expiry (a leaked link works while the item is a draft; a 14-day `expires_at` is a small follow-up); LOW token stored raw (needed so the editor can show the link again); LOW no rate limit on the public route (guessing is infeasible); LOW `get` creates a link on read (by design: a draft gets its link when first opened).
- Code review: public paths safe (draft reads behind explicit parameters, defaults unchanged; `FOR UPDATE` plus the partial unique indexes make ensure/regenerate/revoke race-safe). **Fixed:** phone frame for a published item counted as a visit (tracker now skips iframes); frame said "Loading the preview link…" forever after Revoke (new message); language switch refetched the link and could race with Regenerate (now only rebuilds the URL). **Not changed:** the cart buy button renders on a draft preview, but cart/wishlist/compare reject drafts on the server (tested by M2) and the draft in my live test showed as unavailable; hero zoom below 1 shows the slide background around the image on phones (this is what zoom-out means; documented, minimum stays 0.5); opening a draft blog in the editor creates its link (by design).

## 6. Verification
- `npm run test:unit` and `npm run test:legacy` — all pass (A5–A7).
- `npm run test:integration` — all pass (A1–A5; needs the local PostgreSQL, see `npm run db:local:up`).
- `npm run check:boundaries` — passes (server code stays out of client bundles).
- `npm run check` (lint, typecheck, build) — passes (A9).
- With the dev server: `curl -sI http://localhost:3000/en/preview/<draft-token>` returns 200 with `cache-control: no-store`, `x-robots-tag: noindex, nofollow`, `referrer-policy: no-referrer`; `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/en/p/<draft-code>` returns 404; `curl -s http://localhost:3000/sitemap.xml | grep -c <draft-code>` returns 0.
- Screenshots at 440 px for A6 and A8, saved under `docs/design-references/preview-links/`.

### Verification results (2026-12-12, branch `draft-preview-links` at 39b6610)
- `node --conditions=react-server --test tests/unit/*.test.mjs`: 782 tests, 781 pass, 0 fail, 1 skipped.
- `npm run test:legacy`: 339/339. `npm run check:boundaries`: passed.
- `npm run test:integration`: 708 tests, 707 pass, 1 fail. The failure was M2's source-level tracker test, broken by my move of the preview-path rule into `src/lib/preview-path.ts`; fixed and re-run (`preview-render.test.mjs` 16/16). The full integration suite was NOT re-run after that fix; `preview-links` + `database` tests (17/17) were re-run after the last migration edit.
- `npm run check` (run at 488b527): lint 0 errors (43 warnings), typecheck 0 errors, `next build` completed. Afterwards only tests, the migration timestamp and one removed lint directive changed (typecheck re-run: 0 errors); the build was not re-run.
- Production server (`next start`, port 3300, dev DB): draft preview link `/en/` and `/kz/` → 200 with `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`; unknown token → 404 with the same headers. One request returned a 500 (`Connection terminated due to connection timeout`) while the database was busy with the test suite; repeated requests were 200.
- Refactor diff (T7): published product page `/en/p/90000001` and blog `/en/blog/preview-test-draft-article` on current code (production build) vs `4bc964e` (dev server): visible text, JSON-LD and meta/canonical/robots identical; the markup differs only in stylesheet/preload link tags (dev vs production build output).
- Acceptance: A1–A4 live checks above (draft link 200, public URL 404, sitemap/feed absent, bad/revoked/post-publish token 404) + integration tests; A5 tests (43-char base64url token; not in public payloads); A6/A7 real-app crop measurements at 440 px and 1280 px; A8 screenshots in `docs/design-references/preview-links/`; A9 `npm run check`.

## 7. Rollback
Everything is additive. Migration `0033_preview-links` only creates a new table; to undo, drop `preview_links` and remove `0033` and its journal entry. Without the table the editors' link panel shows an error but nothing else breaks. If a wave fails, restore these by `git checkout <base> -- <files>`: wave 1 `drizzle/`, `src/server/db/schema/content.ts`, `src/server/content/`, `src/lib/cms/`, `src/components/home/`; wave 2 the files in the M2 and M3 write scopes; wave 3 the files in the M5 write scopes. Banners without `mobileCrop` render as today, so the field can stay in saved data after a rollback. Unrelated dirty file `docs/plans/2026-11-23-homepage-archive-delete-uploader-xl.md` and `.claude/worktrees/` are not ours and stay untouched.

## Wave notes (from advisor review, 2026-12-12)
- Before M3/M5, check `next.config.ts`, `src/proxy.ts` and `deploy/` for `X-Frame-Options` / `frame-ancestors`; the storefront preview and `/admin/preview/*` must allow same-origin framing, or every phone frame is blank (A8). Grep so far found none in `next.config.ts` or `src/proxy.ts`.
- Worktree agents cannot see this plan (untracked): task text is pasted into each contract. Worktrees need `node_modules` (symlink); integration tests use embedded Postgres. An agent that cannot run a check reports it as not run.
- The three `.claude/worktrees/agent-*` trees existed before this work and are not ours.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-12-12: requirement drafted from interview (preview links, mobile preview, banner crop = slide + zoom).
- 2026-12-12: requirement approved by the owner. Plan (sections 4–7) written, awaiting approval.
- 2026-12-12: plan approved by the owner. Status Executing.
- 2026-12-12: owner chose to build on current HEAD of `traffic-dashboard-v2` (includes Traffic v2 commits rolled back in production). Work branch `draft-preview-links`. Commit rule changed: agents commit on worktree branches, lead merges per wave.
- 2026-12-12: wave-1 worktrees created by the harness on the wrong base (b79852f); agents stopped without writing code; lead recreated them from `draft-preview-links` under /home/nick/worktrees/grmn-preview-m1 and -m4 (branches preview-w1-m1, preview-w1-m4). Later waves: lead creates the worktrees.
- 2026-12-12: owner decision: accept that draft product images load by their random file key without login (no status gating).
- 2026-12-12: lead added a one-line fix in `src/server/auth/admin-schemas.ts` (outside M4's write scope, needed so `mobileCrop` can be saved); logged as an in-scope implementation detail of T4.
- 2026-12-12: T4–T8 tightened (zoom-out semantics, round-trip test, realistic draft fixture, tracker/token exclusion, add-to-cart rejection) after advisor review.

## Result
Delivered: (1) private preview links for draft products and blogs (token table + migration 0033, service, admin API, `/[lang]/preview/[token]` route rendering the real storefront components, noindex/no-store/no-referrer, excluded from tracker and Google tags); (2) phone-frame mobile preview (440 × 956, iPhone 17 Pro Max) with link panel in the product and blog editors; (3) hero banner mobile crop (focal point + zoom 0.5–3, mobile only) with a live phone preview in the banner editor. Checks run: see Verification results and Live verification. Gaps: no real phone or device was used; unsaved edits are not shown in the product/blog frames by design (save to refresh; the blog dialog closes on save, so reopen it); ru/kk editor screens and a draft with several variants were not exercised in a browser; previews work only on the PostgreSQL backend; the full integration suite was not re-run after the last test fix. Follow-ups / owner decisions: (a) DECIDED by the owner 2026-12-12: accept that draft product images load by their random file key without login (needed for the preview to show them); token-aware gating can be a later follow-up; (b) links have no expiry (a 14-day `expires_at` is a small addition); (c) the phone frame is scaled to the dialog width only, so on a short window the dialog has to be scrolled; (d) zoom below 1 shows the slide background around the image on phones.

## Handoff
All 15 tasks done on branch `draft-preview-links` (from `traffic-dashboard-v2` HEAD 4bc964e, so it includes the Traffic v2 commits rolled back in production; owner chose this). Nothing pushed, merged into another branch or deployed. Before any deploy: (1) migration 0033 has a new `when` timestamp (1797092575126) and adds triggers; production reported 35 migrations on the traffic handoff while this branch has 34 and other branches reach 0042, so check the migration list on production first; (2) the dev database `storage/devdb` (gitignored) already applied an earlier 0033 without the triggers and holds test staff and test content (not for production). Worktrees and wave branches were removed; the three older `.claude/worktrees/agent-*` trees are not ours.

## Deploy (2026-12-12, owner: "port it onto live and deploy")
The feature branch was forked from `traffic-dashboard-v2` (278 commits behind live), so it was NOT deployed as is. It was ported onto live `7d591c0` as branch `draft-preview-live` (head `abf1ba2`; migration renumbered `0043_preview-links`; conflicts in blog page, robots, editors and homepage screen resolved; preview variant query updated to live's stock/pre-order columns after an integration failure).
- Checks on the port: typecheck 0 errors; lint 0 errors; unit 1052/1053 (1 skipped); legacy 367; boundaries pass; integration 844/844; Docker build compiled with the new routes.
- Deploy: dump `predeploy-preview-links-abf1ba2.dump` (22 MB, 1265 entries), env backup `production.env.bak-7d591c0-pre-preview-links`, migrate (46 applied; `preview_links` + 2 triggers exist), `switch-version.sh abf1ba2`. Live is grmn:abf1ba2 / grmn-ops:abf1ba2.
- Live checks: /en /ru /kz /en/blog, a product page, sitemap and robots 200; unknown preview token 404 with no-store, noindex, no-referrer; robots disallows /preview/; preview-link API without login 401; no app errors in the first minutes.
- NOT checked live: creating a draft and opening its link as staff (no staff session used; no test data written to production). Please try once in the admin.
- Rollback: `switch-version.sh 7d591c0` (the new table is ignored by old code; no DB change to undo).
