# Admin ▸ Traffic v2: design contract

Inputs: plan `docs/plans/2026-11-26-traffic-dashboard-v2-xl.md` (DTOs, comparison rules), current `_components/*`, screenshots `traffic/final-1440.png`, `traffic/after-390.png`, and the dataviz skill.
The admin is light-only, so there is no dark mode. Colours are listed in §9. No dollar sign anywhere.

## 0. Principles (what fixes "big blocks with less info")
1. **Height follows rows.** No block stretches to match its neighbour. Every grid uses `items-start`, and no panel has a min-height.
2. **No short block beside a tall one.** Pairs are chosen so both sides have similar row counts. When one side is missing, the other takes the full width.
3. **Say "no earlier data" once.** The context line under the title says it. Tiles and Change columns then stay quiet (see §2.3).
4. **Clip to tracking.** Charts and sparklines start at `max(from, trackingSince)`. The 29 pre-tracking days of the default 30-day range are never drawn.
5. **Graceful steps.** Every block has three forms: full, compact (0–1 row or too little data) and hidden. Rules are in §3.
6. **Numbers carry context.** Each headline number has a delta, a trend line, or a plain "based on 3 visits" note.

## 1. Information architecture (top to bottom)
| # | Block | Group label | Decision it supports | Data |
|---|---|---|---|---|
| H | Header: title, range, Campaign links, context line | — | Which period am I looking at, and against what? | summary.previousRange, trackingSince |
| K1 | 3 KPI tiles: Clicks, Visitors, Page views | — | Is traffic growing or shrinking? | summary, summary.previous, timeline |
| K2 | Visit quality panel (4 rows) | — | Do visitors look around or leave at once? | summary.* quality fields |
| T | Traffic by day (+ previous period) | When they visit | Did a post or ad on a given day work? | timeline |
| B | Busiest hours | When they visit | When should I post or answer messages? | heatmap |
| S | Sources (with Change) | Where they come from | Which channel deserves more effort? | sources |
| R | Referring websites | Where they come from | Which outside sites send people? | audience.referrers |
| A | Audience strip: Device · System · Language · Browser | Who visits | Which language and device should come first? | devices, audience |
| P | Top products (with Change) | What they look at | Which products to stock and promote | products |
| L | Landing pages | What they look at | Which pages people arrive on, and whether they leave at once | pages.landing |
| V | Most viewed pages | What they look at | What people actually read | pages.pages |

Cut: the "Pages / visitor" tile, which moves into K2 as "Pages per visit". The group headings stay as small uppercase labels with a hairline, as today. In the sparse state the groups merge (§3.3).

## 2. KPI row
### 2.1 Primary tile (`[data-tile="Clicks" | "Visitors" | "Page views"]`, the same keys as today)
```
┌──────────────────────────────────────┐  border garmin-control, px-3 py-2.5, no shadow
│ Clicks ⓘ                    ╱╲_╱‾    │  label xs/500 neutral-600; sparkline 96×28, top-right
│ 160                                  │  value text-[28px]/8 bold black, proportional figures, [data-tile-value]
│ ▲ 12%  vs previous 30 days           │  delta xs: arrow+number bold in delta colour; period text muted #666
└──────────────────────────────────────┘
```
- **Value:** `count()`. While loading, a 24px-tall grey bar skeleton (`bg-[#f0f0f0]`) of the same height, so there is no layout jump.
- **Info ⓘ:** the label has a `title` and an `aria-describedby` hint (texts in §8). No icon on phone: the hint is the `title` only.
- **Sparkline:** a 96×28 SVG with no axes, grid or labels. 2px line in de-emphasis grey `#8f8f8f`, and the last point is a 3px-radius dot in blue `#2a78d6`. Series: timeline `clicks` / `visitors` / `pageViews` per day, clipped to `trackingSince`. Y runs from 0 to the max. Shown only when there are **≥3 clipped days**; otherwise the space is empty and the value takes the full width. `role="img"` with `aria-label="Daily clicks, 28 Oct – 26 Nov: lowest 2, highest 17"`. A sparkline has no tooltip: the day chart (T) is the hover surface.
- **Delta** (plan comparison rules):
  - `previous === null`: render **nothing** on the delta line. In its place, the muted text "Tracking began 26 Nov" appears only if the tile would otherwise be shorter than its siblings (keep the 3-line height). The reason is stated once in the context line.
  - `prev < 20`: absolute, "▲ +3" / "▼ −2" (a true minus sign U+2212).
  - `prev ≥ 20`: percent, rounded to an integer, "▲ 12%" / "▼ 8%". Show "<1%" for anything below 1.
  - Equal: "= same" in muted `#666`, no arrow.
  - Up for counts is good: `#006c10` (6.7:1 on white). Down is `#920000` (`garmin-error`, 9.5:1). The arrow and the sign are always present, so colour is never the only cue.
  - Period text: "vs previous 30 days" (7, 30 and 90 days alike), "vs yesterday, same time" for Today, and "vs 14–20 Nov" for a custom range (from `previousRange`).
  - `title` on the delta: "Previous 30 days (27 Sep – 27 Oct): 143 clicks".

