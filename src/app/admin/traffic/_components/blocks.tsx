"use client";

import { Fragment, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AudienceDTO, DevicesDTO, PagesDTO, PlatformDTO, ProductViewsDTO } from "@/server/traffic/reports";
import { Bar, Change, MiniBar, ShowMore, count, pageLabel, pageLocale } from "./shared";

// Owner 2026-11-26 (Traffic v2): the dashboard's tables and small multiples. Shared table rules: text-sm
// tabular figures, xs header, hairline rows, numbers right-aligned, the primary metric bold, bars only from sm,
// a Change column only when the previous period exists (a row new since then reads "New").

export const pct = (value: number, total: number) => total > 0 ? `${((value / total) * 100).toFixed(value / total < 0.1 && value > 0 ? 1 : 0)}%` : "—";
const mediumLabel = (medium: string | null) => medium === null ? "—" : medium === "ad" ? "Ads" : medium === "organic" ? "Search" : medium === "referral" ? "Untagged link" : medium === "link" ? "Tagged link" : medium[0].toUpperCase() + medium.slice(1);
export const DEVICE_LABEL: Record<string, string> = { mobile: "Phone", tablet: "Tablet", desktop: "Computer" };
const LOCALE_LABEL: Record<string, string> = { en: "English", ru: "Russian", kk: "Kazakh", kz: "Kazakh" };
export const localeLabel = (locale: string | null) => locale === null ? "Unknown" : LOCALE_LABEL[locale] ?? locale;
export const browserLabel = (browser: string | null) => browser ?? "Unknown";
export const hostLabel = (host: string) => host.replace(/^www\./, "");
const TH = "py-1.5 font-medium", NUM = "py-1.5 pl-3 text-right", ROW = "border-b border-garmin-rule last:border-0";

/** A small uppercase group label with a hairline to the right. */
export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 className="shrink-0 text-xs font-medium uppercase tracking-[0.12em] text-neutral-500">{title}</h2>
        <span aria-hidden className="h-px flex-1 bg-garmin-rule" />
      </div>
      {children}
    </section>
  );
}

