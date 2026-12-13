# Footer builder, info pages, private share links, blog editor redesign, product editor variant sections — XL Plan

> Managed by `/vibe`. Single spec + tracker. The owner pre-approved all picks ("plan everything first and go ahead with your picks I approve, do not stop… stop before deploying"), so the requirement and plan gates are waived. **Do NOT deploy.**

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done – partial | 4 of 4 | 7/7 | 2026-12-12 | Owner review in a browser; deploy only on the owner's word |

Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked · `[-]` dropped

## 1. Requirement (owner's words, structured)
1. **Footer builder.** Like the category (mega-menu) builder: admin edits footer **columns** and **sub-items**. Each item opens an attached **link** or a **blank page**. Blank pages are filled with rich text in **CKEditor** (same editor as elsewhere) so a moderator can write Offer (oferta), Warranty, Company info, etc.
2. **Private share links** for review by the team, for **products, blogs and footer pages**. Pages reached by link must not be on the site: not in search, SEO (sitemap, indexable), product lists — only reachable via the link. *Finding:* the link system exists (migration 0033) but works only for drafts; published/archived items show "No preview link needed", so the owner sees nothing.
3. **Hire design/frontend agents and skills** (ui-designer, ux-architect, frontend-developer, reviewers) — see module map.
4. **Blog writer redesign:** full-screen editor, advanced CKEditor (like other pages), settings, categories, etc.; split into 3 pages **General / Body / SEO** like the product editor.
5. **Product page (editor) redesign:** variant ("version") texts move out of the Variants tab into their own sections: in **Overview**, **Specs** and **In the box**, a variant switcher (name + SKU) selects which variant's content is edited. Each section gets **Import from…**: import/link overview, specs, in-the-box from any other model/variant, or make a custom one. Today only "inherit from main model" exists; main stays the default.

## 2. Picks (my decisions, approved in advance)
- **Share link = "Private link".** Works for any status (draft, published, archived). Opening it renders the real storefront page, `noindex` + `no-store`, never in sitemap/feeds/lists. Draft items stay invisible publicly. Remove the draft-only rule and the revoke-on-publish triggers (migration 0034). Kinds: `product`, `blog`, `page` (info page). Variants are covered by the product link. A prominent "Share link" button sits in each editor header.
- **Footer data:** JSON at `store_settings.presentation_config.footer` (same pattern as `megaMenu`): `{ columns: [{ id, title:{en,ru,kk}, items: [{ id, label:{en,ru,kk}, type:'link'|'page', href?, pageId? }] }] }`. No config → built-in footer stays (current look unchanged). Limits: ≤6 columns, ≤20 items per column.
- **Info pages:** `pages.kind='info'` (CHECK widened in 0034), title/body(rich HTML)/SEO/translations en-ru-kk, status draft|published. Public route `/[lang]/info/[slug]`; only published pages render; footer items pointing at unpublished pages are hidden. Published info pages are in the sitemap unless `noIndex`.
- **Shared `RichTextEditor`** extracted from `OverviewEditor` (CKEditor 5, GPL key already in use); used by Overview, blog body and info pages. Blog/info HTML sanitizer widened (img, figure, table, YouTube embed), body limit raised to 400 000 chars.
- **Blog editor:** full-screen sheet cloned from the ProductEditor shell, tabs General / Body / SEO, locale tabs EN/RU/KK, share-link + mobile preview, existing `SEOEditor`.
- **Variant content sources:** new `product_variants.content_sources jsonb` (`{specs?|overview?|box?: <variantId>}`; migration 0035). Per block per variant: *Same as main* (default) · *Linked to variant X (any product)* · *Custom*. No chaining (a link reads the source's own override, else the source product's block) so cycles are impossible. Import has two modes: **Copy** (becomes custom) and **Link**. Deleting/archiving a source falls back to main with a warning.

## 3. Acceptance
| ID | Criterion | Mode | Check |
|---|---|---|---|
| A1 | Private link can be created for a **published** product, blog and info page and opens the page with `noindex`, `no-store`; invalid/revoked token → 404 | auto | integration test + curl |
| A2 | Draft product/blog/info page: public URL 404, absent from lists, sitemap, feeds; private link works | auto | tests |
| A3 | Admin can add/rename/reorder/delete footer columns and items (link or page), trilingual labels; storefront footer reflects it; empty config keeps the current footer | auto+manual | unit + screenshot |
| A4 | "Blank page" item opens `/[lang]/info/[slug]` with CKEditor-authored HTML sanitized; unpublished → 404 | auto | test |
| A5 | Blog editor is full screen with General/Body/SEO tabs, CKEditor body (EN/RU/KK), images/tables saved and rendered on storefront; old plain-text posts still open and render | auto+manual | tests + screenshots |
| A6 | Product editor: Overview, Specs, In-the-box each have a variant switcher (main + variants with name & SKU) and edit that variant's block; storefront shows the variant's content | auto+manual | tests + screenshots |
| A7 | Import from… copies or links a block from any variant/product; link follows source edits; main remains default; deleting a source falls back to main | auto | unit + integration |
| A8 | `npm run check` passes (lint, typecheck, build) and existing test suites stay green | auto | commands |