### 2.2 Visit quality panel (K2, `section[aria-label="Visit quality"]`)
The same border as a tile. Title "Visit quality" (xs/500 neutral-600). It has 4 rows; each row is `label | value | delta` on one baseline, text-sm, value bold and right-aligned with `tabular-nums`.
| Row label | Value | Delta (my proposal, lead to confirm) | Good direction |
|---|---|---|---|
| Time on site | `avgVisitSeconds` as "1m 42s" / "48s"; null → "—" plus a muted "no 2-page visits yet" | seconds, "▲ 12s" | up |
| Pages per visit | `pagesPerVisit.toFixed(1)` | "▲ 0.3" | up |
| Left after one page | `singlePageRate` as "%" | percentage points, "▼ 4 pts" | **down** (colours inverted) |
| New / returning | "2 new · 1 returning" plus a thin segmented bar under it (4px, full row width, new = `#2a78d6`, returning = `#0f4a96`, 2px white gap, rounded ends) | none (neutral) | — |
- Quality deltas show only when **both** periods have ≥20 clicks; otherwise they are omitted without comment. Rates from tiny samples are noise.
- Footer line (muted xs), only when `clicks < 20`: "Based on 3 visits. These settle after about 20."
- Height matches the tiles' row (4 rows × 20px + title, which is about the tile height + 8px). At 1440 it is the 4th column of the row.

### 2.3 Context line (under the title, xs muted, one line, wraps on phone)
- previous present: "Times in Asia/Almaty · Staff browsing is not counted · Compared with 27 Sep – 27 Oct"
- previous null, trackingSince set: "Times in Asia/Almaty · Staff browsing is not counted · Tracking began 26 Nov 2026, so there is no earlier period to compare yet"
- trackingSince null: "… · Nothing tracked yet"