/** A card: short title, an optional hint and right-hand aside, then the content. Height follows the content. */
export function Panel({ title, label, hint, aside, className, children }: { title: string; label?: string; hint?: ReactNode; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={label ?? title} className={cn("min-w-0 border border-garmin-control p-3 sm:p-4", className)}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h3 className="font-sans text-sm font-bold text-black">{title}</h3>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Sources: platform → format → campaign tree with clicks, change, share and visitors. */
export function SourcesTable({ platforms, previousTotal, changeTitle }: { platforms: PlatformDTO[]; previousTotal: number | null; changeTitle?: string }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const total = platforms.reduce((sum, p) => sum + p.clicks, 0), max = platforms[0]?.clicks ?? 0;
  const compare = platforms.some(p => p.previousClicks !== null);
  const toggle = (key: string) => setOpen(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const bar = "hidden w-[30%] py-1.5 pr-3 sm:table-cell";
  return (
    <table className="w-full text-sm tabular-nums">
      <thead>
        <tr className="border-b border-garmin-rule text-left text-xs text-neutral-600">
          <th className={TH}>Source</th><th className={cn(bar, "font-medium")}><span className="sr-only">Share bar</span></th>
          <th className={cn(NUM, "font-medium")}>Clicks</th>
          {compare && <th className={cn(NUM, "w-16 font-medium")} title={changeTitle}>Change</th>}
          <th className={cn(NUM, "hidden font-medium sm:table-cell")}>Share</th><th className={cn(NUM, "font-medium")}>Visitors</th>
        </tr>
      </thead>
      <tbody>
        {platforms.map(p => {
          const pOpen = open.has(p.platform), expandable = p.mediums.some(m => m.medium !== null);
          return (
            <Fragment key={p.platform}>
              <tr data-platform={p.platform} className="border-b border-garmin-rule">
                <td className="py-1.5">
                  {expandable
                    ? <button type="button" aria-expanded={pOpen} onClick={() => toggle(p.platform)} className="group flex items-center gap-1.5 text-left font-bold"><ChevronRight aria-hidden className={cn("h-3.5 w-3.5 shrink-0 transition-transform", pOpen && "rotate-90")} /><span className="group-hover:underline">{p.platform}</span></button>
                    : <span className="pl-5 font-bold">{p.platform}</span>}
                </td>
                <td className={bar}><Bar value={p.clicks} max={max} label={`${p.platform}: ${pct(p.clicks, total)} of clicks`} /></td>
                <td className={cn(NUM, "font-bold")}>{count(p.clicks)}</td>
                {compare && <td className={NUM}><Change current={p.clicks} previous={p.previousClicks} /></td>}
                <td className={cn(NUM, "hidden text-[#666] sm:table-cell")}>{pct(p.clicks, total)}</td><td className={NUM}>{count(p.visitors)}</td>
              </tr>
              {pOpen && p.mediums.map(m => {
                const key = `${p.platform}\u0000${m.medium}`, mOpen = open.has(key), tagged = m.campaigns.some(c => c.campaign !== null);
                return (
                  <Fragment key={key}>
                    <tr data-medium={m.medium ?? ""} className="border-b border-garmin-rule bg-[#fafafa]">
                      <td className="py-1 pl-5">
                        {tagged
                          ? <button type="button" aria-expanded={mOpen} onClick={() => toggle(key)} className="group flex items-center gap-1.5 text-left"><ChevronRight aria-hidden className={cn("h-3.5 w-3.5 shrink-0 transition-transform", mOpen && "rotate-90")} /><span className="group-hover:underline">{mediumLabel(m.medium)}</span></button>
                          : <span className="pl-5">{mediumLabel(m.medium)}</span>}
                      </td>
                      <td className={cn(bar, "py-1")}><Bar value={m.clicks} max={max} label={`${mediumLabel(m.medium)}: ${pct(m.clicks, p.clicks)} of ${p.platform}`} /></td>
                      <td className="py-1 pl-3 text-right">{count(m.clicks)}</td>{compare && <td />}
                      <td className="hidden py-1 pl-3 text-right text-[#666] sm:table-cell">{pct(m.clicks, p.clicks)}<span className="sr-only"> of {p.platform}</span></td><td />
                    </tr>
                    {mOpen && m.campaigns.map(c => (
                      <tr key={c.campaign ?? "untagged"} data-campaign={c.campaign ?? ""} className="border-b border-garmin-rule bg-[#f4f4f4]">
                        <td className="py-1 pl-12 [overflow-wrap:anywhere]">{c.campaign ?? <span className="text-muted-foreground">No campaign</span>}</td>
                        <td className={cn(bar, "py-1")}><Bar value={c.clicks} max={max} label={`${c.campaign ?? "No campaign"}: ${count(c.clicks)} clicks`} /></td>
                        <td className="py-1 pl-3 text-right">{count(c.clicks)}</td>{compare && <td />}
                        <td className="hidden py-1 pl-3 text-right text-[#666] sm:table-cell">{pct(c.clicks, m.clicks)}</td><td />
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </Fragment>
          );
        })}
      </tbody>
      <tfoot><tr>
        <td className="pt-1.5 font-bold">Total</td><td className="hidden sm:table-cell" /><td className="pt-1.5 pl-3 text-right font-bold">{count(total)}</td>
        {compare && <td className="pt-1.5 pl-3 text-right"><Change current={total} previous={previousTotal} /></td>}
        <td className="hidden pt-1.5 pl-3 text-right text-[#666] sm:table-cell">100%</td><td />
      </tr></tfoot>
    </table>
  );
}

/** Referring websites: host, bar, clicks, share of all clicks; 5 then "Show all". */
export function Referrers({ hosts, totalClicks }: { hosts: AudienceDTO["referrers"]; totalClicks: number }) {
  const max = hosts[0]?.clicks ?? 0;
  return (
    <ShowMore items={hosts}>
      {visible => (
        <table className="w-full table-fixed text-sm tabular-nums">
          <colgroup><col /><col className="hidden w-[32%] sm:table-column" /><col className="w-16" /><col className="w-14" /></colgroup>
          <thead><tr className="border-b border-garmin-rule text-left text-xs text-neutral-600"><th className={TH}>Website</th><th className="hidden sm:table-cell"><span className="sr-only">Clicks bar</span></th><th className={cn(NUM, "font-medium")}>Clicks</th><th className={cn(NUM, "font-medium")} title="Share of all clicks">Share</th></tr></thead>
          <tbody>
            {visible.map(row => (
              <tr key={row.host} data-referrer={row.host} className={ROW}>
                <td className="truncate py-1.5" title={row.host}>{hostLabel(row.host)}</td>
                <td className="hidden py-1.5 pr-2 sm:table-cell"><Bar value={row.clicks} max={max} label={`${hostLabel(row.host)}: ${count(row.clicks)} clicks`} /></td>
                <td className={cn(NUM, "font-bold")}>{count(row.clicks)}</td><td className={cn(NUM, "text-[#666]")}>{pct(row.clicks, totalClicks)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ShowMore>
  );
}

export interface ShareRow { key: string; label: string; clicks: number }
/** At most `limit` rows; the rest fold into one "Other" row. */
export function fold(rows: ShareRow[], limit = 4): ShareRow[] {
  if (rows.length <= limit) return rows;
  const rest = rows.slice(limit - 1).reduce((sum, row) => sum + row.clicks, 0);
  return [...rows.slice(0, limit - 1), { key: "\u0000other", label: "Other", clicks: rest }];
}
export function audienceColumns(devices: DevicesDTO | null, audience: AudienceDTO | null) {
  return [
    { title: "Device", attr: "data-device", rows: fold((devices?.deviceTypes ?? []).map(r => ({ key: r.deviceType, label: DEVICE_LABEL[r.deviceType] ?? r.deviceType, clicks: r.clicks })), 3) },
    { title: "System", attr: "data-device", rows: fold((devices?.os ?? []).map(r => ({ key: r.os, label: r.os, clicks: r.clicks }))) },
    { title: "Language", attr: "data-locale", rows: fold((audience?.languages ?? []).map(r => ({ key: r.locale ?? "", label: localeLabel(r.locale), clicks: r.clicks }))) },
    { title: "Browser", attr: "data-browser", rows: fold((audience?.browsers ?? []).map(r => ({ key: r.browser ?? "", label: browserLabel(r.browser), clicks: r.clicks }))) },
  ] as const;
}

/** Who visits: device, system, language and browser as four small multiples sharing one row grammar. */
export function AudienceStrip({ columns }: { columns: ReturnType<typeof audienceColumns> }) {
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-4 xl:grid-cols-4">
      {columns.map(column => {
        const total = column.rows.reduce((sum, row) => sum + row.clicks, 0), max = Math.max(0, ...column.rows.map(row => row.clicks));
        return (
          <div key={column.title} className="min-w-0">
            <p className="mb-1 text-xs font-medium text-neutral-600">{column.title}</p>
            {column.rows.length === 0 ? <p className="text-sm text-muted-foreground">—</p> : (
              <ul className="text-sm tabular-nums">
                {column.rows.map(row => {
                  const attrs = { [column.attr]: column.attr === "data-device" || row.key.startsWith("\u0000") ? row.label : row.key };
                  return (
                    <li key={row.key} {...attrs} title={`${row.label}: ${count(row.clicks)} clicks (${pct(row.clicks, total)})`} className="grid h-[22px] grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)_2.75rem] items-center gap-2 sm:grid-cols-[minmax(0,6.75rem)_minmax(0,1fr)_2rem_2.75rem]">
                      <span className="truncate">{row.label}</span><MiniBar value={row.clicks} max={max} />
                      <span className="hidden text-right font-bold sm:inline">{count(row.clicks)}</span><span className="text-right text-[#666]">{pct(row.clicks, total)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

type ProductRow = ProductViewsDTO["products"][number];
/** Ranked products; from 8 rows they split into two halves (1–5 | 6–10) side by side from xl, one bar scale. */
export function TopProducts({ rows, changeTitle }: { rows: ProductRow[]; changeTitle?: string }) {
  const max = rows[0]?.views ?? 0;
  const compare = rows.some(row => row.previousViews !== null);
  // Halves only when the second one has 3+ rows; a 1–2 row half beside 5 reads as a gap.
  const halves = rows.length >= 8 ? [rows.slice(0, 5), rows.slice(5)] : [rows];
  // One product: a full-width bar would say nothing.
  const bars = rows.length > 1;
  return (
    <div className={cn("grid items-start gap-x-6", halves.length > 1 && "xl:grid-cols-2")}>
      {halves.map((half, part) => (
        <table key={part} className="w-full table-fixed text-sm tabular-nums">
          <colgroup><col className="w-7" /><col />{bars && <col className="hidden w-[24%] sm:table-column" />}<col className="w-14" />{compare && <col className="w-16" />}<col className="w-16" /></colgroup>
          <thead className={cn(part > 0 && "max-xl:sr-only")}>
            <tr className="border-b border-garmin-rule text-left text-xs text-neutral-600">
              <th className={TH}><span className="sr-only">Rank</span><span aria-hidden>#</span></th><th className={TH}>Product</th>
              {bars && <th className="hidden py-1.5 sm:table-cell"><span className="sr-only">Views bar</span></th>}
              <th className={cn(NUM, "font-medium")}>Views</th>{compare && <th className={cn(NUM, "font-medium")} title={changeTitle}>Change</th>}<th className={cn(NUM, "font-medium")}>Visitors</th>
            </tr>
          </thead>
          <tbody>
            {half.map((p, index) => (
              <tr key={p.productId} data-product={p.productId} className={cn("border-b border-garmin-rule", part === halves.length - 1 ? "last:border-0" : "xl:last:border-0")}>
                <td className="py-1.5 text-muted-foreground">{part * 5 + index + 1}</td>
                <td className="truncate py-1.5" title={p.name ?? "Deleted product"}>{p.name ?? <span className="text-muted-foreground">Deleted product</span>}</td>
                {bars && <td className="hidden py-1.5 pl-2 sm:table-cell"><Bar value={p.views} max={max} label={`${p.name ?? "Deleted product"}: ${count(p.views)} views`} /></td>}
                <td className={cn(NUM, "font-bold")}>{count(p.views)}</td>
                {compare && <td className={NUM}><Change current={p.views} previous={p.previousViews} /></td>}
                <td className={NUM}>{count(p.visitors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

function PageName({ path, productName }: { path: string; productName: string | null }) {
  const locale = pageLocale(path);
  return (
    <span className="flex min-w-0 items-baseline gap-1.5" title={path}>
      <span className="truncate">{pageLabel(path, productName)}</span>
      {locale && <span className="shrink-0 text-[11px] uppercase text-[#666]">{locale}</span>}
    </span>
  );
}

/** Landing pages: where visits begin, and how often they end there. */
export function LandingPages({ rows }: { rows: PagesDTO["landing"] }) {
  return (
    <ShowMore items={rows}>
      {visible => (
        <table className="w-full table-fixed text-sm tabular-nums">
          <colgroup><col /><col className="w-16" /><col className="w-24" /></colgroup>
          <thead><tr className="border-b border-garmin-rule text-left text-xs text-neutral-600"><th className={TH}>Page</th><th className={cn(NUM, "font-medium")}>Visits</th><th className={cn(NUM, "font-medium")} title="Visits that opened only this page">Left at once</th></tr></thead>
          <tbody>
            {visible.map(row => (
              <tr key={row.path} data-landing={row.path} className={ROW}>
                <td className="py-1.5"><PageName path={row.path} productName={row.productName} /></td>
                <td className={cn(NUM, "font-bold")}>{count(row.visits)}</td>
                <td className={cn(NUM, row.visits < 5 && "text-[#666]")} title={row.visits < 5 ? "Too few visits to judge" : undefined}>{Math.round(row.singlePageRate * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ShowMore>
  );
}

/** Most viewed pages: every page opened, with distinct visitors. */
export function ViewedPages({ rows }: { rows: PagesDTO["pages"] }) {
  return (
    <ShowMore items={rows}>
      {visible => (
        <table className="w-full table-fixed text-sm tabular-nums">
          <colgroup><col /><col className="w-16" /><col className="w-20" /></colgroup>
          <thead><tr className="border-b border-garmin-rule text-left text-xs text-neutral-600"><th className={TH}>Page</th><th className={cn(NUM, "font-medium")}>Views</th><th className={cn(NUM, "font-medium")}>Visitors</th></tr></thead>
          <tbody>
            {visible.map(row => (
              <tr key={row.path} data-page={row.path} className={ROW}>
                <td className="py-1.5"><PageName path={row.path} productName={row.productName} /></td>
                <td className={cn(NUM, "font-bold")}>{count(row.views)}</td><td className={NUM}>{count(row.visitors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ShowMore>
  );
}
