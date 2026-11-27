"use client";

import { useEffect, useMemo, useState } from "react";
import { formatCount, formatKzt } from "@/lib/money";
import { responseError } from "@/components/admin/discounts/targets-client";

// Admin ▸ Discounts ▸ Report (owner 2026-11-27, plan T7.3, D6): per automatic discount and promo code, the orders,
// items sold, revenue after discount and the discount given, from the discount lines recorded on orders (cancelled
// orders excluded). "Real payments only" leaves out demo orders. Sorted by items sold.

interface ReportRow { code: string; name: string; type: "campaign" | "code"; orders: number; items: number; revenueMinor: string; discountMinor: string }

const inputClass = "h-10 border border-[#d9d9d9] bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none";
const money = (minor: string) => formatKzt({ minor }, "en");
/** The day after a date input value, as the exclusive end of the range. */
const nextDay = (value: string) => { const date = new Date(`${value}T00:00:00`); date.setDate(date.getDate() + 1); return date.toISOString(); };

export function CampaignReport() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [realOnly, setRealOnly] = useState(false);
  const [answer, setAnswer] = useState<{ key: string; rows: ReportRow[]; error: string | null } | null>(null);

  const params = new URLSearchParams();
  if (from) params.set("from", new Date(`${from}T00:00:00`).toISOString());
  if (to) params.set("to", nextDay(to));
  if (realOnly) params.set("realOnly", "1");
  const key = params.toString();

  useEffect(() => {
    let live = true;
    fetch(`/api/admin/discounts/report?${key}`).then(async response => {
      if (!response.ok) throw new Error(await responseError(response, "The report is unavailable."));
      const data = (await response.json()) as { rows?: ReportRow[] };
      if (live) setAnswer({ key, rows: data.rows ?? [], error: null });
    }).catch(failure => { if (live) setAnswer(prev => ({ key, rows: prev?.rows ?? [], error: failure instanceof Error ? failure.message : "The report is unavailable." })); });
    return () => { live = false; };
  }, [key]);

  // The previous rows stay on screen while a new range loads.
  const rows = answer?.rows ?? null;
  const loading = answer?.key !== key;
  const error = answer?.key === key ? answer.error : null;
  const sorted = useMemo(() => [...(rows ?? [])].sort((a, b) => b.items - a.items || a.code.localeCompare(b.code)), [rows]);
  const rangeInvalid = Boolean(from && to && to < from);

  return (
    <div data-discount-report className="space-y-4">
      <div className="flex flex-col gap-3 border border-[#d9d9d9] bg-white p-4 sm:flex-row sm:flex-wrap sm:items-end">
        <div>
          <label htmlFor="report-from" className="mb-1 block text-xs font-semibold text-neutral-700">From</label>
          <input id="report-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="report-to" className="mb-1 block text-xs font-semibold text-neutral-700">To (included)</label>
          <input id="report-to" type="date" value={to} onChange={e => setTo(e.target.value)} className={inputClass} />
        </div>
        <label className="flex h-10 cursor-pointer items-center gap-2 text-sm text-black">
          <input id="report-real-only" type="checkbox" checked={realOnly} onChange={e => setRealOnly(e.target.checked)} className="h-4 w-4 accent-black rounded-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black" />
          Real payments only
        </label>
        {(from || to) && <button type="button" onClick={() => { setFrom(""); setTo(""); }} className="h-10 text-sm text-black underline focus-visible:outline-2 focus-visible:outline-black">All time</button>}
      </div>
      {rangeInvalid && <p role="alert" className="text-sm text-garmin-error">The end date is before the start date.</p>}
      {error && <p role="alert" className="border border-garmin-error bg-white p-4 text-sm text-garmin-error">{error}</p>}
      <div aria-busy={loading} aria-live="polite" className="overflow-x-auto border border-[#d9d9d9] bg-white">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Sales per automatic discount and promo code, most items sold first</caption>
          <thead>
            <tr className="border-b border-[#d9d9d9] bg-muted text-xs font-bold uppercase tracking-[-0.2px] text-black [&>th]:px-4 [&>th]:py-3.5 [&>th]:font-semibold">
              <th scope="col">Code</th><th scope="col">Name</th><th scope="col">Type</th>
              <th scope="col" className="text-right">Orders</th><th scope="col" className="text-right">Items sold</th>
              <th scope="col" className="text-right">Revenue ₸</th><th scope="col" className="text-right">Discount ₸</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#d9d9d9] text-black">
            {loading && rows === null ? (
              <tr><td colSpan={7} className="py-12 text-center text-muted-foreground">Loading the report…</td></tr>
            ) : !sorted.length ? (
              <tr><td colSpan={7} className="py-12 text-center text-muted-foreground">No discounted orders {from || to ? "in this date range" : "yet"}{realOnly ? " with real payments" : ""}.</td></tr>
            ) : sorted.map(row => (
              <tr key={`${row.type}-${row.code}`} className="[&>td]:px-4 [&>td]:py-3">
                <td><span className="border border-[#d9d9d9] bg-neutral-100 px-2.5 py-1 text-xs font-semibold tabular-nums">{row.code}</span></td>
                <td>{row.name}</td>
                <td>{row.type === "campaign" ? "Campaign" : "Promo code"}</td>
                <td className="text-right tabular-nums">{formatCount(row.orders)}</td>
                <td className="text-right font-semibold tabular-nums">{formatCount(row.items)}</td>
                <td className="whitespace-nowrap text-right tabular-nums">{money(row.revenueMinor)}</td>
                <td className="whitespace-nowrap text-right tabular-nums">{money(row.discountMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Revenue is the goods total after discount on the discounted lines. Cancelled orders are not counted.</p>
    </div>
  );
}
