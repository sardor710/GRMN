# Traffic dashboard v2: trends, comparison, richer data, professional UI — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Update the markers and the Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Rolled back | – | 11/11 | 2026-11-26 | Owner asked to go back to the previous version; ask what to change |

Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** Admin ▸ Traffic should read like a professional analytics dashboard. The owner (2026-11-26) said: "still some big blocks where there is less info, just made big blocks to fill the gap… show that data more professionally… add more data like trends and comparison… make it much better."
- **Scope:** option **A, traffic only**, chosen by the owner. No DB migration and no checkout change. Orders/revenue per source (option B) is a separate later project.
- **Deliverables:**
  1. **Comparison with the previous period** on the main numbers and per source and product, e.g. "↑ 12 vs previous 7 days".
  2. **Sparklines** (daily trend) inside the KPI tiles.
  3. **Visit quality:** average visit length for visits with 2+ pages, pages per visit, the share of single-page visits, and new vs returning visitors.
  4. **Pages:** top landing pages (visits, single-page share) and the most viewed pages (views, visitors; product pages show the product name).
  5. **Audience:** visitor language (EN/RU/KZ), browser, and referring sites.
  6. **Visits-by-day chart** with an optional overlay of the previous period.
  7. **Layout:** every block sized to its content. Low-row lists (devices, languages, browsers) become compact strips or small multiples, not tall cards. With sparse data, blocks shrink or merge instead of standing empty.
- **Comparison rules:**
  - The previous window has the same length and sits immediately before the selected range.
  - If that window starts before the first tracked day (tracking began 2026-11-26 on prod), there is no previous value. The UI shows "no earlier data", never −100% or +∞.
  - A range ending today compares against the previous window cut at the same time of day (Today vs yesterday up to now).
  - For small counts (previous < 20) show the absolute change ("+3"); otherwise show a percentage.
  - Windows are built in SQL with the Almaty local-day bounds.
- **Constraints:**
  - Keep the smoke selectors: `data-platform`, `data-medium`, `data-campaign`, `data-product`, `data-device`, `data-tile`, `section[aria-label="Busiest hours and weekdays"]`.
  - `shared.tsx` also feeds Campaign links, which must not regress.
  - Existing API fields stay; new fields are additive.
  - No `$`. Staff browsing stays uncounted.
  - Admin house style: Garmin admin classes, black text, single-hue blue data colours (per the dataviz skill).
- **Non-goals:** sales attribution; a real-time view; exports; changes to Campaign links; tracking changes.
- **Assumptions:** read volume is small, so plain SQL over the raw tables is fine. Referrer hosts are empty so far on prod (all direct visits), so the block must handle empty data gracefully.

## 2. Acceptance
| ID | Criterion | Mode | Check |
|---|---|---|---|
| A1 | `summary` returns current + previous (or null before tracking), plus new/returning, avg visit length, pages per visit, single-page rate | auto | integration `traffic-reports.test.mjs` |
| A2 | "Today" compares against yesterday up to the same time; a previous window before the first tracked day gives null | auto | integration |
| A3 | `timeline` returns daily visitors and an aligned previous series; `sources`/`products` return previous counts | auto | integration |
| A4 | New views `pages` and `audience` return correct, Almaty-bucketed numbers | auto | integration |
| A5 | UI renders the sparse shape (prod: 3 visits, 1 day) without big empty blocks, at 1440 and 390 | manual + screenshot | reviewer + owner |
| A6 | UI renders the busy shape (about 160 visits over 30 days) with deltas, sparklines and overlay | screenshot | reviewer |
| A7 | Smoke selectors intact; Campaign links unchanged | auto | Playwright counts |
| A8 | tsc 0, eslint clean, unit + integration pass, `next build` passes (image build) | auto | §6 |
| A9 | Owner approves the look (screenshots shared) before deploy | manual | owner |

