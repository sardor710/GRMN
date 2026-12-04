"use client";

// Owner 2026-12-04 (plan F2/F4/F5): how this product sells. Delivery: free (store rule) or a fixed fee per unit.
// Per variant: pre-order at zero stock (with a limit) and request-only (Request button, no price, no cart).
// Saved on change through /api/admin/products/selling, outside the editor's versioned Save (like the serial setting).
import { useEffect, useState } from "react";
import { Truck } from "lucide-react";

interface VariantSelling { id: string; sku: string; name: string | null; status: string; preorderEnabled: boolean; preorderLimit: number | null; requestOnly: boolean; preorderOutstanding: number }
interface Selling { productId: string; delivery: { mode: "free" | "fixed"; feeMinor: string | null }; variants: VariantSelling[] }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const input = "h-9 border border-garmin-control bg-white px-2 text-sm font-normal focus:border-black focus:outline-none disabled:opacity-50";

/** Whole tenge typed by staff → minor units string; null when empty or not a positive whole number. */
function tengeToMinor(raw: string): string | null {
  const digits = raw.replace(/[\s ,]/g, "");
  return /^[1-9][0-9]{0,9}$/.test(digits) ? digits + "00" : null;
}
const minorToTenge = (minor: string | null) => minor ? minor.replace(/00$/, "") : "";