## 4. Modules and skill map
| Module | Outcome | Owner / support / verifier | Write scope | Depends |
|---|---|---|---|---|
| M0 | Shared `RichTextEditor`; widened blog/info sanitizer + limits | `frontend-developer` (owner) | `src/components/admin/rich-text/`, `src/components/admin/product-editor/OverviewEditor*`, `tabs/OverviewTab.tsx` (wrapper only), `src/server/content/sanitize.ts`, `src/lib/cms/content-input.js`, `src/server/auth/admin-schemas.ts` (blog content limit only) | – |
| M1 | Private links for any status + `page` kind; migration 0034 (drop draft-only triggers, widen pages.kind to `info`); header "Share link" button component | `backend-architect` (owner), `superpowers:test-driven-development` | `drizzle/0034_*`, `drizzle/meta/_journal.json`, `src/server/db/schema/content.ts`, `src/server/content/preview-links.ts`, `src/server/content/runtime.ts`, `src/app/[lang]/preview/`, `src/components/admin/preview/`, `tests/**/preview*` | – |
| M2 | Footer builder: info-page service + API, footer config API, `/admin/footer` UI, `/[lang]/info/[slug]`, footer provider, sitemap | `ux-architect` + `ui-designer` (design spec), `frontend-developer` + `backend-architect` (owners), `seo-specialist` (sitemap/noindex review) | `src/server/cms/footer*`, `src/server/cms/info-pages*`, `src/app/api/admin/footer/`, `src/app/admin/footer/`, `src/app/[lang]/info/`, `src/components/home/HomeFooter*`, `src/components/footer/`, `src/lib/content.ts`, `src/app/[lang]/layout.tsx`, `src/app/sitemap.ts`, `src/components/admin/AdminSidebar.tsx`, tests | M0, M1 |
| M4 | Product editor: variant switcher in Overview/Specs/In-the-box, content_sources (0035), Import from… | `ux-architect` (flow), `frontend-developer`, `backend-architect` (owners), `superpowers:test-driven-development` | `drizzle/0035_*`, `src/server/db/schema/catalog.ts`, `src/lib/catalog/variant-content.ts`, `src/lib/cms/variant-content-edit.ts`, `src/lib/cms/types.ts`, `src/server/cms/catalog-*`, `src/server/cms/product-*`, `src/server/catalog/service.ts`, `src/components/admin/product-editor/**` (except OverviewEditor internals), tests | M0 |
| M3 | Blog editor full-screen redesign (General/Body/SEO) | `ui-designer` (design), `frontend-developer` (owner) | `src/app/admin/blogs/**`, `src/app/[lang]/blog/[slug]/article-view.tsx` (rich rendering), `src/lib/cms/types.ts` (blog only) | M0, M1 |
| M5 | Verification, security, visual evidence | `evidence-collector`, `code-reviewer`, `appsec-engineer`, `superpowers:verification-before-completion` | `docs/plans/`, `docs/design-references/` | all |

Gaps: none. Parallel units use their own worktrees; the lead merges and resolves `drizzle/meta/_journal.json` (1 entry per migration).

Waves: **W1** M0 ‖ M1 · **W2** M2 ‖ M4 · **W3** M3 · **W4** M5.

## 5. Tasks
- [x] M0 shared RichTextEditor + sanitizer — merged; typecheck clean, test:unit 795 pass/0 fail
- [x] M1 private links any status + info kind (0034) — merged; preview integration 15+19 pass (agent run, real Postgres), unit pass
- [x] M2 footer builder + info pages — merged; tsc clean, test:unit 816 pass, footer integration 4/4 + preview 19/19 (agent run)
- [x] M4 product variant sections + import (0035) — merged; tsc clean, variant-content-sources integration 3/3, unit pass
- [x] M3 blog editor redesign — merged; tsc clean, test:unit 824 pass, cms-services 26/26 incl. HTML round trip
- [x] M5a appsec review — no sanitizer/href/token-leak bypass found; fixed: info-page delete now revokes its private links; link sources limited to same product or non-archived variants of published products (tsc clean, related integration 7/7). Not fixed (low, documented): plaintext tokens, no link expiry, external https images allowed
- [x] M5b verification — tsc 0 errors; `npm run build` OK (151 pages); test:unit 824/824; test:integration 721/721; test:legacy 342/342; check:boundaries OK; post-fix targeted integration 77/77. `npm run lint`: 1 error (PreviewLinkPanel.tsx setState-in-effect, present in the committed file before this work) + warnings. NOT done: browser/screenshot verification (admin needs login; no UI was opened).