## 3. Anti-drift
- **Primary objective:** the owner finds the page professional, dense with useful information and free of filler, including today when there is almost no data.
- **Proxy signals (not success by themselves):** a reviewer PASS on busy seeded data; green tests; "more cards".
- **Intended scope:** `src/server/traffic/reports.ts`, `src/server/traffic/runtime.ts` (view dispatch), `tests/integration/traffic-reports.test.mjs`, `src/app/admin/traffic/_components/*`.
- **Completion target:** full delivery on branch `traffic-dashboard-v2` (from `signup-traffic-ui`, which is the live code); deploy only on the owner's word.

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 | Report API v2 (DTOs below) | lead + `superpowers:test-driven-development` (owner) | `src/server/traffic/reports.ts`, `runtime.ts`, `tests/integration/traffic-reports.test.mjs` | – |
| M2 | Design contract: layout, block sizing, components, sparse/busy states | `ui-designer` agent (support), `dataviz` skill | scratchpad `traffic-v2/design-contract.md` (read-only on repo) | DTOs (this file) |
| M3 | Implement the new dashboard | `frontend-developer` agent (owner, own worktree from `traffic-dashboard-v2` tip) | `src/app/admin/traffic/_components/*` | M1 merged, M2 |
| M4 | Visual QA on sparse and busy | `ui-finish-gate-reviewer` (verifier) | read-only | M3 |
| M5 | Owner look → deploy | lead | prod | M4 + owner |

