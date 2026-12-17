"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { AudienceDTO, DevicesDTO, HeatmapDTO, PagesDTO, ProductViewsDTO, Range, SourcesDTO, SummaryDTO, TimelineDTO } from "@/server/traffic/reports";
import { HourStrip, HourWeekdayGrid, VisitsChart, shortDate, weekdayDate, type Day } from "./charts";
import { AudienceStrip, Group, LandingPages, Panel, Referrers, SourcesTable, TopProducts, ViewedPages, audienceColumns, hostLabel } from "./blocks";
import { Delta, Failure, LOADING, RangePicker, SegmentBar, Sparkline, count, formatDuration, getJSON, localDate, useRange, ZONE, type Loadable } from "./shared";

// Owner 2026-11-25: Admin ▸ Traffic. Which source brings the most clicks (a click = a visit's landing),
// opened up by format (post, story, ad…) and campaign; campaigns add up to their platform. Then visits per
// day, the busiest hours and weekdays, the most viewed products and the devices visitors use.
// Owner 2026-11-26 v2 ("big blocks with less info… add trends and comparison… make it much better"), design
// contract docs/design-references (traffic v2): every headline number carries a change against the previous period
// or a trend line; visit quality (time on site, pages per visit, one-page visits, new vs returning); charts start
// when tracking began; blocks are as tall as their rows. Under 20 clicks the "when / where from / who" blocks
// merge into one overview panel (one line per fact) instead of half-empty cards.

const SPARSE_CLICKS = 20;
const TOP_PRODUCTS = 10;
const HINT = {
  Clicks: "Arrivals on the store. One click is one visit landing on any page.",
  Visitors: "Different people (browsers) who visited.",
  "Page views": "Every page opened, including product pages.",
} as const;

function useLoad<T>(query: string | null): Loadable<T> {
  const [value, setValue] = useState<{ query: string; result: Loadable<T> }>({ query: "", result: LOADING });
  const latest = useRef(query);
  useEffect(() => {
    latest.current = query;
    if (query === null) return;
    getJSON<T>(query).then(
      data => { if (latest.current === query) setValue({ query, result: { state: "ready", data } }); },
      (error: Error) => { if (latest.current === query) setValue({ query, result: { state: "error", message: error.message } }); });
  }, [query]);
  return value.query === query ? value.result : LOADING;
}
const ready = <T,>(value: Loadable<T>): T | null => value.state === "ready" ? value.data : null;

