"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAdminFormat, type AdminFormat } from "@/lib/admin/format";
import { StockAdjustmentError, createPendingActions, createStockAdjuster } from "@/lib/admin/inventory-client";
import {
  FULFILLMENT_STATUS_LABELS, ORDER_STATUS_LABELS, createRequestGate, currenciesOf, dailyRevenue, formatMinor, splitTotals, statusRows,
  type CurrencyTotal, type DayTotal, type MoneyLine,
} from "@/lib/admin/dashboard";
import { DemoBadge } from "@/components/DemoBadge";
import { cn } from "@/lib/utils";
import { DailyRevenueChart } from "./DailyRevenueChart";
import { moneyLocale } from "./locale-format";

// Task 18B: the PostgreSQL dashboard. Totals come from SQL (captured minus refunded, per currency,
// in the chosen time zone); no order or customer lists are loaded into the browser.
// Task 4.2: tiles (Revenue, Demo revenue, Orders, Awaiting shipment), a daily revenue chart, orders
// by status, recent orders linking to the order, best-sellers with Real / Demo tabs and low stock,
// all for the selected range. Demo money is shown on its own and never added to real money. Every
// section shows its own loading, empty ("no data yet") and error state; an error is never a zero.
// D03a (beta5 merge): demo purchases through the sandbox provider are demo money too, so the "Demo revenue"
// tile adds the demo and sandbox lines per currency; neither is ever added to real (live) revenue.

interface Summary { from: string; to: string; timeZone: string; totals: CurrencyTotal[]; days: DayTotal[] }
interface StatusCounts { orderStatus: Record<string, number>; fulfillmentStatus: Record<string, number>; demo: number; real: number; awaitingShipment: { real: number; demo: number } }
interface RecentOrder { id: string; number: string; createdAt: string; totalMinor: string; currency: string; paymentStatus: string; fulfillmentStatus: string; demo: boolean }
interface BestSeller { variantId: string; sku: string | null; name: string; currency: string; units: number; revenueMinor: string }
interface BestSellers { real: BestSeller[]; demo: BestSeller[] }
interface ExportJob { id: string; kind: string; status: string; createdAt: string; expiresAt: string }
interface LowStock { variantId: string; productKey: string; name: string; sku: string | null; available: number }
type Loadable<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };

const ZONE = "Asia/Almaty";
const PRESETS = [7, 30, 90] as const;
const LOADING = { state: "loading" } as const;
const localDate = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: ZONE });
const words = (value: string) => value.replace(/_/g, " ");
/** A failed request: the server's message as sent, or an empty message plus the HTTP status (worded by the screen). */
class RequestFailed extends Error { constructor(message: string, readonly status: number) { super(message); } }
async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
  if (!response.ok) throw new RequestFailed(body?.error?.message ?? "", response.status);
  return body as T;
}
type T = ReturnType<typeof useTranslations<"dashboard">>;
/** The text of a failure: the server's message, or "Request failed (status)" in the admin language (also when a stock update got no message). */
const failureText = (t: T, reason: unknown) => (reason instanceof RequestFailed || reason instanceof StockAdjustmentError) && !reason.message ? t("requestFailed", { status: reason.status }) : reason instanceof Error ? reason.message : String(reason);
/** A status code in the admin language, or the code in words when the catalog does not know it. */
const codeLabel = (t: T, group: "orderStatus" | "fulfillment" | "payment" | "exportKind" | "exportStatus", code: string) => t.has(`${group}.${code}`) ? t(`${group}.${code}`) : words(code);