## 3. Size and collapse rules
### 3.1 Per block
| Block | Full when | Compact form | Hidden when |
|---|---|---|---|
| T Traffic by day | ≥3 clipped days | **Day summary** (§4.3) | clicks = 0 (handled by the page empty state) |
| B Busiest hours | `sum(pageViews) ≥ 30` **and** ≥2 distinct weekdays | **Hour strip**: 1 row × 24 cells (weekdays summed), the same ramp, cell height 16px, with the label "All days" | no cells |
| S Sources | ≥2 platforms | **Source line**: one row, no header or total or bar: "**Direct** 3 clicks · 3 visitors", plus a muted hint (§8) | never while there are clicks |
| R Referrers | ≥1 host | — | 0 hosts → S shows the line "No other websites have sent visitors yet." |
| A Audience | any dimension has rows | each column shows its rows (1 row = one line) | all 4 are empty |
| P Top products | ≥1 | 1–5 rows: single table; 6–10: two halves at xl (today's behaviour) | 0 → one muted line inside group "What they look at" |
| L / V | ≥1 row | each shows ≤5 rows, plus "Show all 10" when there are more | 0 rows → hidden; if both are 0 and P is 0 → the whole group is one line |
- **Selector survival:** the compact Hour strip still renders inside `section[aria-label="Busiest hours and weekdays"]`. The Source line keeps `data-platform="Direct"` on its row element (no button, because it is not expandable, the same as today). OS rows keep `data-device={os}` in every form. Rows folded into "Other" are only ever ranks 5+ (see A), so Windows survives in the busy seed (rank 3).

### 3.2 Pairs (side by side from `xl` = 1280px viewport; stacked below)
- T + B: `grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]`. If B is compact (hour strip), B moves **under** T inside the same panel (see 3.3) instead of sitting beside it.
- S + R: `grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]`. If R is hidden, S is full width.
- L + V: `grid-cols-2` at xl. If either is hidden, the other is full width, capped at `max-w-3xl`.

### 3.3 Sparse merge (the prod state today)
When `summary.clicks < 20` **or** the clipped days are < 3, blocks T, B, S, R and A render as **one panel**, "Overview of 3 visits", with hairline-separated rows (`divide-y divide-garmin-rule`, row padding `py-2`). Each row is `row-label (w-32, xs/500 neutral-600) | content`:
1. "When" → Day summary + Hour strip (the section aria-label is kept on the hour strip wrapper)
2. "Source" → Source line + hint
3. "Device · System" → inline facts "Computer 3 · Windows 3" (each fact is a `span[data-device]`; language/browser facts carry `data-locale` / `data-browser`)
4. "Language · Browser" → "Russian 2 · English 1 · Chrome 3"
5. "Referring sites" → "None yet"
The group labels are dropped in this mode, because one panel needs no section headings. P, L and V keep their own block under the label "What they look at" (they hold the product names the owner cares about). The result is one ~250px panel instead of six empty cards.

### 3.4 Page empty state (`clicks === 0 && pageViews === 0`)
The tiles render 0 (with a delta if `previous` exists, e.g. "▼ −3 vs previous 7 days") and no sparkline. Below them is **one** panel (`[data-empty]`) and no other blocks:
- trackingSince set and > `to`: "No visits in this range. Tracking began on 26 Nov 2026." + button `g-btn g-btn--sm g-btn--secondary` "Show since 26 Nov" (sets `from = trackingSince`, `to = today`).
- trackingSince set, in range: "No visits between 1 and 7 Nov."
- null: "Nothing tracked yet. Visits show up here a few seconds after someone opens the store. Your own browsing as staff is not counted."

## 4. Traffic by day (T)
### 4.1 Full chart
- Header row: series toggle (`role="group" aria-label="Chart series"`, `g-btn g-btn--sm`, black = selected): **Clicks · Visitors · Page views**. Then a toggle button "Previous period" (`aria-pressed`, on by default when `timeline.previous` is non-null; when null it is rendered `disabled` with title "No earlier data to compare"). Then "Table".
- Height 180px (desktop) / 150px (<640). Margins as today, x from `max(from, trackingSince)`.
- Current period: columns `#2a78d6` (hover `#1c5cab`), ≤24px wide, 4px rounded top, 2px gap.
- Previous period: a **2px dashed line** (`stroke-dasharray 4 3`) in `#8f8f8f` through the slot centres, no markers. It is aligned by index and clipped the same way. Mark *and* hue differ (columns vs dashed line). This is the emphasis form (blue + grey), not a categorical pair: the validator's chroma check fails on grey by design, CVD ΔE is 15.5 and contrast is 3.2:1, both passing. One y-scale covering both series; never a second axis.
- Legend (shown only when the overlay is on), right of the toggles, xs: `▮ This period   ┄ Previous 30 days`, swatches 10×10 and 12×2 dashed.
- Readout (aria-live, xs), replacing the tooltip as today: idle "Total **160** · ▲ 12% vs previous 30 days"; hover/focus "**Thu 20 Nov**: 14 clicks · previous (23 Oct): 9". Hit target = the full slot column.
- Axis: 3 ticks max (integer rule as today), x labels first / middle / last.
- Table view columns: Day | Clicks | Visitors | Page views | Previous clicks (only when the overlay is on; the header follows the selected series).

### 4.2 Long ranges
For more than 45 days (the 90-day range), columns become 1px-gap bars (width = slot − 1). The dashed previous line stays.

### 4.3 Day summary (fewer than 3 clipped days, or the Today range)
Show no bar chart. Instead, one line per day with data (max 2), text-sm tabular:
`Thu 26 Nov   3 clicks · 3 visitors · 5 page views` followed by the muted text "A daily chart appears after 3 days of visits." For Today with previous: `Today so far   3 clicks ▲ +2 vs yesterday, same time`.

## 5. Tables (shared rules)
- `text-sm tabular-nums`. The header row is `text-xs font-medium text-neutral-600` with a `border-b garmin-rule`, and rows have `py-1.5` and `border-b garmin-rule` (last row none).
- Numbers are right-aligned with headers to match. The primary metric is bold, the rest regular, and shares muted `#666`.
- Names truncate to one line (`truncate`, `title` = full text). Paths use `title` for the full path.
- The bar column (`Bar`, `w-[30%]`) shows only from `sm`; it is hidden on phone.
- **Change cell (`w-16`, right):** formatted as in §2.1. `previous == null` at summary level → the **whole column is not rendered**. Row value null (not in the previous window) or 0 with current > 0 → "New" in `#006c10` xs/600. Current = previous → "=" muted.
- Row limits: Sources = all platforms (it is a tree); Products 10; Landing / Most viewed: show 5, then the text button "Show all 10" / "Show fewer" (`text-xs underline`); Referrers: show 5 + "Show all".

| Table | Columns (left → right) | Selectors |
|---|---|---|
| Sources | Source (tree, as today) · bar · Clicks (bold) · Change · Share · Visitors | `tr[data-platform]` + `button`, `tr[data-medium]` + `button`, `tr[data-campaign]` (unchanged). Medium and campaign rows leave Change empty. |
| Referring websites | Website (host, no `www.`) · bar · Clicks · Share | `li/tr[data-referrer]` |
| Top products | # · Product · bar · Views (bold) · Change · Visitors | `tr[data-product]` (unchanged) |
| Landing pages | Page · Visits (bold) · Left at once (%) | `tr[data-landing]` |
| Most viewed pages | Page · Views (bold) · Visitors | `tr[data-page]` |
- **Page label rule (L and V):** `"/"` or `"/en"`, `"/ru"`, `"/kz"` → "Home page". If `productName` is set → the product name. Otherwise the path minus its locale prefix, e.g. "/c/wearables-smartwatches". Landing pages borrow `productName` from `pages[]` when the same path is present; otherwise they show the path.
- "Left at once" is the cell `singlePageRate` as "67%". When visits < 5, show it muted with the title "Too few visits to judge".

## 6. Audience strip (A)
One panel, title "Who visits", hint "Share of clicks". It has 4 small multiples in a grid: `grid-cols-4` at xl, `grid-cols-2` at sm, `grid-cols-2` on phone (Device | System, then Language | Browser).
- Each column has a sub-label (xs neutral-600) and then rows `label | bar | count | %` (`grid-cols-[5rem_minmax(0,1fr)_2rem_2.75rem]`, row height 22px, bar 8px).
- At most 4 rows; the 5th and later fold into "Other" (summed). The Device column never exceeds 3 rows (Phone / Computer / Tablet).
- Labels: deviceType → Phone / Tablet / Computer; locale `en`→English, `ru`→Russian, `kk`/`kz`→Kazakh, null→"Unknown"; browser null→"Other".
- Column height = its rows. The panel is as tall as the tallest column (max 4 × 22 + label = 110px).
- `data-device` on Device **and** System rows (as today); `data-locale`, `data-browser` on the others.

## 7. Responsive
| Width | Content width | Layout |
|---|---|---|
| 1440 | ~1120px | K1 3 tiles + K2 in one 4-column row `grid-cols-[1fr_1fr_1fr_1.25fr]`. T+B pair, S+R pair, A 4 columns, P halves, L+V pair. |
| 1024 | ~720px (sidebar 256) | K1 `grid-cols-3`; K2 full width below as a **4-column strip** (each metric label above value + delta). T, B, S, R, L and V each stack full width. A `grid-cols-2`. P a single 10-row table. |
| 390 | 358px (16px gutters) | Header: title row, presets row, dates row, Campaign links. K1 `grid-cols-2` (Page views wraps to a full-width row with the sparkline right-aligned); K2 full width as 4 rows. All blocks stack; no bar columns; Sources keeps Visitors and drops Share (`hidden sm:table-cell`). Day chart 150px, x labels first / last only. Heatmap as today (fluid cells). A 2×2. |
- Tap targets ≥ 40px for toggles (`g-btn--sm` is 32px, so add `min-h-10` on <640).

## 8. Copy
| Where | Text |
|---|---|
| Tile labels / hints | Clicks: "Arrivals on the store. One click is one visit landing on any page." · Visitors: "Different people (browsers) who visited." · Page views: "Every page opened, including product pages." |
| K2 | "Visit quality" · "Time on site" (hint "Average length of visits that opened 2 or more pages") · "Pages per visit" · "Left after one page" (hint "Visits that opened one page and left") · "New / returning" (hint "Returning = first visited before this range") |
| T | "Traffic by day" · hint "Columns are this period; the dashed line is the period before" · toggles "Clicks", "Visitors", "Page views", "Previous period", "Table" |
| B | "Busiest hours" · hint "Page views by weekday and hour; darker is busier" · compact "All days" · readout "Busiest: Thu 13:00 (23 page views)" |
| S | "Sources" · hint "Open a source for its formats and campaigns. Tag links in Campaign links." · single-source hint "Only one source so far. Tag your Instagram, Telegram and ad links in Campaign links to see which one brings people." |
| R | "Referring websites" · hint "Other sites whose links people followed" · none "No other websites have sent visitors yet." |
| A | "Who visits" · "Device", "System", "Language", "Browser" · "Other", "Unknown" |
| P | "Top products" · hint "Most viewed product pages" · none "No product pages viewed in this range." |
| L | "Landing pages" · hint "The first page of each visit" · "Left at once" |
| V | "Most viewed pages" · hint "All pages, including the home page and categories" |
| Sparse panel | "Overview of {n} visits" · row labels "When", "Source", "Device · System", "Language · Browser", "Referring sites" · "None yet" |
| Change column header | "Change" · title "Compared with {previousRange}" |
| Errors | as today (`Failure`), per block, never page-wide |

## 9. Colour (all existing values; no new hues)
`#2a78d6` data blue · `#1c5cab` hover · `#0f4a96` second shade (returning) · heatmap ramp unchanged · `#8f8f8f` previous / sparkline line · `#006c10` good · `#920000` bad · `#666` secondary text · `#d8d8d8` rules · grid `#e1e0d9`, baseline `#c3c2b7` (as today). Delta text contrast was checked with the skill's `contrast()`: green 6.7:1, red 9.5:1, grey `#666` 5.7:1, `#8f8f8f` 3.2:1 (marks only, never text).

## 10. shared.tsx: add, don't break
Unchanged exports and signatures: `ZONE, Loadable, LOADING, localDate, count, getJSON, Card, Muted, Failure, Loading, Section, useRange, RangePicker, Bar`.
New exports (Traffic only; Campaign links ignores them):
- `Delta({ current, previous, invert?, unit?: "count" | "seconds" | "points" | "decimal", period })`, which returns null when `previous == null`
- `Sparkline({ values, label })`
- `SegmentBar({ parts: { value, label }[] })` (thin 4px)
- `formatDuration(seconds)`, `pageLabel(path, productName)`
- `ShowMore` (5 → all toggle).
New views follow the existing `useLoad` pattern: `view=pages`, `view=audience`.

## 11. Wireframes
### 11.1 Sparse, 1440 (prod: 3 clicks, Direct, 1 day, en/ru, Chrome, no referrers, previous null)
```
Traffic                          [Today][7 days][30 DAYS][90 days] [10/28/2026]–[11/26/2026]  [CAMPAIGN LINKS]
Times in Asia/Almaty · Staff browsing is not counted · Tracking began 26 Nov 2026, so there is no earlier period to compare yet
┌ Clicks ────────┐┌ Visitors ──────┐┌ Page views ────┐┌ Visit quality ──────────────────────┐
│ 3              ││ 3              ││ 5              ││ Time on site            1m 12s      │
│                ││                ││                ││ Pages per visit            1.7      │
│                ││                ││                ││ Left after one page        67%      │
└────────────────┘└────────────────┘└────────────────┘│ New / returning   3 new · 0 ret.    │
                                                      │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ │
                                                      │ Based on 3 visits. These settle…    │
                                                      └─────────────────────────────────────┘
┌ Overview of 3 visits ───────────────────────────────────────────────────────────────────────┐
│ When              Thu 26 Nov   3 clicks · 3 visitors · 5 page views                          │
│                   A daily chart appears after 3 days of visits.                              │
│                   All days ░░░░░░░░░░░░░░▒█▒░░░░░░░   0      6      12     18              │
│ Source            Direct 3 clicks · 3 visitors                                               │
│                   Only one source so far. Tag your Instagram, Telegram and ad links in …     │
│ Device · System   Computer 3 · Windows 3                                                     │
│ Language · Browser Russian 2 · English 1 · Chrome 3                                          │
│ Referring sites   None yet                                                                   │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
WHAT THEY LOOK AT ─────────────────────────────────────────────────────────────────────────────
┌ Top products ───────────────────────────────┐ ┌ Landing pages ─────────┐ ┌ Most viewed pages ──┐
│ 1 fēnix 8 AMOLED 47mm  ███████   2      2  │ │ Home page   2   50%    │ │ Home page    3   3  │
└─────────────────────────────────────────────┘ │ fēnix 8 …   1  100%    │ │ fēnix 8 …    2   2  │
                                                └────────────────────────┘ └─────────────────────┘
```
(In sparse mode P, L and V share one row: `grid-cols-[1.4fr_1fr_1fr]` at xl when each has ≤3 rows.)

### 11.2 Busy, 1440 (160 clicks / 30 days, previous present)
```
Traffic  [presets][dates][CAMPAIGN LINKS]
Times in Asia/Almaty · Staff browsing is not counted · Compared with 28 Sep – 27 Oct
┌ Clicks ⓘ   ╱╲_╱‾●┐┌ Visitors   _╱╲╱‾●┐┌ Page views ╱‾╲_╱●┐┌ Visit quality ─────────────────────┐
│ 160               ││ 110               ││ 409               ││ Time on site      1m 42s  ▲ 12s  │
│ ▲ 12% vs prev 30d ││ ▲ 8% vs prev 30d  ││ ▼ 3% vs prev 30d  ││ Pages per visit     2.6   ▲ 0.3  │
└───────────────────┘└───────────────────┘└───────────────────┘│ Left after one page 41%   ▼ 4 pts│
                                                               │ New / returning 82 new · 28 ret. │
                                                               │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ │
                                                               └──────────────────────────────────┘
WHEN THEY VISIT ───────────────────────────────────────────────────────────────────────────────
┌ Traffic by day ─────────────────────────────────────────┐ ┌ Busiest hours ─────────────────────┐
│ [CLICKS][Visitors][Page views] [PREVIOUS PERIOD][Table] │ │     0     6     12    18           │
│ ▮ This period ┄ Previous 30 days   Total 160 ▲ 12%      │ │ Mon ░░░░░░░▒▒█▒▒░░▒▒▓▒░            │
│ 20┤                                         ▮           │ │ …   (7 rows)                       │
│ 10┤- - -▮- - - - - ▮- - - ▮ ▮ - - ▮ ▮ ▮▮ ▮▮ ▮▮          │ │ Busiest: Thu 13:00 (23)  Fewer▢▢▢More│
│  0┼▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮                      │ └────────────────────────────────────┘
│   28 Oct            11 Nov            26 Nov            │
└─────────────────────────────────────────────────────────┘
WHERE THEY COME FROM ──────────────────────────────────────────────────────────────────────────
┌ Sources ───────────────────────────────────────────────┐ ┌ Referring websites ───────────────┐
│ Source        ████bar████  Clicks Change Share Visitors│ │ Website        bar    Clicks Share│
│ › Instagram   ██████████       93  ▲ 21%   58%     78  │ │ t.me           ████       12  40% │
│ › Google      ████             31  ▼ 4     19%     30  │ │ yandex.kz      ██          6  20% │
│   Direct      ███              18  ▲ 6     11%     18  │ │ … (5) Show all                    │
│ › Telegram    █                 8  New      5%      7  │ └───────────────────────────────────┘
│   Total                       160  ▲ 12%  100%         │
└────────────────────────────────────────────────────────┘
WHO VISITS ────────────────────────────────────────────────────────────────────────────────────
┌ Who visits · Share of clicks ──────────────────────────────────────────────────────────────┐
│ Device               System               Language             Browser                    │
│ Phone ████ 119 74%   iOS    ███ 68 43%    Russian ███ 101 63%  Chrome ███  88 55%         │
│ Computer █  41 26%   Android ██ 51 32%    English ██   49 31%  Safari ██   52 33%         │
│                      Windows █  29 18%    Kazakh  ▌    10  6%  Yandex ▌    20 12%         │
│                      macOS  ▌   12  7%                                                    │
└────────────────────────────────────────────────────────────────────────────────────────────┘
WHAT THEY LOOK AT ─────────────────────────────────────────────────────────────────────────────
┌ Top products ── # Product  bar  Views Change Visitors │ 6–10 half ─────────────────────────┐
│ 1 fēnix 8 AMOLED 47mm ████  89  ▲ 14%   64          │ 6 HRM 600   ▌ 17  ▼ 2   17          │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Landing pages ─────────────────────────────┐ ┌ Most viewed pages ─────────────────────────────┐
│ Page                   Visits  Left at once │ │ Page                       Views   Visitors   │
│ Home page                  64      38%      │ │ Home page                    120        92    │
│ fēnix 8 AMOLED 47mm        41      29%      │ │ fēnix 8 AMOLED 47mm           89        64    │
│ … 5 rows · Show all 10                      │ │ … 5 rows · Show all 10                        │
└─────────────────────────────────────────────┘ └───────────────────────────────────────────────┘
```

### 11.3 Busy, 390
```
Traffic
[TODAY][7 DAYS][30 DAYS][90 DAYS]
[10/28/2026]–[11/26/2026]
[CAMPAIGN LINKS]
Times in Asia/Almaty · Staff … · Compared with 28 Sep – 27 Oct
┌ Clicks   ╱╲╱●┐┌ Visitors ╱╲●┐
│ 160          ││ 110         │
│ ▲ 12% vs prev││ ▲ 8% vs prev│
└──────────────┘└─────────────┘
┌ Page views                 ╱‾╲_╱● ┐
│ 409   ▼ 3% vs previous 30 days    │
└───────────────────────────────────┘
┌ Visit quality ────────────────────┐
│ Time on site       1m 42s  ▲ 12s  │
│ Pages per visit      2.6   ▲ 0.3  │
│ Left after one page  41%   ▼ 4 pts│
│ New / returning 82 · 28  ▬▬▬▬▬▬▬  │
└───────────────────────────────────┘
WHEN THEY VISIT ─────────────
┌ Traffic by day ───────────────────┐
│ [CLICKS][Visitors][Page views]    │
│ [PREVIOUS PERIOD][Table]          │
│ ▮ This ┄ Previous   Total 160 ▲12%│
│ (150px chart, dashed previous)    │
│ 28 Oct                     26 Nov │
└───────────────────────────────────┘
┌ Busiest hours (as today) ─────────┐
WHERE THEY COME FROM ────────
┌ Sources ──────────────────────────┐
│ Source        Clicks Change Visit.│
│ › Instagram       93  ▲ 21%    78 │
│ › Google          31  ▼ 4      30 │
│ … Total          160  ▲ 12%       │
└───────────────────────────────────┘
┌ Referring websites (5 + Show all) ┐
WHO VISITS ──────────────────
┌ Device        │ System            ┐
│ Phone  ██ 74% │ iOS     ██ 43%    │
│ Computer █26% │ Android █ 32%     │
│ Language      │ Browser           │
│ Russian ██63% │ Chrome  ██ 55%    │
└───────────────────────────────────┘
WHAT THEY LOOK AT ───────────
┌ Top products (10 rows, no bar) ───┐
┌ Landing pages (5 + Show all) ─────┐
┌ Most viewed pages (5 + Show all) ─┐
```
On phone the audience rows drop the count and keep the %, so a row is label | bar | %.

## 12. DTO gaps (need the lead's call; not invented in the UI)
1. **timeline before tracking:** does `days` include zero rows before `trackingSince`? The UI clips client-side either way, but it needs `trackingSince` from summary, so T must wait for summary.
2. **`previousClicks` / `previousViews` null:** I assume null = no previous window (page-wide), and 0 = absent last period. If null can also mean "row absent", the "New" label (§5) needs `previous !== null && row.previous == null`. Please confirm.
3. **Landing pages have no `productName`.** The join with `pages[]` fails when the path is outside the top 10. Suggest adding `productName` to `landing[]`.
4. **No previous values** for mediums, campaigns, devices, languages, browsers, referrers, heatmap, landing or pages. The contract shows no Change there; this is deliberate, not an omission.
5. **Rate and duration deltas** (seconds, pages per visit, percentage points, minimum 20 clicks both sides) are my proposal; the plan's comparison rules cover counts only.
6. **Hour strip** sums weekdays client-side from `heatmap.cells`; no API change is needed.
7. **New/returning** definition ("returning = seen before this range"?) is not stated in the plan; the hint copy depends on it.

### 12a. Resolved by the lead (2026-11-26)
1. `timeline.days` includes zero rows before tracking began, so the client clips to `trackingSince`.
2. `previous*` null means there is no comparison on the page (hide Change). A value of 0 means the row shows "New".
3. `landing[].productName` now exists; use it directly, with no join against `pages[]`.
5. The rate and duration delta rules in §2.2 are accepted.
7. A returning visitor is one whose first visit was before the range start. Hint: "Returning = first visited before this range".