export function SellingPanel({ productId }: { productId: string | undefined }) {
  const [selling, setSelling] = useState<Selling | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fee, setFee] = useState("");
  const valid = !!productId && UUID.test(productId);

  useEffect(() => {
    if (!valid) return;
    let live = true;
    fetch(`/api/admin/products/selling?productId=${productId}`, { cache: "no-store" })
      .then(async response => { const body = await response.json(); if (!live) return; if (response.ok) { setSelling(body as Selling); setFee(minorToTenge((body as Selling).delivery.feeMinor)); } else setError(body?.error?.message ?? "Selling settings could not be loaded."); })
      .catch(() => { if (live) setError("Selling settings could not be loaded."); });
    return () => { live = false; };
  }, [productId, valid]);
  if (!valid) return null;

  async function save(command: Record<string, unknown>) {
    setSaving(true); setError(null);
    try {
      const response = await fetch("/api/admin/products/selling", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId, ...command }) });
      const body = await response.json();
      if (response.ok) { setSelling(body as Selling); setFee(minorToTenge((body as Selling).delivery.feeMinor)); }
      else setError(body?.error?.message ?? "Could not save.");
    } catch { setError("Could not save."); }
    finally { setSaving(false); }
  }
  function saveFee(raw: string) {
    const feeMinor = tengeToMinor(raw);
    if (!feeMinor) { setError("Enter the delivery fee in whole tenge, e.g. 3000."); return; }
    if (feeMinor !== selling?.delivery.feeMinor) void save({ action: "delivery", mode: "fixed", feeMinor });
  }
  function changeMode(mode: "free" | "fixed") {
    if (mode === "free") { void save({ action: "delivery", mode: "free", feeMinor: null }); return; }
    const feeMinor = tengeToMinor(fee);
    if (feeMinor) void save({ action: "delivery", mode: "fixed", feeMinor });
    else setSelling(current => current ? { ...current, delivery: { mode: "fixed", feeMinor: null } } : current);
  }
  const variants = selling?.variants ?? [];
  const all = variants.map(variant => variant.id);
  const setVariants = (variantIds: string[], change: Partial<Pick<VariantSelling, "preorderEnabled" | "preorderLimit" | "requestOnly">>) => void save({ action: "variants", variantIds, ...change });
  function saveLimit(variant: VariantSelling, raw: string) {
    const trimmed = raw.trim();
    const limit = trimmed === "" ? null : Number(trimmed.replace(/\D/g, ""));
    if (limit !== null && (!Number.isInteger(limit) || limit > 100000)) { setError("The pre-order limit is a whole number up to 100000."); return; }
    if (limit !== variant.preorderLimit) setVariants([variant.id], { preorderLimit: limit });
  }

  return (
    <div className="space-y-4 border border-garmin-control bg-[#fafafa] px-4 py-3" aria-label="Selling">
      <div className="flex flex-wrap items-center gap-3">
        <Truck className="h-5 w-5 text-black" aria-hidden />
        <label className="flex items-center gap-2 text-sm font-medium text-black">Delivery
          <select aria-label="Delivery" disabled={!selling || saving} className={input} value={selling?.delivery.mode ?? "free"} onChange={event => changeMode(event.target.value as "free" | "fixed")}>
            <option value="free">Free (from the store minimum order)</option>
            <option value="fixed">Fixed fee per unit</option>
          </select>
        </label>
        {selling?.delivery.mode === "fixed" && (
          <label className="flex items-center gap-2 text-sm font-medium text-black">Fee (₸)
            <input aria-label="Delivery fee in tenge" inputMode="numeric" disabled={saving} value={fee} placeholder="3000" className={`${input} w-32 tabular-nums`}
              onChange={event => setFee(event.target.value)} onBlur={event => saveFee(event.target.value)}
              onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); saveFee(event.currentTarget.value); } }} />
          </label>
        )}
        <span className="text-xs text-muted-foreground">
          {selling?.delivery.mode === "fixed" ? "Charged per unit; with other fixed-fee items the fees add up, free items ride along." : "Free from the minimum order in Settings ▸ Delivery, below it the store delivery fee."}
        </span>
      </div>

      {variants.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-[13px]">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="py-1 pr-3 font-medium">Variant</th><th className="py-1 pr-3 font-medium">Pre-order at 0 stock</th><th className="py-1 pr-3 font-medium">Limit</th><th className="py-1 pr-3 font-medium">Pre-ordered</th><th className="py-1 font-medium">Request only</th></tr>
            </thead>
            <tbody>
              {variants.map(variant => (
                <tr key={variant.id} className="border-t border-[#e5e5e5]">
                  <td className="py-2 pr-3"><span className="font-medium text-black">{variant.sku}</span>{variant.name ? <span className="text-muted-foreground"> · {variant.name}</span> : null}</td>
                  <td className="py-2 pr-3"><input type="checkbox" aria-label={`Pre-order ${variant.sku}`} className="h-4 w-4 accent-black" disabled={saving || variant.requestOnly} checked={variant.preorderEnabled} onChange={event => setVariants([variant.id], { preorderEnabled: event.target.checked })} /></td>
                  <td className="py-2 pr-3">
                    <input key={`${variant.id}:${variant.preorderLimit ?? ""}`} aria-label={`Pre-order limit ${variant.sku}`} inputMode="numeric" disabled={saving || !variant.preorderEnabled} placeholder="No limit" defaultValue={variant.preorderLimit ?? ""} className={`${input} w-24 tabular-nums`}
                      onBlur={event => saveLimit(variant, event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); saveLimit(variant, event.currentTarget.value); } }} />
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{variant.preorderOutstanding}{variant.preorderLimit !== null ? ` / ${variant.preorderLimit}` : ""}</td>
                  <td className="py-2"><input type="checkbox" aria-label={`Request only ${variant.sku}`} className="h-4 w-4 accent-black" disabled={saving} checked={variant.requestOnly} onChange={event => setVariants([variant.id], { requestOnly: event.target.checked })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {variants.length > 1 && (
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <span className="self-center text-muted-foreground">All variants:</span>
              <button type="button" disabled={saving} className="border border-garmin-control bg-white px-2 py-1 hover:border-black" onClick={() => setVariants(all, { preorderEnabled: true })}>Pre-order on</button>
              <button type="button" disabled={saving} className="border border-garmin-control bg-white px-2 py-1 hover:border-black" onClick={() => setVariants(all, { preorderEnabled: false })}>Pre-order off</button>
              <button type="button" disabled={saving} className="border border-garmin-control bg-white px-2 py-1 hover:border-black" onClick={() => setVariants(all, { requestOnly: true })}>Request only on</button>
              <button type="button" disabled={saving} className="border border-garmin-control bg-white px-2 py-1 hover:border-black" onClick={() => setVariants(all, { requestOnly: false })}>Request only off</button>
            </div>
          )}
          <p className="mt-2 text-xs text-muted-foreground">Request only shows a Request button and “Price on request” instead of a price. Pre-order shows when the variant has no free stock; incoming stock serves pre-orders first.</p>
        </div>
      )}
      {error && <span role="alert" className="text-xs text-garmin-error">{error}</span>}
    </div>
  );
}