function Card({ title, name, children, className }: { title: string; name?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={name ?? title} className={cn("min-w-0 overflow-x-auto border border-garmin-control p-4", className)}>
      <h2 className="font-sans mb-4 border-b border-garmin-rule pb-3.5 text-sm font-medium tracking-[0.64px] text-black">{title}</h2>
      {children}
    </section>
  );
}
const Muted = ({ children }: { children: ReactNode }) => <p data-empty className="text-sm text-muted-foreground">{children}</p>;
const Failure = ({ message }: { message: string }) => <p role="alert" className="border border-garmin-error p-2 text-sm font-normal text-garmin-error">{message}</p>;
function Loading() {
  const t = useTranslations("dashboard");
  return <span className="text-sm font-normal text-muted-foreground">{t("loading")}</span>;
}
/** Loading, error and ready states for one section; `empty` decides when the ready data has nothing to show. */
function Section<T>({ value, empty, emptyText, children }: { value: Loadable<T>; empty: (data: T) => boolean; emptyText: string; children: (data: T) => ReactNode }) {
  if (value.state === "loading") return <Loading />;
  if (value.state === "error") return <Failure message={value.message} />;
  return empty(value.data) ? <Muted>{emptyText}</Muted> : <>{children(value.data)}</>;
}

function Tile({ name, title, demo, children, foot }: { name: string; title: string; demo?: boolean; children: ReactNode; foot?: ReactNode }) {
  const t = useTranslations("dashboard");
  return (
    <div data-tile={name} className="min-w-0 border border-garmin-control p-4">
      <p className="flex items-center gap-2 text-sm font-medium tracking-[0.64px] text-black">{title}{demo && <DemoBadge label={t("demoBadge")} className="text-xs" />}</p>
      <div data-tile-value className="mt-2 break-words text-2xl font-bold leading-[30px] tabular-nums text-black">{children}</div>
      {foot && <div className="mt-1 text-sm text-muted-foreground tabular-nums">{foot}</div>}
    </div>
  );
}
function MoneyTile({ name, title, lines, value, demo }: { name: string; title: string; lines: MoneyLine[]; value: Loadable<unknown>; demo?: boolean }) {
  const t = useTranslations("dashboard.tiles");
  const fmt = useAdminFormat(), money = moneyLocale(fmt.locale);
  if (value.state !== "ready") return <Tile name={name} title={title} demo={demo}>{value.state === "loading" ? <Loading /> : <Failure message={value.message} />}</Tile>;
  // No payments: "—" and a plain note, never a zero posing as data.
  if (lines.length === 0) return <Tile name={name} title={title} demo={demo} foot={demo ? t("noDemoPayments") : t("noPayments")}>—</Tile>;
  return (
    <Tile name={name} title={title} demo={demo} foot={lines.map(line => (
      <p key={line.currency}>{t(demo ? "moneyFootDemo" : "moneyFoot", { captured: formatMinor(line.capturedMinor, line.currency, money), refunded: formatMinor(line.refundedMinor, line.currency, money), paid: fmt.number(line.ordersPaid) })}</p>
    ))}>
      {lines.map(line => <p key={line.currency}>{formatMinor(line.netMinor, line.currency, money)}</p>)}
    </Tile>
  );
}
/** Demo and sandbox (D03a demo purchase) lines summed per currency (BigInt minor units); never mixed with live. */
function combineLines(...groups: MoneyLine[][]): MoneyLine[] {
  const byCurrency = new Map<string, MoneyLine>();
  for (const line of groups.flat()) {
    const seen = byCurrency.get(line.currency);
    byCurrency.set(line.currency, seen ? {
      currency: line.currency,
      capturedMinor: (BigInt(seen.capturedMinor) + BigInt(line.capturedMinor)).toString(),
      refundedMinor: (BigInt(seen.refundedMinor) + BigInt(line.refundedMinor)).toString(),
      netMinor: (BigInt(seen.netMinor) + BigInt(line.netMinor)).toString(),
      ordersPaid: seen.ordersPaid + line.ordersPaid,
    } : line);
  }
  return [...byCurrency.values()];
}
function CountTile({ name, title, counts, pick, quiet }: { name: string; title: string; counts: Loadable<StatusCounts>; pick: (data: StatusCounts) => { real: number; demo: number }; quiet: string }) {
  const t = useTranslations("dashboard.tiles"), tb = useTranslations("dashboard");
  const fmt = useAdminFormat();
  if (counts.state !== "ready") return <Tile name={name} title={title}>{counts.state === "loading" ? <Loading /> : <Failure message={counts.message} />}</Tile>;
  const { real, demo } = pick(counts.data);
  return (
    <Tile name={name} title={title} foot={demo > 0 ? <span className="flex items-center gap-1">{t("plusDemo", { count: demo })} <DemoBadge label={tb("demoBadge")} className="px-1 text-xs" /></span> : quiet}>
      {fmt.number(real)}
    </Tile>
  );
}