Waves: **W1** M1 ‖ M2 (disjoint) · **W2** M3 · **W3** M4 (one fix round) · **W4** M5 (on the owner's word).

### Fixed DTOs (additive; existing fields keep their meaning)
```ts
interface Totals { clicks: number; visitors: number; pageViews: number; newVisitors: number; returningVisitors: number;
  avgVisitSeconds: number | null /* visits with ≥2 pages */; pagesPerVisit: number | null; singlePageRate: number | null /* 0..1 */ }
interface SummaryDTO extends Totals { previous: Totals | null; previousRange: { from: string; to: string }; trackingSince: string | null }
interface TimelineDTO { days: { date: string; clicks: number; pageViews: number; visitors: number }[];
  previous: { date: string; clicks: number; pageViews: number; visitors: number }[] | null /* same length, aligned by index */ }
// PlatformDTO += previousClicks: number | null
// ProductViewsDTO.products[] += previousViews: number | null
interface PagesDTO { landing: { path: string; visits: number; singlePageRate: number }[];
  pages: { path: string; views: number; visitors: number; productName: string | null }[] }   // top 10 each
interface AudienceDTO { languages: { locale: string | null; clicks: number }[]; browsers: { browser: string | null; clicks: number }[];
  referrers: { host: string; clicks: number }[] }   // top 10 referrers
```
`previous` is null when the previous window starts before `trackingSince` (the first stored visit's local day) or when nothing has been tracked yet.

## 5. Tasks
### M1 — Report API v2 (W1, lead)
- [x] 1.1 Failing integration tests for A1–A4 in `tests/integration/traffic-reports.test.mjs`.
- [x] 1.2 `reports.ts`: windows with an end-bound cutoff (`least(end, now() - shift)`), totals helper, summary/timeline/sources/products previous, `pages`, `audience`; register the views in `runtime.ts`.
- [x] 1.3 Green: traffic-reports + traffic-collect 28/28, tsc 0, eslint clean. Old summary/timeline/products tests were updated for the additive fields.

### M2 — Design contract (W1, ui-designer)
- [x] 2.1 Before screenshots (used the round-1 busy/empty/390 shots; the sparse shape was described from the prod query) of the sparse prod shape (3 visits, 1 day) and of the busy shape.
- [x] 2.2 Contract: docs/design-references/2026-11-26-traffic-v2-design-contract.md (322 lines; sparse → one "Overview of N visits" panel). Gaps answered; landing productName added (ee597c8). Contract: grid, block hierarchy and size rules, KPI tile anatomy (value, delta, sparkline), comparison states, compact strips, empty/sparse rules, 1440/1024/390.

### M3 — Implementation (W2, frontend-developer)
- [x] 3.1 Implement against the contract and the DTOs; keep the selectors; Campaign links untouched. — d990ba5 (agent), merged 15bcd41. Deviations: visit quality is a full-width strip (as a 4th column it stretched the tiles); the sparse merge triggers on clicks < 20 only; the Sources tree stays in sparse when expandable (the smoke test runs sparse).
- [x] 3.2 Screenshots of sparse and busy at 1440/1024/390, plus empty; tsc and eslint clean. — scratchpad/traffic-v2/*.png; selectors counted in busy, smoke and sparse shapes; 0 console errors; no `$`.

### M4 — QA (W3)
- [x] 4.1 Finish-gate review using the sparse shots and the owner's words; at most one fix round. — NEEDS WORK (1 high: "0% returning" was false when tracking began inside the range). Fixed in c298ed0: returning now means the visitor came back (a non-first visit), l./www. referrers fold together, the empty range shows no tiles, the hour strip names the day, tile notes wrap. Re-shot sparse, busy 30d/90d and empty (90d: 93 returning, 58%); selectors intact; 0 console errors.
- [x] 4.2 `npm test` on c298ed0 (exit 0): legacy 335/335, unit 724/0, integration 679/679, boundaries ok. The image build (`next build`) runs at deploy.

### M5 — Ship (W4)
- [x] 5.1 Share the screenshots with the owner, and deploy on their word (dump, env backup, switch-version), then verify live.

## 6. Verification
`npx tsc --noEmit` · `npx eslint src/server/traffic src/app/admin/traffic` · `node --conditions=react-server --test tests/integration/traffic-reports.test.mjs` · `npm test` · docker image build.

## 7. Rollback
Additive API, no migration. Code: revert on branch `traffic-dashboard-v2`. Prod: `switch-version.sh 1d5e957`. Leave `docs/plans/2026-11-23-…` and `.claude/worktrees/` alone (not ours).

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-11-26: owner chose option A (traffic only) and said "go ahead". The look-approval gate moves to before deploy (A9).

## Result
Delivered on branch `traffic-dashboard-v2` (local; tip after this commit): report API v2 (4212964, ee597c8, c298ed0); UI v2 (d990ba5, merged 15bcd41); review fixes c298ed0.
Checks: npm test all green (see 4.2); Playwright selector counts in busy, smoke and sparse; 0 console errors; no `$`.
Gaps: cms-smoke not run itself (its selectors were checked on the equivalent smoke-shape seed); `next build` happens at the image build; not deployed.
Follow-ups (optional): show category names instead of `/c/...` paths; a later project for sales by source (option B).

## Handoff
Branch `traffic-dashboard-v2` (from signup-traffic-ui e153164 = live 1d5e957) is complete and tested, but not pushed or deployed. Deploy on the owner's word, using the same steps as 1d5e957 (git archive build, dump, env backup, migrate = no-op, switch-version). Rollback: `switch-version.sh 1d5e957`. Screenshots are in docs/design-references/2026-11-26-traffic-v2/.

## Deploy (2026-11-26, owner "deploy")
Live is grmn:97e0d4e / grmn-ops:97e0d4e (built from a clean git archive; `next build` passed). Migrate was a no-op (35). Dump: predeploy-traffic-v2-1d5e957.dump. Env backup: production.env.bak-1d5e957-pre-traffic-v2. Live checks:
- the new reports run on prod data (3 visits, previous null, trackingSince 2026-11-26, landing 2, pages 6, languages en/ru);
- /api/admin/traffic without a cookie → 401;
- a beacon from an anonymous product view → 204 (the test row was deleted);
- the 1234 mode is still on.

The admin UI was not opened live (no staff session). Rollback: `switch-version.sh 1d5e957`.

## Rollback (2026-11-26, owner: "just back to previous version")
Live is back on grmn:1d5e957 (the compact Traffic page from round 1, plus signup and code 1234). Site 200, mode endpoint OK. v2 stays on branch `traffic-dashboard-v2` and as image grmn:97e0d4e; no DB change to undo.
