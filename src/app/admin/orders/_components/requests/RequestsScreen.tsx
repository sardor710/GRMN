"use client";

// Owner 2026-12-04 (plan F5): request-only models. Staff call the customer, agree price and delivery time, then
// Confirm: the 72 h payment link appears here with Copy (no e-mail yet — staff send it themselves). When the customer
// pays through the normal checkout, the request shows its order number and the order is on the board.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Phone, RefreshCw } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { formatKzt } from "@/lib/money";
import type { PurchaseRequestDTO, RequestStatus } from "@/server/requests/service";

type Filter = "open" | RequestStatus;
type Links = { ru: string; kk: string; en: string };
const FILTERS: { value: Filter; label: string }[] = [
  { value: "open", label: "Open" }, { value: "new", label: "New" }, { value: "contacted", label: "Contacted" },
  { value: "offered", label: "Link sent" }, { value: "paid", label: "Ordered" }, { value: "declined", label: "Declined" },
];
const STATUS_LABEL: Record<RequestStatus, string> = { new: "New", contacted: "Contacted", offered: "Link sent", paid: "Ordered", declined: "Declined" };
const STATUS_TONE: Record<RequestStatus, string> = { new: "bg-[#fff7ed] text-[#9a3412]", contacted: "bg-[#eef6ff] text-[#1e3a8a]", offered: "bg-[#e8f1f8] text-[#0d5a8c]", paid: "bg-[#ecfdf3] text-[#166534]", declined: "bg-[#f2f2f2] text-[#555]" };
const field = "h-10 border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none";
const kzt = (minor: string) => formatKzt({ minor }, "en");
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Almaty" });
/** "50 000" or "50000,50" tenge → minor units; null when not a positive amount. */
function tengeToMinor(raw: string): string | null {
  const match = /^(\d{1,10})(?:[.,](\d{1,2}))?$/.exec(raw.replace(/[\s ]/g, ""));
  if (!match) return null;
  const minor = BigInt(match[1]) * BigInt(100) + BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  return minor > BigInt(0) ? minor.toString() : null;
}
async function readError(response: Response) { const body = await response.json().catch(() => null) as { error?: { message?: string } } | null; return body?.error?.message ?? `Request failed (${response.status})`; }

function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "expired";
  const hours = Math.floor(ms / 3_600_000), minutes = Math.floor((ms % 3_600_000) / 60_000);
  return `${hours} h ${minutes} min left`;
}

function OfferLinks({ links }: { links: Links }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (key: keyof Links) => { await navigator.clipboard.writeText(links[key]); setCopied(key); setTimeout(() => setCopied(null), 1500); };
  return (
    <div data-offer-links className="space-y-2 border border-[#86efac] bg-[#f0fdf4] p-3">
      <p className="text-sm font-medium text-[#166534]">Payment link ready — copy it and send it to the customer (WhatsApp, SMS…). It is valid for 72 hours.</p>
      {(["ru", "kk", "en"] as const).map(key => (
        <div key={key} className="flex items-center gap-2">
          <span className="w-8 text-xs font-bold uppercase text-[#555]">{key === "kk" ? "kz" : key}</span>
          <input readOnly value={links[key]} aria-label={`Payment link ${key}`} className={`${field} h-9 flex-1 font-mono text-xs`} onFocus={event => event.currentTarget.select()} />
          <Button type="button" size="sm" variant="outline" onClick={() => void copy(key)}><Copy className="h-4 w-4" aria-hidden />{copied === key ? "Copied" : "Copy"}</Button>
        </div>
      ))}
      <p className="text-xs text-[#555]">The link is shown only now. If it is lost, use “Make new link” (the old link then stops working).</p>
    </div>
  );
}