export function ReportsScreen() {
  const t = useTranslations("dashboard");
  const fmt: AdminFormat = useAdminFormat();
  const money = moneyLocale(fmt.locale);
  const [from, setFrom] = useState(localDate(-29));
  const [to, setTo] = useState(localDate());
  const [summary, setSummary] = useState<Loadable<Summary>>(LOADING);
  const [counts, setCounts] = useState<Loadable<StatusCounts>>(LOADING);
  const [recent, setRecent] = useState<Loadable<RecentOrder[]>>(LOADING);
  const [best, setBest] = useState<Loadable<BestSellers>>(LOADING);
  const [stock, setStock] = useState<Loadable<LowStock[]>>(LOADING);
  const [exportsList, setExports] = useState<ExportJob[] | null>(null);
  const [bestTab, setBestTab] = useState<"real" | "demo">("real");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [includeDemo, setIncludeDemo] = useState(false);
  // Review I8: a lost response keeps the action, so a retry never adjusts stock twice.
  const pending = useMemo(() => createPendingActions(createStockAdjuster()), []);
  const [adjust, setAdjust] = useState<Record<string, string>>({});

  // Fix round 1: one request generation at a time. A new load aborts the previous one, and a response
  // from a superseded load is dropped, so an older range's data never lands under newer dates.
  const gate = useMemo(() => createRequestGate(), []);
  /** `reset` (a range change) puts every section back to loading; a reload after an action keeps the frame. */
  const load = useCallback(async (reset = false) => {
    const ticket = gate.begin();
    setError(null);
    if (reset) { setSummary(LOADING); setCounts(LOADING); setRecent(LOADING); setBest(LOADING); setStock(LOADING); }
    const range = `from=${from}&to=${to}&timeZone=${encodeURIComponent(ZONE)}`;
    const get = <T,>(query: string) => fetch(`/api/admin/reports?${query}`, { cache: "no-store", signal: ticket.signal }).then(response => json<T>(response));
    // Each section settles on its own; a failure shows that section's message, never zeros.
    const settle = <T,>(promise: Promise<T>, set: (value: Loadable<T>) => void) =>
      promise.then(
        data => { if (ticket.isCurrent()) set({ state: "ready", data }); },
        (reason: unknown) => { if (ticket.isCurrent()) set({ state: "error", message: failureText(t, reason) }); },
      );
    fetch("/api/admin/exports", { cache: "no-store" }).then(r => json<{ items: ExportJob[] }>(r)).then(data => setExports(data.items)).catch(() => setExports(null));
    await Promise.all([
      settle(get<Summary>(`view=summary&${range}`), setSummary),
      settle(get<StatusCounts>(`view=status_counts&${range}`), setCounts),
      settle(get<{ items: RecentOrder[] }>(`view=recent_orders&${range}&limit=10`).then(data => data.items), setRecent),
      settle(get<BestSellers>(`view=best_sellers&${range}&limit=8`), setBest),
      settle(get<{ items: LowStock[] }>("view=low_stock&limit=8").then(data => data.items), setStock),
    ]);
  // `t` is stable for a locale (next-intl); the formatters are not used here, so a render never reloads.
  }, [from, to, gate, t]);
  useEffect(() => { void load(true); return () => gate.abort(); }, [load, gate]);

  const split = summary.state === "ready" ? splitTotals(summary.data.totals) : { real: [], demo: [], sandbox: [] };
  const demoLines = combineLines(split.demo, split.sandbox);
  const chartCurrency = summary.state === "ready" ? currenciesOf(summary.data.totals, summary.data.days)[0] ?? "KZT" : "KZT";
  const points = summary.state === "ready" ? dailyRevenue(summary.data.days, summary.data.from, summary.data.to, chartCurrency) : [];

  async function requestExport(kind: "orders" | "catalog") {
    setBusy(kind); setError(null);
    try {
      await json(await fetch("/api/admin/exports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(kind === "orders" ? { kind, from, to, timeZone: ZONE, ...(includeDemo ? { includeSandbox: true } : {}) } : { kind }) }));
      await load();
    } catch (reason) { setError(failureText(t, reason)); } finally { setBusy(null); }
  }
  async function stockAction(key: string, item: LowStock, delta: number, note: string) {
    setBusy(item.variantId); setError(null);
    try { await pending.run(key, { variantId: item.variantId, delta, note }); setAdjust(current => ({ ...current, [item.variantId]: "" })); await load(); }
    catch (reason) { setError(failureText(t, reason)); } finally { setBusy(null); }
  }
  const restock = (item: LowStock) => stockAction(`restock:${item.variantId}`, item, 10, "Restock from dashboard");
  function correct(item: LowStock) {
    const delta = Number(adjust[item.variantId]);
    if (!Number.isInteger(delta) || delta === 0) { setError(t("lowStock.wholeQuantity")); return; }
    void stockAction(`count:${item.variantId}:${delta}`, item, delta, "Stock count correction from dashboard");
  }

  const orderLabels = Object.fromEntries(Object.keys(ORDER_STATUS_LABELS).map(code => [code, codeLabel(t, "orderStatus", code)]));
  const fulfillmentLabels = Object.fromEntries(Object.keys(FULFILLMENT_STATUS_LABELS).map(code => [code, codeLabel(t, "fulfillment", code)]));
  const th = "bg-muted text-left text-xs font-bold uppercase tracking-[-0.2px] text-black [&>th]:px-2 [&>th]:py-2";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="g-heading g-h2 text-black">{t("reports.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("reports.intro", { zone: ZONE })}</p>
      </div>
      <div role="group" aria-label={t("range.label")} className="flex flex-wrap items-end gap-2 text-sm">
        {PRESETS.map(days => {
          const selected = from === localDate(-(days - 1)) && to === localDate();
          return <button key={days} type="button" aria-pressed={selected} onClick={() => { setFrom(localDate(-(days - 1))); setTo(localDate()); }} className={cn("g-btn g-btn--sm", selected ? "g-btn--black" : "g-btn--secondary")}>{t("range.last", { days })}</button>;
        })}
        <label className="ml-2 flex items-center gap-2 font-bold">{t("range.from")} <input aria-label={t("range.fromDate")} type="date" value={from} max={to} onChange={event => setFrom(event.target.value)} className="h-10 border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none font-normal tabular-nums" /></label>
        <label className="flex items-center gap-2 font-bold">{t("range.to")} <input aria-label={t("range.toDate")} type="date" value={to} min={from} onChange={event => setTo(event.target.value)} className="h-10 border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none font-normal tabular-nums" /></label>
      </div>
      {error && <p role="alert" className="border border-garmin-error p-3 text-sm text-garmin-error">{error}</p>}

      <section aria-label={t("totals")} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MoneyTile name="revenue" title={t("tiles.revenue")} lines={split.real} value={summary} />
        <MoneyTile name="demo-revenue" title={t("tiles.demoRevenue")} lines={demoLines} value={summary} demo />
        <CountTile name="orders" title={t("tiles.orders")} counts={counts} pick={data => data} quiet={t("tiles.placedInRange")} />
        <CountTile name="awaiting-shipment" title={t("tiles.awaitingShipment")} counts={counts} pick={data => data.awaitingShipment} quiet={t("tiles.paidNotShipped")} />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title={t("daily.title", { currency: chartCurrency })} name={t("daily.name")} className="lg:col-span-2">
          <Section value={summary} empty={() => false} emptyText="">
            {() => <DailyRevenueChart points={points} currency={chartCurrency} />}
          </Section>
        </Card>
        <Card title={t("byStatus.title")}>
          <Section value={counts} empty={data => data.real + data.demo === 0} emptyText={t("noOrdersInRange")}>
            {data => (
              <div className="space-y-4 text-sm">
                {([["order", t("byStatus.order"), data.orderStatus, orderLabels], ["fulfillment", t("byStatus.fulfillment"), data.fulfillmentStatus, fulfillmentLabels]] as const).map(([key, heading, record, labels]) => (
                  <div key={key}>
                    <h3 className="font-sans mb-1 text-xs font-bold uppercase tracking-[-0.2px] text-black">{heading}</h3>
                    <ul className="divide-y divide-garmin-rule">{statusRows(record, labels).map(row => (
                      <li key={row.status} className="flex justify-between py-1"><span>{row.label}</span><span className="tabular-nums">{fmt.number(row.count)}</span></li>
                    ))}</ul>
                  </div>
                ))}
                <p className="text-xs text-muted-foreground">{t("byStatus.includesDemo", { count: data.demo })}</p>
              </div>
            )}
          </Section>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card title={t("recent.title")} className="lg:col-span-3">
          <Section value={recent} empty={items => items.length === 0} emptyText={t("noOrdersInRange")}>
            {items => (
              <table className="w-full min-w-[520px] text-sm">
                <thead><tr className={th}><th className="py-1 font-bold">{t("recent.order")}</th><th className="font-bold">{t("recent.placed")}</th><th className="font-bold">{t("recent.payment")}</th><th className="font-bold">{t("recent.fulfillment")}</th><th className="text-right font-bold">{t("recent.total")}</th></tr></thead>
                <tbody>{items.map(order => (
                  <tr key={order.id} data-order-row={order.id} className="border-t border-garmin-rule align-top [&>td]:px-2">
                    <td className="py-1.5"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><Link href={`/admin/orders?order=${order.id}`} className="whitespace-nowrap font-bold tabular-nums underline hover:no-underline">{order.number}</Link>{order.demo && <DemoBadge label={t("demoBadge")} className="text-[10px]" />}</span></td>
                    <td className="py-1.5 tabular-nums text-muted-foreground">{fmt.dateTime(order.createdAt)}</td>
                    <td className="py-1.5">{codeLabel(t, "payment", order.paymentStatus)}</td>
                    <td className="py-1.5">{codeLabel(t, "fulfillment", order.fulfillmentStatus)}</td>
                    <td className="whitespace-nowrap py-1.5 text-right tabular-nums">{formatMinor(order.totalMinor, order.currency, money)}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </Section>
        </Card>
        <Card title={t("best.title")} className="lg:col-span-2">
          <div role="tablist" aria-label={t("best.title")} className="mb-3 flex gap-2">
            {(["real", "demo"] as const).map(tab => (
              <button key={tab} type="button" role="tab" id={`best-${tab}`} aria-selected={bestTab === tab} aria-controls="best-panel" onClick={() => setBestTab(tab)}
                className={cn("g-btn g-btn--sm", bestTab === tab ? "g-btn--black" : "g-btn--secondary")}>
                {tab === "real" ? t("best.real") : t("best.demo")}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="best-panel" aria-labelledby={`best-${bestTab}`} data-best-tab={bestTab}>
            <Section value={best} empty={data => data[bestTab].length === 0} emptyText={bestTab === "real" ? t("best.noSales") : t("best.noDemoSales")}>
              {data => (
                <table className="w-full text-sm">
                  <thead><tr className={th}><th className="py-1 font-bold">{t("best.product")}</th><th className="px-3 text-right font-bold">{t("best.units")}</th><th className="whitespace-nowrap text-right font-bold">{t("best.itemRevenue")}</th></tr></thead>
                  <tbody>{data[bestTab].map(item => (
                    <tr key={item.variantId + item.currency} className="border-t border-garmin-rule [&>td]:px-2">
                      <td className="py-1.5"><span className="flex flex-wrap items-center gap-2">{item.name}{item.sku && <span className="tabular-nums text-xs text-muted-foreground">{item.sku}</span>}{bestTab === "demo" && <DemoBadge label={t("demoBadge")} className="text-[10px]" />}</span></td>
                      <td className="px-3 text-right tabular-nums">{fmt.number(item.units)}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">{formatMinor(item.revenueMinor, item.currency, money)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </Section>
            <p className="mt-2 text-sm text-muted-foreground">{t("best.note")}</p>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t("byDay.title")} name={t("byDay.name")}>
          <Section value={summary} empty={data => data.days.length === 0} emptyText={t("byDay.empty")}>
            {data => (
              <table className="w-full min-w-[400px] text-sm">
                <thead><tr className={th}><th className="py-1 font-bold">{t("byDay.date")}</th><th className="font-bold">{t("byDay.captured")}</th><th className="font-bold">{t("byDay.refunded")}</th><th className="font-bold">{t("byDay.net")}</th></tr></thead>
                <tbody>{data.days.map(day => (
                  <tr key={day.date + day.environment + day.currency} className="border-t border-garmin-rule [&>td]:px-2">
                    <td className="py-1"><span className="flex items-center gap-2 tabular-nums">{fmt.date(`${day.date}T12:00:00Z`)}{day.environment !== "live" ? <DemoBadge label={t("demoBadge")} className="text-[10px]" /> : null}</span></td>
                    <td className="tabular-nums">{formatMinor(day.capturedMinor, day.currency, money)}</td><td className="tabular-nums">{formatMinor(day.refundedMinor, day.currency, money)}</td><td className="tabular-nums">{formatMinor(day.netMinor, day.currency, money)}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </Section>
        </Card>
        <div className="space-y-6">
          <Card title={t("lowStock.title")}>
            <Section value={stock} empty={items => items.length === 0} emptyText={t("lowStock.empty")}>
              {items => (
                <ul className="divide-y divide-garmin-rule text-sm">{items.map(item => (
                  <li key={item.variantId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{item.name}{item.sku ? <span className="ml-1 tabular-nums text-xs text-muted-foreground">{item.sku}</span> : null}</span>
                    <span className="flex items-center gap-2"><span className="font-bold tabular-nums">{fmt.number(item.available)}</span>
                      <button type="button" disabled={busy !== null} onClick={() => void restock(item)} className="g-btn g-btn--secondary g-btn--sm">{pending.isPending(`restock:${item.variantId}`) ? t("lowStock.retryRestock") : t("lowStock.restock", { count: 10 })}</button>
                      <input aria-label={t("lowStock.correctionFor", { name: item.name })} inputMode="numeric" placeholder={t("lowStock.quantityPlaceholder")} className="h-[26px] w-16 border border-garmin-control px-1.5 text-xs tabular-nums focus:border-black focus:outline-none" value={adjust[item.variantId] ?? ""} onChange={event => setAdjust(current => ({ ...current, [item.variantId]: event.target.value }))} />
                      <button type="button" disabled={busy !== null || !(adjust[item.variantId] ?? "").trim()} onClick={() => correct(item)} className="g-btn g-btn--secondary g-btn--sm">{t("lowStock.apply")}</button></span>
                  </li>
                ))}</ul>
              )}
            </Section>
          </Card>
          <Card title={t("exports.title")}>
            {exportsList === null ? <Muted>{t("exports.noPermission")}</Muted> : (
              <>
                <label className="mb-2 flex items-center gap-2 text-xs text-neutral-700">
                  <input type="checkbox" checked={includeDemo} onChange={event => setIncludeDemo(event.target.checked)} />
                  {t("exports.includeDemo")}
                </label>
                <div className="mb-3 flex flex-wrap gap-2">
                  <button type="button" disabled={busy !== null} onClick={() => void requestExport("orders")} className="g-btn g-btn--secondary g-btn--sm">{t("exports.orders")}</button>
                  <button type="button" disabled={busy !== null} onClick={() => void requestExport("catalog")} className="g-btn g-btn--secondary g-btn--sm">{t("exports.catalog")}</button>
                </div>
                <ul className="space-y-1 text-sm">{exportsList.map(job => (
                  <li key={job.id} className="flex justify-between gap-2">
                    <span>{codeLabel(t, "exportKind", job.kind)} · {codeLabel(t, "exportStatus", job.status)}</span>
                    {job.status === "completed" && new Date(job.expiresAt) > new Date() ? <a className="underline" href={`/api/admin/exports?id=${job.id}`}>{t("exports.download")}</a> : <span className="text-muted-foreground">{t("exports.expires", { date: fmt.dateTime(job.expiresAt) })}</span>}
                  </li>
                ))}</ul>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

export default ReportsScreen;
