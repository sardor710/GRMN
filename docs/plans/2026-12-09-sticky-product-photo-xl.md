# Sticky product photo while scrolling variants — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done | W2 | 4/4 | 2026-12-09 | Owner says "Deploy" (switch-version.sh 1b5d2e6 + restart proxy; rollback 8c27067) |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** on desktop product pages (≥1024 px), the photo column stays on screen while the shopper scrolls a long variant list on the right (bands have 17–84 option buttons), so the photo always shows the variant just picked. When the end of the buy box is reached, the photo scrolls away with the page as normal.
- **Deliverables:** CSS-only sticky gallery column in `src/components/ProductTop.tsx`; unit test; staging check; deploy on owner's "Deploy".
- **Constraints:** smooth and light — CSS `position: sticky`, no scroll listeners or JS; no change below 1024 px (owner chose option A); customers never see `$`; admin/i18n untouched; no migration.
- **Non-goals:** phone layout (option B, a small pinned strip with the chosen band's photo + colour name — later); variant picker redesign; header changes.
- **Assumptions:** the site header is not sticky (checked: SiteHeader has no sticky/fixed), so the photo can pin near the top of the viewport; no ancestor of the gallery sets `overflow` (checked product-page.tsx, layout, globals.css).
- **Open questions:** none.

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| A1 | At 1440×900 on a band page (553030), after scrolling the buy box by 800 px the main photo's top is still within the viewport (0–40 px from top) and fully visible | auto | Playwright script on staging: `getBoundingClientRect()` of the main photo before/after scroll |
| A2 | After scrolling past the end of the buy box, the photo scrolls up with the page (never overlaps the tabs) | auto | same script: photo bottom ≤ tab bar top |
| A3 | Clicking a swatch while scrolled down changes the visible main photo | auto | same script: main image `src` changes, photo in viewport |
| A4 | At 390 px the layout is unchanged (photo not sticky) | auto | same script: computed `position` of the gallery column = `static` |
| A5 | A watch page with a short buy box looks the same as before (no jump) | manual | screenshots 1440 before/after |
| A6 | Unit/legacy/typecheck/lint pass | auto | `npm run typecheck`, `npx eslint`, `node --conditions=react-server --test tests/unit/*.test.mjs`, `npm run -s test:legacy` |

Manual spot checks: owner scrolls a band page on the live site.

## 3. Anti-drift
- **Primary objective:** the shopper sees the photo of the variant they pick while scrolling a long option list on desktop.
- **Proxy signals (not success by themselves):** tests pass; the class is present in the HTML.
- **Intended scope:** one gallery wrapper class change + test + verification.
- **Completion target:** full delivery (desktop).

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 | Sticky gallery column (desktop) | `frontend-developer` approach, done directly (agent_direct, `superpowers:test-driven-development`) | `src/components/ProductTop.tsx`, `tests/unit/` | – |
| M2 | Browser verification on staging | `evidence-collector` approach (verifier, done directly with Playwright) | scratchpad only | M1 |

Gaps (no fitting skill): none. One wave each; no parallel work (tiny scope).

## 5. Tasks
### Wave 1 — M1
- [x] **1.1 Failing test** `tests/unit/product-top-sticky.test.mjs`: render `ProductTop` with the component fixture; the gallery column's className matches `/\blg:sticky\b/`, `/\blg:top-4\b/`, `/\blg:self-start\b/` and has no bare `sticky` (below 1024 unchanged). Run → FAIL. *(evidence: "AssertionError: gallery has lg:sticky")*
- [x] **1.2 Implement**: add `lg:sticky lg:top-4 lg:self-start` to the gallery wrapper (`<div className="flex flex-col-reverse … lg:pr-[46px]">`, ProductTop.tsx:292). Run test → PASS; typecheck, lint, unit, legacy → pass. Commit. *(evidence: test 1/1; typecheck 0; eslint 0; unit 971 pass/0 fail; legacy 363/363)*
### Wave 2 — M2
- [x] **2.1** Build `grmn:<commit>` / `grmn-ops:<commit>`, run on staging (backup staging env first). *(grmn:1b5d2e6 / grmn-ops:1b5d2e6, app/ops exit 0; staging env.bak-8c27067-pre-sticky; staging /en/p/553030 200)*
- [x] **2.2** Playwright on staging: A1–A4 on 553030 and one watch page; screenshots 1440 (top, mid-scroll, end) and 390. Record results here. *(band 553030, 84 swatches, buy box 1790 px: PASS A1 photo top 16 px after 800 px scroll; PASS A3 swatch #80 clicked while scrolled, photo src changed, photo top 16; PASS A2 end+0/+600/+2000 photo bottom 499/316/-213 vs tabs top 980/380/-149; PASS A4 phone gallery position static, photo scrolls away; PASS A5 watch 1989182 photo bottom 58 < tabs 122; 0 page errors. Screenshots looked at: mid-scroll photo beside the bottom swatch rows; end: photo leaves with the page above the tabs.)*

## 6. Verification, rollback, cleanup
- Deploy (only on owner's "Deploy"): pg_dump + env backup, `switch-version.sh <commit>` + restart proxy. Rollback: `switch-version.sh 8c27067`. No migration.
- Cleanup: scratchpad build dir; no files in ~/tools/browser left behind.

## Revisions
- 2026-12-09: owner chose option A (desktop only); option B (phone pinned strip) later.

## Result
- Delivered: `src/components/ProductTop.tsx` gallery column `lg:sticky lg:top-4 lg:self-start` (CSS only); test `tests/unit/product-top-sticky.test.mjs`.
- Checks: unit 971 pass/0 fail, legacy 363/363, typecheck 0, eslint 0; staging browser A1–A5 PASS.
- Gaps: none. Follow-up: option B (phone pinned strip) when the owner asks. Note: swatches look pale on staging because the staging copy has no stock for most bands (not from this change).

## Handoff
Branch `sticky-gallery` off `product-tabs-cleanup` (live 8c27067) in worktree /home/nick/worktrees/grmn-discounts-photos. Code head 1b5d2e6; images grmn:1b5d2e6 / grmn-ops:1b5d2e6 on staging (running). Next: deploy on owner's "Deploy".