function RequestCard({ item, links, onChanged }: { item: PurchaseRequestDTO; links: Links | undefined; onChanged: (next: PurchaseRequestDTO, links?: Links) => void }) {
  const [price, setPrice] = useState(item.offer ? item.offer.unitPriceMinor.replace(/00$/, "") : "");
  const [quantity, setQuantity] = useState(String(item.offer?.quantity ?? 1));
  const [delivery, setDelivery] = useState(item.offer?.deliveryText ?? "");
  const [note, setNote] = useState(item.staffNote);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closed = item.status === "paid" || item.status === "declined";
  async function send(body: Record<string, unknown>) {
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/admin/requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId: item.id, expectedVersion: item.version, ...body }) });
      if (!response.ok) { setError(await readError(response)); return; }
      const result = await response.json() as PurchaseRequestDTO | { request: PurchaseRequestDTO; links: Links };
      if ("links" in result) onChanged(result.request, result.links); else onChanged(result);
    } catch { setError("Could not save. Check the connection and try again."); }
    finally { setBusy(false); }
  }
  function confirm() {
    const unitPriceMinor = tengeToMinor(price), qty = Number(quantity);
    if (!unitPriceMinor) { setError("Enter the agreed price in tenge, e.g. 450000."); return; }
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) { setError("Quantity is 1–99."); return; }
    void send({ action: "offer", unitPriceMinor, quantity: qty, ...(delivery.trim() ? { deliveryText: delivery.trim() } : {}) });
  }
  return (
    <li data-request-card className="border border-[#e5e5e5] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] ${STATUS_TONE[item.status]}`}>{STATUS_LABEL[item.status]}</span>
            <span className="text-xs text-muted-foreground">{when(item.createdAt)}</span>
          </div>
          <p className="mt-1.5 text-base font-bold text-black">{item.product.name}</p>
          <p className="text-sm text-muted-foreground">{item.variant.name ? `${item.variant.name} · ` : ""}SKU {item.variant.sku}</p>
        </div>
        <div className="text-right text-sm">
          <p className="font-medium text-black">{item.contactName}</p>
          <a href={`tel:${item.contactPhone}`} className="inline-flex items-center gap-1 tabular-nums underline"><Phone className="h-3.5 w-3.5" aria-hidden />{item.contactPhone}</a>
          {item.userId && <p className="text-xs text-muted-foreground">has an account</p>}
        </div>
      </div>

      {item.order && <p className="mt-3 text-sm">{item.order.paid ? "Ordered and paid" : "Ordered, awaiting payment"}: <Link href={`/admin/orders?q=${encodeURIComponent(item.order.orderNumber)}`} className="font-bold underline">{item.order.orderNumber}</Link> (on the order board). If that order is cancelled or expires unpaid, this request opens again.</p>}
      {item.offer && item.status === "offered" && (
        <p className="mt-3 text-sm">Offer: <strong className="tabular-nums">{kzt(item.offer.unitPriceMinor)}</strong> × {item.offer.quantity}{item.offer.deliveryText ? ` · ${item.offer.deliveryText}` : ""} · <span className={item.offer.expired ? "font-semibold text-garmin-error" : "text-muted-foreground"}>{item.offer.expired ? "link expired" : timeLeft(item.offer.expiresAt)}</span></p>
      )}
      {links && <div className="mt-3"><OfferLinks links={links} /></div>}

      {!closed && (
        <div className="mt-4 space-y-3 border-t border-[#f0f0f0] pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-black">Agreed price per unit (₸)<input aria-label="Agreed price" inputMode="decimal" value={price} onChange={event => setPrice(event.target.value)} placeholder="450000" className={`${field} mt-1 block w-40 tabular-nums`} /></label>
            <label className="text-xs font-medium text-black">Qty<input aria-label="Quantity" inputMode="numeric" value={quantity} onChange={event => setQuantity(event.target.value)} className={`${field} mt-1 block w-20 tabular-nums`} /></label>
            <label className="min-w-[200px] flex-1 text-xs font-medium text-black">Delivery time (shown to the customer)<input aria-label="Delivery time" maxLength={200} value={delivery} onChange={event => setDelivery(event.target.value)} placeholder="10–14 days" className={`${field} mt-1 block w-full`} /></label>
            <Button type="button" disabled={busy} onClick={confirm}>{item.status === "offered" ? <><RefreshCw className="h-4 w-4" aria-hidden />Make new link</> : "Confirm and make payment link"}</Button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[240px] flex-1 text-xs font-medium text-black">Staff note<input aria-label="Staff note" maxLength={2000} value={note} onChange={event => setNote(event.target.value)} className={`${field} mt-1 block w-full`} /></label>
            {note !== item.staffNote && <Button type="button" variant="outline" disabled={busy} onClick={() => void send({ action: "note", note })}>Save note</Button>}
            {item.status === "new" && <Button type="button" variant="outline" disabled={busy} onClick={() => void send({ action: "contacted" })}>Mark contacted</Button>}
            <Button type="button" variant="ghost" disabled={busy} onClick={() => { if (window.confirm("Decline this request? Its payment link stops working.")) void send({ action: "decline" }); }}>Decline</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-garmin-error">{error}</p>}
    </li>
  );
}

export default function RequestsScreen() {
  const [filter, setFilter] = useState<Filter>("open");
  const [items, setItems] = useState<PurchaseRequestDTO[] | null>(null);
  const [counts, setCounts] = useState<Record<RequestStatus, number> | null>(null);
  const [links, setLinks] = useState<Record<string, Links>>({});
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch(`/api/admin/requests?status=${filter}`, { cache: "no-store" });
      if (!response.ok) { setError(await readError(response)); return; }
      const body = await response.json() as { items: PurchaseRequestDTO[]; counts: Record<RequestStatus, number> };
      setItems(body.items); setCounts(body.counts);
    } catch { setError("Requests could not be loaded."); }
  }, [filter]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the list for the chosen filter
  useEffect(() => { void load(); }, [load]);
  const changed = (next: PurchaseRequestDTO, made?: Links) => {
    setItems(current => current?.map(item => item.id === next.id ? next : item) ?? null);
    if (made) setLinks(current => ({ ...current, [next.id]: made }));
  };
  const open = counts ? counts.new + counts.contacted + counts.offered : null;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="g-heading g-h2 text-black">Requests</h1>
          <p className="text-sm text-muted-foreground">Request-only models: call the customer, agree price and delivery time, then confirm to get a 72-hour payment link.</p>
        </div>
        <Button variant="outline" size="md" type="button" onClick={() => { window.location.href = "/admin/orders"; }}>Back to orders</Button>
      </div>
      <div role="group" aria-label="Status" className="flex flex-wrap gap-2 border-y border-garmin-rule py-3">
        {FILTERS.map(option => (
          <button key={option.value} type="button" aria-pressed={filter === option.value} onClick={() => { setFilter(option.value); setItems(null); }}
            className={`h-9 px-3 text-[13px] font-medium uppercase tracking-[0.04em] ${filter === option.value ? "bg-black text-white" : "border border-garmin-control bg-white text-black hover:bg-[#f2f2f2]"}`}>
            {option.label}{counts ? ` (${option.value === "open" ? open : counts[option.value]})` : ""}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="border border-garmin-error p-3 text-sm text-garmin-error">{error}</p>}
      {items === null ? <p className="py-10 text-center text-sm text-muted-foreground">Loading requests…</p>
        : items.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">No requests here.</p>
        : <ul className="space-y-3">{items.map(item => <RequestCard key={`${item.id}:${item.version}`} item={item} links={links[item.id]} onChanged={changed} />)}</ul>}
    </div>
  );
}
