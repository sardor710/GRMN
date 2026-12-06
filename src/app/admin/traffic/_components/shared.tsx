"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// Owner 2026-11-25: pieces shared by Admin ▸ Traffic and Admin ▸ Campaign links (same look as the dashboard).

export const ZONE = "Asia/Almaty";
export type Loadable<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };
export const LOADING = { state: "loading" } as const;
export const localDate = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: ZONE });

/** A failed request: the server's message as sent, or an empty message plus the HTTP status (worded by the screen). */
export class RequestFailed extends Error { constructor(message: string, readonly status: number) { super(message); } }
/** The text of a failure in the admin language: the server's message, or "Request failed (status)". */
export function useFailureText(): (reason: unknown) => string {
  const t = useTranslations("traffic");
  return reason => reason instanceof RequestFailed && !reason.message ? t("requestFailed", { status: reason.status }) : reason instanceof Error ? reason.message : String(reason);
}

export async function getJSON<T>(query: string): Promise<T> {
  const response = await fetch(`/api/admin/traffic?${query}`, { cache: "no-store" });
  const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
  if (!response.ok) throw new RequestFailed(body?.error?.message ?? "", response.status);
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
export function Loading() {
  const t = useTranslations("traffic");
  return <span className="text-sm text-muted-foreground">{t("loading")}</span>;
}
export function Section<T>({ value, empty, emptyText, children }: { value: Loadable<T>; empty: (data: T) => boolean; emptyText: string; children: (data: T) => ReactNode }) {
  if (value.state === "loading") return <Loading />;
  if (value.state === "error") return <Failure message={value.message} />;
  return empty(value.data) ? <Muted>{emptyText}</Muted> : <>{children(value.data)}</>;
}

const PRESETS = [1, 7, 30, 90] as const;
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
  const t = useTranslations("traffic.range");
  const presets = PRESETS.map(days => {
    const label = days === 1 ? t("today") : t("last", { days }), short = days === 1 ? t("today") : t("short", { days });
    const selected = from === localDate(-(days - 1)) && to === localDate();
    return <button key={days} type="button" aria-pressed={selected} aria-label={compact ? label : undefined} onClick={() => { setFrom(localDate(-(days - 1))); setTo(localDate()); }} className={cn("g-btn g-btn--sm", selected ? "g-btn--black" : "g-btn--secondary")}>{compact ? short : label}</button>;
  });
  if (compact) return (
    <div role="group" aria-label={t("label")} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <div className="flex flex-wrap gap-1.5">{presets}</div>
      <div className="flex items-center gap-1.5">
        <input aria-label={t("fromDate")} type="date" value={from} max={to} onChange={event => event.target.value && setFrom(event.target.value)} className={compactInput} />
        <span aria-hidden className="text-muted-foreground">–</span>
        <input aria-label={t("toDate")} type="date" value={to} min={from} onChange={event => event.target.value && setTo(event.target.value)} className={compactInput} />
      </div>
    </div>
  );
  return (
    <div role="group" aria-label={t("label")} className="flex flex-wrap items-end gap-2 text-sm">
      {presets}
      <label className="ml-2 flex items-center gap-2 font-bold">{t("from")} <input aria-label={t("fromDate")} type="date" value={from} max={to} onChange={event => event.target.value && setFrom(event.target.value)} className={input} /></label>
      <label className="flex items-center gap-2 font-bold">{t("to")} <input aria-label={t("toDate")} type="date" value={to} min={from} onChange={event => event.target.value && setTo(event.target.value)} className={input} /></label>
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