// ── Dates and periods
const dayMs = (date: string) => Date.parse(date + "T00:00:00Z");
const daysIn = (from: string, to: string) => Math.round((dayMs(to) - dayMs(from)) / 86_400_000) + 1;
const dayMonthYear = (date: string) => `${shortDate(date)} ${date.slice(0, 4)}`;
const dayMonth = shortDate;
function rangeText({ from, to }: Range) {
  if (from === to) return dayMonth(from);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${dayMonth(to)}`;
  return `${dayMonth(from)} – ${dayMonth(to)}`;
}
function periods(from: string, to: string, previousRange: Range) {
  const today = localDate(), n = daysIn(from, to);
  if (from === today && to === today) return { vs: "vs yesterday, same time", name: "Yesterday", short: "yesterday" };
  if (to === today && [7, 30, 90].includes(n)) return { vs: `vs previous ${n} days`, name: `Previous ${n} days`, short: `previous ${n} days` };
  const text = rangeText(previousRange);
  return { vs: `vs ${text}`, name: text, short: text };
}
/** Days from max(from, trackingSince); the previous period cut at the same index. */
function clip(timeline: TimelineDTO, trackingSince: string | null) {
  const start = trackingSince ? Math.max(0, timeline.days.findIndex(day => day.date >= trackingSince)) : 0;
  const offset = trackingSince && timeline.days.every(day => day.date < trackingSince) ? timeline.days.length : start;
  return { days: timeline.days.slice(offset) as Day[], previous: timeline.previous ? timeline.previous.slice(offset) as Day[] : null };
}

// ── KPI row
function Tile({ title, value, previous, trend, period, previousTitle, note }: { title: keyof typeof HINT; value: number | null; previous: number | null; trend: number[]; period: string; previousTitle: string; note: ReactNode }) {
  const hint = useId();
  return (
    <div data-tile={title} className={cn("flex min-w-0 flex-col border border-garmin-control px-3 py-2.5", title === "Page views" && "max-sm:col-span-2")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium tracking-[0.4px] text-neutral-600" title={HINT[title]} aria-describedby={hint}>{title}</p>
          <span id={hint} className="sr-only">{HINT[title]}</span>
          <div data-tile-value className="mt-0.5 text-[28px] font-bold leading-8 text-black">
            {value === null ? <span className="block h-6 w-16 bg-[#f0f0f0]"><span className="sr-only">Loading…</span></span> : count(value)}
          </div>
        </div>
        <Sparkline values={trend} label={`Daily ${title.toLowerCase()}: lowest ${count(Math.min(...trend))}, highest ${count(Math.max(0, ...trend))}`} className={cn("mt-1", title !== "Page views" && "max-sm:hidden")} />
      </div>
      <div className="pt-1 leading-4">
        {value !== null && previous !== null ? <Delta current={value} previous={previous} period={period} title={`${previousTitle}: ${count(previous)} ${title.toLowerCase()}`} /> : null}
        <p className="text-xs text-[#666]">{note}</p>
      </div>
    </div>
  );
}

function QualityRow({ label, hint, value, delta, children }: { label: string; hint?: string; value: ReactNode; delta?: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-xs text-neutral-600" title={hint}>{label}</dt>
      <dd className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
        <span className="text-lg font-bold leading-6 text-black">{value}</span>
        {delta}
      </dd>
      {children}
    </div>
  );
}

function VisitQuality({ summary, period }: { summary: SummaryDTO | null; period?: string }) {
  const previous = summary?.previous ?? null;
  const compare = summary !== null && previous !== null && summary.clicks >= SPARSE_CLICKS && previous.clicks >= SPARSE_CLICKS;
  const s = summary;
  const dash = <span className="text-[#666]">—</span>;
  return (
    <section aria-label="Visit quality" className="col-span-2 min-w-0 border border-garmin-control px-3 py-2.5 sm:col-span-3">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <h2 className="text-xs font-medium tracking-[0.4px] text-neutral-600">Visit quality</h2>
        {s && s.clicks > 0 && s.clicks < SPARSE_CLICKS && <p className="truncate text-xs text-[#666]" title="Rates settle after about 20 visits">Based on {count(s.clicks)} {s.clicks === 1 ? "visit" : "visits"}</p>}
        {compare && period && <p className="truncate text-xs text-[#666]">{period}</p>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 sm:gap-x-6">
        <QualityRow label="Time on site" hint="Average length of visits that opened 2 or more pages"
          value={s ? (s.avgVisitSeconds === null ? dash : formatDuration(s.avgVisitSeconds)) : dash}
          delta={compare && s && previous && s.avgVisitSeconds !== null && previous.avgVisitSeconds !== null ? <Delta current={s.avgVisitSeconds} previous={previous.avgVisitSeconds} unit="seconds" /> : null} />
        <QualityRow label="Pages per visit"
          value={s?.pagesPerVisit != null ? s.pagesPerVisit.toFixed(1) : dash}
          delta={compare && s && previous && s.pagesPerVisit !== null && previous.pagesPerVisit !== null ? <Delta current={s.pagesPerVisit} previous={previous.pagesPerVisit} unit="decimal" /> : null} />
        <QualityRow label="Left after one page" hint="Visits that opened one page and left"
          value={s?.singlePageRate != null ? `${Math.round(s.singlePageRate * 100)}%` : dash}
          delta={compare && s && previous && s.singlePageRate !== null && previous.singlePageRate !== null ? <Delta current={s.singlePageRate} previous={previous.singlePageRate} unit="points" invert /> : null} />
        <QualityRow label="New / returning" hint="Returning = came back for another visit; new = first visit so far"
          value={s ? <>{count(s.newVisitors)} <span className="font-normal text-[#666]">/</span> {count(s.returningVisitors)}</> : dash}
          delta={s && s.visitors > 0 ? <span className="text-xs text-[#666]">{Math.round((s.returningVisitors / s.visitors) * 100)}% returning</span> : null}>
          {s && s.visitors > 0 && <SegmentBar className="mt-1 max-w-48" parts={[{ value: s.newVisitors, label: "New" }, { value: s.returningVisitors, label: "Returning" }]} />}
        </QualityRow>
      </dl>
    </section>
  );
}

// ── Pieces
function Block<T>({ value, children }: { value: Loadable<T>; children: (data: T) => ReactNode }) {
  if (value.state === "loading") return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (value.state === "error") return <Failure message={value.message} />;
  return <>{children(value.data)}</>;
}
const busyEnough = (cells: HeatmapDTO["cells"]) => cells.reduce((sum, cell) => sum + cell.pageViews, 0) >= 30 && new Set(cells.map(cell => cell.weekday)).size >= 2;

/** Fewer than 3 days: one line per day with data, instead of a chart of one or two columns. */
function DaySummary({ days, isToday, previousDays, period, clipped }: { days: Day[]; isToday: boolean; previousDays: Day[] | null; period: string; clipped: boolean }) {
  const withData = days.filter(day => day.clicks > 0 || day.pageViews > 0).slice(-3).reverse();
  const prevClicks = previousDays ? previousDays.reduce((sum, day) => sum + day.clicks, 0) : null;
  return (
    <div className="space-y-0.5 text-sm tabular-nums">
      {withData.map(day => (
        <p key={day.date} className="flex flex-wrap items-baseline gap-x-3">
          <span className="w-24 shrink-0 font-bold text-black">{isToday ? "Today so far" : weekdayDate(day.date)}</span>
          <span><b>{count(day.clicks)}</b> {day.clicks === 1 ? "click" : "clicks"} · <b>{count(day.visitors ?? 0)}</b> {day.visitors === 1 ? "visitor" : "visitors"} · <b>{count(day.pageViews)}</b> page {day.pageViews === 1 ? "view" : "views"}</span>
          {isToday && prevClicks !== null && <Delta current={day.clicks} previous={prevClicks} period={period} />}
        </p>
      ))}
      {!isToday && clipped && <p className="text-xs text-[#666]">A daily chart appears after 3 days of visits.</p>}
    </div>
  );
}

function Fact({ label, value, attrs }: { label: string; value: number; attrs: Record<string, string> }) {
  return <span {...attrs} className="whitespace-nowrap">{label} <b className="tabular-nums">{count(value)}</b></span>;
}
const Dot = () => <span aria-hidden className="px-1.5 text-[#999]">·</span>;
const Rule = () => <span aria-hidden className="mx-3 inline-block h-3.5 w-px self-center bg-garmin-rule" />;
function FactList({ items }: { items: { key: string; label: string; value: number; attrs: Record<string, string> }[] }) {
  if (items.length === 0) return <span className="text-[#666]">—</span>;
  return <span className="flex flex-wrap items-baseline gap-y-0.5">{items.map((item, index) => <span key={item.key} className="inline-flex items-baseline">{index > 0 && <Dot />}<Fact label={item.label} value={item.value} attrs={item.attrs} /></span>)}</span>;
}

function OverviewRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[9rem_minmax(0,1fr)]">
      <p className="text-xs font-medium text-neutral-600 sm:pt-0.5">{label}</p>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  );
}

const SINGLE_SOURCE_HINT = <>Only one source so far. Tag your Instagram, Telegram and ad links in <Link href="/admin/traffic/links" className="underline">Campaign links</Link> to see which one brings people.</>;
function SourcesBody({ sources, previousTotal, changeTitle, line }: { sources: SourcesDTO; previousTotal: number | null; changeTitle: string; line: boolean }) {
  const only = sources.platforms[0];
  if (line && sources.platforms.length === 1 && !only.mediums.some(m => m.medium !== null)) {
    return (
      <div>
        <p data-platform={only.platform} className="tabular-nums"><b>{only.platform}</b> <span className="text-[#666]">·</span> {count(only.clicks)} {only.clicks === 1 ? "click" : "clicks"} <span className="text-[#666]">·</span> {count(only.visitors)} {only.visitors === 1 ? "visitor" : "visitors"}</p>
        <p className="text-xs text-[#666]">{SINGLE_SOURCE_HINT}</p>
      </div>
    );
  }
  return <SourcesTable platforms={sources.platforms} previousTotal={previousTotal} changeTitle={changeTitle} />;
}

function WhatTheyLookAt({ products, pages, changeTitle }: { products: Loadable<ProductViewsDTO>; pages: Loadable<PagesDTO>; changeTitle: string }) {
  const p = ready(products), g = ready(pages);
  const rows = p?.products.slice(0, TOP_PRODUCTS) ?? [];
  if (p && g && rows.length === 0 && g.landing.length === 0 && g.pages.length === 0) {
    return <Group title="What they look at"><p className="text-sm text-muted-foreground">No pages viewed in this range.</p></Group>;
  }
  const productPanel = (
    <Panel title="Top products" hint={rows.length ? "Most viewed product pages" : undefined}>
      <Block value={products}>{() => rows.length ? <TopProducts rows={rows} changeTitle={changeTitle} /> : <p className="text-sm text-muted-foreground">No product pages viewed in this range.</p>}</Block>
    </Panel>
  );
  const landing = g === null || g.landing.length > 0 ? <Panel title="Landing pages" hint="The first page of each visit"><Block value={pages}>{data => <LandingPages rows={data.landing} />}</Block></Panel> : null;
  const viewed = g === null || g.pages.length > 0 ? <Panel title="Most viewed pages" hint="All pages, including the home page and categories"><Block value={pages}>{data => <ViewedPages rows={data.pages} />}</Block></Panel> : null;
  const pair = landing && viewed;
  return (
    <Group title="What they look at">
      {rows.length <= 5 ? (
        // Few products: products and landing pages stack beside the (usually longer) most viewed pages.
        <div className="grid items-start gap-3 xl:grid-cols-2">
          <div className="grid min-w-0 gap-3">{productPanel}{landing}</div>
          {viewed}
        </div>
      ) : (
        <>
          {productPanel}
          <div className={cn("grid items-start gap-3", pair ? "lg:grid-cols-2" : "max-w-3xl")}>{landing}{viewed}</div>
        </>
      )}
    </Group>
  );
}

// ── Screen
export function TrafficScreen() {
  const range = useRange();
  const q = `from=${range.from}&to=${range.to}`;
  const summaryLoad = useLoad<SummaryDTO>(`view=summary&${q}`);
  const sourcesLoad = useLoad<SourcesDTO>(`view=sources&${q}`);
  const timelineLoad = useLoad<TimelineDTO>(`view=timeline&${q}`);
  const heatmapLoad = useLoad<HeatmapDTO>(`view=heatmap&${q}`);
  const productsLoad = useLoad<ProductViewsDTO>(`view=products&${q}`);
  const devicesLoad = useLoad<DevicesDTO>(`view=devices&${q}`);
  const pagesLoad = useLoad<PagesDTO>(`view=pages&${q}`);
  const audienceLoad = useLoad<AudienceDTO>(`view=audience&${q}`);
  const summary = ready(summaryLoad), timeline = ready(timelineLoad);

  const today = localDate();
  const isToday = range.from === today && range.to === today;
  const period = summary ? periods(range.from, range.to, summary.previousRange) : null;
  const clipped = summary && timeline ? clip(timeline, summary.trackingSince) : null;
  const trend = (key: "clicks" | "visitors" | "pageViews") => clipped && clipped.days.length >= 3 ? clipped.days.map(day => day[key] ?? 0) : [];
  const previousTitle = summary && period ? `${period.name} (${rangeText(summary.previousRange)})` : "";
  const changeTitle = summary ? `Compared with ${rangeText(summary.previousRange)}` : "";
  const note = (key: "clicks" | "visitors" | "pageViews") => {
    if (!summary || !clipped) return " ";
    const days = clipped.days, values = days.map(day => day[key] ?? 0);
    if (days.length >= 3) {
      const peak = Math.max(...values), at = values.indexOf(peak);
      return peak > 0 ? `${(values.reduce((s, v) => s + v, 0) / days.length).toFixed(1)} a day · peak ${count(peak)} on ${dayMonth(days[at].date)}` : " ";
    }
    // Under 3 days there is no trend to summarise: one fact from the other reports instead (said once, not "no data" ×3).
    const sourceRows = ready(sourcesLoad)?.platforms ?? [], productRows = ready(productsLoad)?.products ?? [];
    if (key === "clicks") {
      const top = sourceRows[0];
      return top ? (sourceRows.length === 1 ? `All from ${top.platform}` : `Most from ${top.platform} (${Math.round((top.clicks / Math.max(1, summary.clicks)) * 100)}%)`) : "\u00a0";
    }
    if (key === "visitors") return summary.visitors > 0 ? (summary.returningVisitors > 0 ? `${count(summary.returningVisitors)} came back` : "All first-time visitors") : "\u00a0";
    const onProducts = productRows.reduce((sum, row) => sum + row.views, 0);
    return summary.pageViews > 0 ? `${count(onProducts)} on product pages` : "\u00a0";
  };

  const nothing = summary !== null && summary.clicks === 0 && summary.pageViews === 0;
  const sparse = summary !== null && summary.clicks < SPARSE_CLICKS;
  const context = !summary ? " "
    : summary.trackingSince === null ? "Nothing tracked yet"
    : summary.trackingSince > range.to ? `Tracking began ${dayMonthYear(summary.trackingSince)}`
    : summary.previous ? `Compared with ${rangeText(summary.previousRange)}`
    : `Tracking began ${dayMonthYear(summary.trackingSince)}, so there is no earlier period to compare yet`;

  // "When" content: a day chart from 3 days, otherwise a per-day summary; the heatmap or its one-row strip.
  const dayView = clipped && period && (clipped.days.length >= 3 && !isToday
    ? <VisitsChart days={clipped.days} previous={clipped.previous} previousName={period.name} period={period.vs} />
    : <DaySummary days={clipped.days} isToday={isToday} previousDays={clipped.previous} period={period.vs} clipped={summary !== null && summary.trackingSince !== null && summary.trackingSince > range.from} />);
  const heat = ready(heatmapLoad);
  const fullHeat = heat !== null && busyEnough(heat.cells);
  const heatState = heatmapLoad.state === "error" ? <div className="mt-3"><Failure message={heatmapLoad.message} /></div>
    : heatmapLoad.state === "loading" ? <p className="mt-3 text-sm text-muted-foreground">Loading…</p> : null;
  const strip = heatState ?? (heat && heat.cells.length > 0 && !fullHeat
    ? <section aria-label="Busiest hours and weekdays" className="mt-3 border-t border-garmin-rule pt-3"><HourStrip cells={heat.cells} label={range.from === range.to ? shortDate(range.from) : "All days"} /></section> : null);

  const audienceData = ready(audienceLoad), devicesData = ready(devicesLoad);
  const referrers = audienceData?.referrers ?? [];

  let body: ReactNode;
  if (summaryLoad.state === "error") body = <Failure message={summaryLoad.message} />;
  else if (!summary) body = <p className="text-sm text-muted-foreground">Loading…</p>;
  else if (nothing) {
    const since = summary.trackingSince;
    body = (
      <div data-empty className="border border-garmin-control p-4 text-sm">
        {since === null ? <p>Nothing tracked yet. Visits show up here a few seconds after someone opens the store. Your own browsing as staff is not counted.</p>
          : since > range.to ? (
            <div className="flex flex-wrap items-center gap-3">
              <p>No visits in this range. Tracking began on {dayMonthYear(since)}.</p>
              <button type="button" className="g-btn g-btn--sm g-btn--secondary" onClick={() => { range.setFrom(since); range.setTo(today); }}>Show since {dayMonth(since)}</button>
            </div>
          ) : <p>No visits between {rangeText({ from: range.from, to: range.to })}.</p>}
      </div>
    );
  } else if (sparse) {
    const columns = audienceColumns(devicesData, audienceData);
    const facts = (index: number, attr: string) => columns[index].rows.map(row => ({ key: row.key, label: row.label, value: row.clicks, attrs: { [attr]: index <= 1 || row.key.startsWith("\u0000") ? row.label : row.key } }));
    body = (
      <>
        <section aria-label={`Overview of ${summary.clicks} visits`} className="border border-garmin-control px-3 sm:px-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-garmin-rule py-2.5">
            <h2 className="text-sm font-bold text-black">Overview of {count(summary.clicks)} {summary.clicks === 1 ? "visit" : "visits"}</h2>
            <p className="text-xs text-[#666]">Charts and comparisons fill in as visits add up</p>
          </div>
          <div className="divide-y divide-garmin-rule">
            <OverviewRow label="When">
              <Block value={timelineLoad}>{() => dayView}</Block>
              {fullHeat && heat ? <section aria-label="Busiest hours and weekdays" className="mt-3 border-t border-garmin-rule pt-3"><HourWeekdayGrid cells={heat.cells} /></section> : strip}
            </OverviewRow>
            <OverviewRow label="Source">
              <Block value={sourcesLoad}>{data => <SourcesBody sources={data} previousTotal={summary.previous?.clicks ?? null} changeTitle={changeTitle} line />}</Block>
            </OverviewRow>
            <OverviewRow label="Device · System">
              {devicesLoad.state === "error" ? <Failure message={devicesLoad.message} /> : !devicesData ? <span className="text-muted-foreground">Loading…</span> : (
                <span className="flex flex-wrap items-baseline"><FactList items={facts(0, "data-device")} /><Rule /><FactList items={facts(1, "data-device")} /></span>
              )}
            </OverviewRow>
            <OverviewRow label="Language · Browser">
              {audienceLoad.state === "error" ? <Failure message={audienceLoad.message} /> : !audienceData ? <span className="text-muted-foreground">Loading…</span> : (
                <span className="flex flex-wrap items-baseline"><FactList items={facts(2, "data-locale")} /><Rule /><FactList items={facts(3, "data-browser")} /></span>
              )}
            </OverviewRow>
            <OverviewRow label="Referring sites">
              {audienceData ? (referrers.length === 0 ? <span className="text-[#666]">None yet. Visits so far came without a link from another website.</span>
                : <FactList items={referrers.slice(0, 6).map(row => ({ key: row.host, label: hostLabel(row.host), value: row.clicks, attrs: { "data-referrer": row.host } }))} />)
                : audienceLoad.state === "error" ? <Failure message={audienceLoad.message} /> : <span className="text-muted-foreground">Loading…</span>}
            </OverviewRow>
          </div>
        </section>
        <WhatTheyLookAt products={productsLoad} pages={pagesLoad} changeTitle={changeTitle} />
      </>
    );
  } else {
    const columns = audienceColumns(devicesData, audienceData);
    const showReferrers = audienceData === null || referrers.length > 0;
    body = (
      <>
        <Group title="When they visit">
          <div className={cn("grid items-start gap-3", fullHeat && "xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]")}>
            <Panel title="Traffic by day" hint={clipped?.previous ? "Columns are this period; the dashed line is the period before" : "Clicks, visitors or page views per day"}>
              <Block value={timelineLoad}>{() => dayView}</Block>
              {!fullHeat && strip}
            </Panel>
            {fullHeat && heat && (
              <Panel title="Busiest hours" label="Busiest hours and weekdays" hint="Page views by weekday and hour; darker is busier">
                <HourWeekdayGrid cells={heat.cells} />
              </Panel>
            )}
          </div>
        </Group>

        <Group title="Where they come from">
          <div className={cn("grid items-start gap-3", showReferrers && "xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]")}>
            <Panel title="Sources" hint={<>Open a source for its formats and campaigns. Tag links in <Link href="/admin/traffic/links" className="underline">Campaign links</Link>.</>}>
              <Block value={sourcesLoad}>{data => <SourcesBody sources={data} previousTotal={summary.previous?.clicks ?? null} changeTitle={changeTitle} line={false} />}</Block>
              {!showReferrers && <p className="mt-3 text-xs text-[#666]">No other websites have sent visitors yet.</p>}
            </Panel>
            {showReferrers && (
              <Panel title="Referring websites" hint="Other sites whose links people followed">
                <Block value={audienceLoad}>{data => <Referrers hosts={data.referrers} totalClicks={summary.clicks} />}</Block>
              </Panel>
            )}
          </div>
        </Group>

        <Group title="Who visits">
          <Panel title="Who visits" label="Devices, systems, languages and browsers" hint="Share of clicks">
            {devicesLoad.state === "error" ? <Failure message={devicesLoad.message} /> : audienceLoad.state === "error" ? <Failure message={audienceLoad.message} />
              : !devicesData || !audienceData ? <p className="text-sm text-muted-foreground">Loading…</p> : <AudienceStrip columns={columns} />}
          </Panel>
        </Group>

        <WhatTheyLookAt products={productsLoad} pages={pagesLoad} changeTitle={changeTitle} />
      </>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="g-heading g-h2 mr-auto text-black">Traffic</h1>
          <RangePicker compact {...range} />
          <Link href="/admin/traffic/links" className="g-btn g-btn--sm g-btn--secondary">Campaign links</Link>
        </div>
        <p className="text-xs text-muted-foreground">Times in {ZONE} · Staff browsing is not counted · {context}</p>
      </div>

      {!nothing && <section aria-label="Totals" className="grid grid-cols-2 items-start gap-2 sm:grid-cols-3 sm:gap-3">
        <Tile title="Clicks" value={summary?.clicks ?? null} previous={summary?.previous?.clicks ?? null} trend={trend("clicks")} period={period?.vs ?? ""} previousTitle={previousTitle} note={note("clicks")} />
        <Tile title="Visitors" value={summary?.visitors ?? null} previous={summary?.previous?.visitors ?? null} trend={trend("visitors")} period={period?.vs ?? ""} previousTitle={previousTitle} note={note("visitors")} />
        <Tile title="Page views" value={summary?.pageViews ?? null} previous={summary?.previous?.pageViews ?? null} trend={trend("pageViews")} period={period?.vs ?? ""} previousTitle={previousTitle} note={note("pageViews")} />
        <VisitQuality summary={summary} period={period?.vs} />
      </section>}

      {body}
    </div>
  );
}

