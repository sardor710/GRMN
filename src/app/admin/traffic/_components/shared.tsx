"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// Owner 2026-11-25: pieces shared by Admin ▸ Traffic and Admin ▸ Campaign links (same look as the dashboard).

export const ZONE = "Asia/Almaty";
export type Loadable<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };
export const LOADING = { state: "loading" } as const;
export const localDate = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: ZONE });
export const count = (n: number) => n.toLocaleString("en-US");

export async function getJSON<T>(query: string): Promise<T> {
  const response = await fetch(`/api/admin/traffic?${query}`, { cache: "no-store" });
  const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
  if (!response.ok) throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  return body as T;
}

export function Card({ title, children, className, action }: { title: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section aria-label={title} className={cn("min-w-0 overflow-x-auto border border-garmin-control p-4", className)}>
      <div className="mb-4 flex items-end justify-between gap-3 border-b border-garmin-rule pb-3.5">
        <h2 className="font-sans text-sm font-medium tracking-[0.64px] text-black">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export const Muted = ({ children }: { children: ReactNode }) => <p data-empty className="text-sm text-muted-foreground">{children}</p>;
export const Failure = ({ message }: { message: string }) => <p role="alert" className="border border-garmin-error p-2 text-sm text-garmin-error">{message}</p>;
export const Loading = () => <span className="text-sm text-muted-foreground">Loading…</span>;
export function Section<T>({ value, empty, emptyText, children }: { value: Loadable<T>; empty: (data: T) => boolean; emptyText: string; children: (data: T) => ReactNode }) {
  if (value.state === "loading") return <Loading />;
  if (value.state === "error") return <Failure message={value.message} />;
  return empty(value.data) ? <Muted>{emptyText}</Muted> : <>{children(value.data)}</>;
}

const PRESETS = [{ days: 1, label: "Today", short: "Today" }, { days: 7, label: "Last 7 days", short: "7 days" }, { days: 30, label: "Last 30 days", short: "30 days" }, { days: 90, label: "Last 90 days", short: "90 days" }] as const;
const input = "h-10 border border-garmin-control bg-white px-3 text-sm font-normal tabular-nums text-black focus:border-black focus:outline-none";
const compactInput = "h-8 border border-garmin-control bg-white px-2 text-sm font-normal tabular-nums text-black focus:border-black focus:outline-none";

/** The date range (local days in Asia/Almaty), 30 days by default. */
export function useRange() {
  const [from, setFrom] = useState(() => localDate(-29));
  const [to, setTo] = useState(() => localDate());
  return { from, to, setFrom, setTo };
}
/** `compact`: short preset labels and a slim From–To pair, for a header row (Admin ▸ Traffic). */
export function RangePicker({ from, to, setFrom, setTo, compact = false }: ReturnType<typeof useRange> & { compact?: boolean }) {
  const presets = PRESETS.map(({ days, label, short }) => {
    const selected = from === localDate(-(days - 1)) && to === localDate();
    return <button key={days} type="button" aria-pressed={selected} aria-label={compact ? label : undefined} onClick={() => { setFrom(localDate(-(days - 1))); setTo(localDate()); }} className={cn("g-btn g-btn--sm", selected ? "g-btn--black" : "g-btn--secondary")}>{compact ? short : label}</button>;
  });
  if (compact) return (
    <div role="group" aria-label="Date range" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <div className="flex flex-wrap gap-1.5">{presets}</div>
      <div className="flex items-center gap-1.5">
        <input aria-label="From date" type="date" value={from} max={to} onChange={event => event.target.value && setFrom(event.target.value)} className={compactInput} />
        <span aria-hidden className="text-muted-foreground">–</span>
        <input aria-label="To date" type="date" value={to} min={from} onChange={event => event.target.value && setTo(event.target.value)} className={compactInput} />
      </div>
    </div>
  );
  return (
    <div role="group" aria-label="Date range" className="flex flex-wrap items-end gap-2 text-sm">
      {presets}
      <label className="ml-2 flex items-center gap-2 font-bold">From <input aria-label="From date" type="date" value={from} max={to} onChange={event => event.target.value && setFrom(event.target.value)} className={input} /></label>
      <label className="flex items-center gap-2 font-bold">To <input aria-label="To date" type="date" value={to} min={from} onChange={event => event.target.value && setTo(event.target.value)} className={input} /></label>
    </div>
  );
}

/** A horizontal magnitude bar (single hue, 4px rounded data end) behind a share of the largest value. */
export function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const width = max > 0 ? Math.max(value > 0 ? 2 : 0, (value / max) * 100) : 0;
  return (
    <div className="h-2.5 w-full min-w-16 bg-transparent" role="img" aria-label={label}>
      <div className="h-full rounded-r-[4px] bg-[#2a78d6]" style={{ width: `${width}%` }} />
    </div>
  );
}

// ── v2 (owner 2026-11-26: "trends and comparison… much better"). Traffic-only additions; Campaign links does not use them.

export type DeltaUnit = "count" | "seconds" | "points" | "decimal";
const MINUS = "−";
/** "1m 42s" / "48s"; null → "—". */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60), rest = s % 60;
  if (m < 60) return rest ? `${m}m ${rest}s` : `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
const LOCALE_PREFIX = /^\/(en|ru|kz|kk)(?=\/|$)/;
/** The page's locale prefix ("en", "ru"…) or null. */
export const pageLocale = (path: string) => LOCALE_PREFIX.exec(path)?.[1] ?? null;
/** "Home page" for / and /en|/ru|/kz, the product name when known, otherwise the path without its locale prefix. */
export function pageLabel(path: string, productName: string | null): string {
  if (productName) return productName;
  const bare = path.replace(LOCALE_PREFIX, "") || "/";
  return bare === "/" ? "Home page" : bare;
}

/** The change between two values by the comparison rules; null when there is nothing to compare. */
export function deltaOf(current: number, previous: number | null, unit: DeltaUnit = "count"): { sign: -1 | 0 | 1; text: string } | null {
  if (previous === null) return null;
  const diff = current - previous;
  const round = unit === "decimal" ? Math.round(diff * 10) / 10 : unit === "points" ? Math.round(diff * 100) : Math.round(diff);
  if (round === 0) return { sign: 0, text: "same" };
  const sign = round > 0 ? 1 : -1, abs = Math.abs(round);
  if (unit === "seconds") return { sign, text: formatDuration(abs) };
  if (unit === "points") return { sign, text: `${abs} pts` };
  if (unit === "decimal") return { sign, text: abs.toFixed(1) };
  if (previous < 20) return { sign, text: `${sign > 0 ? "+" : MINUS}${count(abs)}` };
  const percent = (abs / previous) * 100;
  return { sign, text: percent < 1 ? "<1%" : `${Math.round(percent)}%` };
}
const GOOD = "text-[#006c10]", BAD = "text-garmin-error";
/** ▲ 12% / ▼ −2 / = same, coloured by whether the change is good (up; `invert`: down), with an optional period. */
export function Delta({ current, previous, invert = false, unit = "count", period, title, className }: { current: number; previous: number | null; invert?: boolean; unit?: DeltaUnit; period?: string; title?: string; className?: string }) {
  const delta = deltaOf(current, previous, unit);
  if (!delta) return null;
  const tone = delta.sign === 0 ? "text-[#666]" : (delta.sign > 0) !== invert ? GOOD : BAD;
  return (
    <span title={title} className={cn("whitespace-nowrap text-xs tabular-nums", className)}>
      <span className={cn("font-bold", tone)}>{delta.sign === 0 ? "=" : delta.sign > 0 ? "▲" : "▼"} {delta.text}</span>
      {period && <span className="text-[#666]"> {period}</span>}
    </span>
  );
}
/** A table's Change cell: "New" when the row had nothing last period, "=" when equal, otherwise a Delta. */
export function Change({ current, previous }: { current: number; previous: number | null }) {
  if (previous === null) return null;
  if (previous === 0 && current > 0) return <span className="text-xs font-semibold text-[#006c10]">New</span>;
  if (previous === current) return <span className="text-xs text-[#666]">=</span>;
  return <Delta current={current} previous={previous} />;
}

/** A 96×28 trend line without axes: grey line, the last point a blue dot. Needs ≥3 values. */
export function Sparkline({ values, label, className }: { values: number[]; label: string; className?: string }) {
  if (values.length < 3) return null;
  const W = 96, H = 28, pad = 3, max = Math.max(1, ...values);
  const x = (i: number) => pad + (i * (W - 2 * pad)) / (values.length - 1);
  const y = (v: number) => H - pad - (v / max) * (H - 2 * pad);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const last = values.length - 1;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className={cn("shrink-0 overflow-visible", className)}>
      <path d={d} fill="none" stroke="#8f8f8f" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(values[last])} r={3} fill="#2a78d6" stroke="#fff" strokeWidth={1.5} />
    </svg>
  );
}

/** A thin (4px) segmented bar with 2px gaps, e.g. new vs returning visitors. */
export function SegmentBar({ parts, className }: { parts: { value: number; label: string }[]; className?: string }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const shades = ["bg-[#2a78d6]", "bg-[#0f4a96]", "bg-[#9ec5f4]"];
  if (total === 0) return <div className={cn("h-1 rounded-full bg-[#f0f0f0]", className)} />;
  return (
    <div role="img" aria-label={parts.map(part => `${part.label} ${count(part.value)}`).join(", ")} className={cn("flex h-1 gap-0.5", className)}>
      {parts.map((part, index) => part.value > 0 && (
        <div key={part.label} title={`${part.label}: ${count(part.value)}`} className={cn("h-full rounded-full", shades[index % shades.length])} style={{ flexGrow: part.value, flexBasis: 0 }} />
      ))}
    </div>
  );
}

/** A slim (8px) magnitude bar without a minimum width, for small multiples. */
export function MiniBar({ value, max }: { value: number; max: number }) {
  const width = max > 0 ? Math.max(value > 0 ? 3 : 0, (value / max) * 100) : 0;
  return (
    <div aria-hidden className="h-2 w-full">
      <div className="h-full rounded-r-[4px] bg-[#2a78d6]" style={{ width: `${width}%` }} />
    </div>
  );
}

/** Shows the first `limit` items, then a "Show all n" / "Show fewer" text button. */
export function ShowMore<T>({ items, limit = 5, children }: { items: T[]; limit?: number; children: (visible: T[]) => ReactNode }) {
  const [all, setAll] = useState(false);
  const visible = all ? items : items.slice(0, limit);
  return (
    <>
      {children(visible)}
      {items.length > limit && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="mt-2 text-xs text-black underline underline-offset-2 hover:no-underline">
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}