## 6. Verification / rollback / cleanup
`npm run check`, repo test scripts (see package.json), screenshots in `docs/design-references/`. Rollback: all migrations additive (0034 only widens a CHECK and drops triggers; 0035 adds a column). Remove merged worktrees created by this run. No commit unless asked; no deploy.

## Result / Handoff
**Delivered:** private links for any status (product, blog, info page; migration 0034); footer builder at /admin/footer (columns > link or page items, EN/RU/KZ) + info pages with a full-screen CKEditor editor, storefront /[lang]/info/[slug], sitemap for published pages; shared RichTextEditor + wider article sanitizer; blog editor full-screen General/Body/SEO; product Overview/Specs/In-the-box with variant switcher, Custom/Linked/Main sources and Import from… (migration 0035).
**Gaps:** nothing was opened in a browser (admin UIs untested visually; CKEditor first-onChange dirty flag unverified). Blog publish date is read-only (server sets it); blog slug locks after first save. Footer starts empty (no 'convert built-in footer' button). Linked product content: archived/unpublished sources fall back to main. Low-severity review items left: plaintext link tokens, no link expiry, external https images allowed in article bodies. The two security fixes have no dedicated new assertions.
**Changes are uncommitted** in /home/nick/GRMN (branch draft-preview-links); migrations 0034, 0035 must be applied on deploy. Not deployed.
**Handoff:** to continue, open /admin/footer, a blog editor and a product editor in the dev server and screenshot/fix visual issues; then commit and deploy on the owner's word.

## Deploy (2026-12-12, owner: "deploy it so i can check it")
The branch was 286 commits behind live, so the work was ported onto live 54e49ed as branch `feature-pages-live` (worktree /home/nick/worktrees/grmn-feature-live, head d314d6d, local, not pushed). Judgement calls by the port: live's product OverviewEditor and live's blog body editor/sanitizer (`BlogBodyField`, `sanitizeBlogHtml`) were kept as they are; the new simple RichTextEditor and `sanitizeArticleHtml` serve info pages only; migrations renumbered 0044_private-links and 0045_variant-content-sources.
- Port checks (agent run): tsc 0 errors, lint 0 errors, unit 1111/1112 (1 skipped), legacy 369, boundaries pass, integration 856/857 then the one fixed test re-run alone (cms-services 27/27; full suite not re-run), build OK.
- Deploy: dump `predeploy-footer-pages-54e49ed.dump` (22 MB, 1279 entries); migrations rehearsed on a throwaway Postgres restored from that dump (apply + re-apply no errors); images grmn:d314d6d / grmn-ops:d314d6d built from `git archive` with the production origin and Yandex key; migrate on prod (48 migrations, triggers dropped, content_sources present); `switch-version.sh d314d6d` + proxy restart. Env backup production.env.bak-54e49ed.
- Live checks: /en /ru /kz /en/blog /sitemap.xml /robots.txt 200; product page 200; footer still the built-in one (Customer Service, Support Center, Warranty Information); unknown /info slug and preview token 404 with no-store, noindex, no-referrer; sitemap has no preview link; /admin redirects to login; footer admin API 401 without login; no app errors in logs.
- NOT checked: anything behind the staff login (footer builder, info page editor, blog editor, product variant sections, share-link button) — no browser, no staff session used. New admin screens are English-only (not in messages/admin/*). test:cms-ui not run.
- Rollback: `/home/nick/grmn-production/switch-version.sh 54e49ed` (0044 only drops triggers/widens a CHECK, 0045 adds a column; old code ignores both).

## Follow-up 2026-12-13: background auto-translate (deployed as 77fe0b7)
- Product editor's translate button queues a worker job (`translations.product`, migration 0046 `translation_jobs`); the worker translates the saved product into RU/KZ, fills only empty fields, stores into `product_translations` and bumps the product version. The editor can be closed; "Reload product" shows the result.
- Checks: full integration 859/859, unit 1104/1105 (1 skipped), legacy 369/369, boundaries pass, lint 0 errors. Not clicked through behind staff login.
- Rollback: `switch-version.sh 7d9c635` (migration 0046 is additive).
