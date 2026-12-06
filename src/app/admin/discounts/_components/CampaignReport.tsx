"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { formatKzt } from "@/lib/money";
import { useAdminFormat } from "@/lib/admin/format";
import { responseError } from "@/components/admin/discounts/targets-client";

// Admin ▸ Discounts ▸ Report (owner 2026-11-27, plan T7.3, D6): per automatic discount and promo code, the orders,
// items sold, revenue after discount and the discount given, from the discount lines recorded on orders (cancelled
// orders excluded). "Real payments only" leaves out demo orders. Sorted by items sold.

interface ReportRow { code: string; name: string; type: "campaign" | "code"; orders: number; items: number; revenueMinor: string; discountMinor: string }

const inputClass = "h-10 border border-[#d9d9d9] bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none";
/** The day after a date input value, as the exclusive end of the range. */
const nextDay = (value: string) => { const date = new Date(`${value}T00:00:00`); date.setDate(date.getDate() + 1); return date.toISOString(); };

export function CampaignReport() {
  const t = useTranslations("discounts.report");
  const format = useAdminFormat();
  // Amounts arrive in minor units (tiyn); same tenge format as useAdminFormat().kzt, in the admin language.
  const money = (minor: string) => formatKzt({ minor }, format.locale);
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
      // An empty message means "unavailable", shown in the admin language below.
      if (!response.ok) throw new Error(await responseError(response, "", ""));
      const data = (await response.json()) as { rows?: ReportRow[] };
      if (live) setAnswer({ key, rows: data.rows ?? [], error: null });
    }).catch(failure => { if (live) setAnswer(prev => ({ key, rows: prev?.rows ?? [], error: failure instanceof Error ? failure.message : "" })); });
    return () => { live = false; };
  }, [key]);

  // The previous rows stay on screen while a new range loads.
  const rows = answer?.rows ?? null;
  const loading = answer?.key !== key;
  const error = answer?.key === key && answer.error !== null ? answer.error || t("unavailable") : null;
  const sorted = useMemo(() => [...(rows ?? [])].sort((a, b) => b.items - a.items || a.code.localeCompare(b.code)), [rows]);
  const rangeInvalid = Boolean(from && to && to < from);

  return (
    <div data-discount-report className="space-y-4">
      <div className="flex flex-col gap-3 border border-[#d9d9d9] bg-white p-4 sm:flex-row sm:flex-wrap sm:items-end">
        <div>
          <label htmlFor="report-from" className="mb-1 block text-xs font-semibold text-neutral-700">{t("from")}</label>
          <input id="report-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="report-to" className="mb-1 block text-xs font-semibold text-neutral-700">{t("to")}</label>
          <input id="report-to" type="date" value={to} onChange={e => setTo(e.target.value)} className={inputClass} />
        </div>
        <label className="flex h-10 cursor-pointer items-center gap-2 text-sm text-black">
          <input id="report-real-only" type="checkbox" checked={realOnly} onChange={e => setRealOnly(e.target.checked)} className="h-4 w-4 accent-black rounded-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black" />
          {t("realOnly")}
        </label>
        {(from || to) && <button type="button" onClick={() => { setFrom(""); setTo(""); }} className="h-10 text-sm text-black underline focus-visible:outline-2 focus-visible:outline-black">{t("allTime")}</button>}
      </div>
      {rangeInvalid && <p role="alert" className="text-sm text-garmin-error">{t("rangeInvalid")}</p>}
      {error && <p role="alert" className="border border-garmin-error bg-white p-4 text-sm text-garmin-error">{error}</p>}
      <div aria-busy={loading} aria-live="polite" className="overflow-x-auto border border-[#d9d9d9] bg-white">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{t("caption")}</caption>
          <thead>
            <tr className="border-b border-[#d9d9d9] bg-muted text-xs font-bold uppercase tracking-[-0.2px] text-black [&>th]:px-4 [&>th]:py-3.5 [&>th]:font-semibold">
              <th scope="col">{t("columns.code")}</th><th scope="col">{t("columns.name")}</th><th scope="col">{t("columns.type")}</th>
              <th scope="col" className="text-right">{t("columns.orders")}</th><th scope="col" className="text-right">{t("columns.items")}</th>
              <th scope="col" className="text-right">{t("columns.revenue")}</th><th scope="col" className="text-right">{t("columns.discount")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#d9d9d9] text-black">
            {loading && rows === null ? (
              <tr><td colSpan={7} className="py-12 text-center text-muted-foreground">{t("loading")}</td></tr>
            ) : !sorted.length ? (
              <tr><td colSpan={7} className="py-12 text-center text-muted-foreground">{t(`empty.${from || to ? "range" : "all"}${realOnly ? "Real" : ""}`)}</td></tr>
            ) : sorted.map(row => (
              <tr key={`${row.type}-${row.code}`} className="[&>td]:px-4 [&>td]:py-3">
                <td><span className="border border-[#d9d9d9] bg-neutral-100 px-2.5 py-1 text-xs font-semibold tabular-nums">{row.code}</span></td>
                <td>{row.name}</td>
                <td>{t(row.type === "campaign" ? "type.campaign" : "type.code")}</td>
                <td className="text-right tabular-nums">{format.number(row.orders)}</td>
                <td className="text-right font-semibold tabular-nums">{format.number(row.items)}</td>
                <td className="whitespace-nowrap text-right tabular-nums">{money(row.revenueMinor)}</td>
                <td className="whitespace-nowrap text-right tabular-nums">{money(row.discountMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t("note")}</p>
    </div>
  );
}
