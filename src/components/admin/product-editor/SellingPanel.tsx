"use client";

// Owner 2026-12-04 (plan F2/F4/F5): how this product sells. Delivery: free (store rule) or a fixed fee per unit.
// 2026-12-05: the delivery price box is always shown (any product can carry a fee, e.g. heavy items) with a Free tick;
// `productId` is the editor's product key (its public key), resolved on the server.
// Per variant: pre-order at zero stock (with a limit) and request-only (Request button, no price, no cart).
// Saved on change through /api/admin/products/selling, outside the editor's versioned Save (like the serial setting).
import { useEffect, useRef, useState } from "react";
import { Truck } from "lucide-react";

interface VariantSelling { id: string; sku: string; name: string | null; status: string; preorderEnabled: boolean; preorderLimit: number | null; requestOnly: boolean; preorderOutstanding: number }
interface Selling { productId: string; delivery: { mode: "free" | "fixed"; feeMinor: string | null }; variants: VariantSelling[] }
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
  const valid = !!productId && productId.trim().length > 0;
  const feeInput = useRef<HTMLInputElement>(null);
  const feeTyped = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);

  useEffect(() => {
    if (!valid) return;
    let live = true;
    fetch(`/api/admin/products/selling?productId=${encodeURIComponent(productId!)}`, { cache: "no-store" })
      .then(async response => { const body = await response.json(); if (!live) return; if (response.ok) { setSelling(body as Selling); setFee(minorToTenge((body as Selling).delivery.feeMinor)); } else setError(body?.error?.message ?? "Selling settings could not be loaded."); })
      .catch(() => { if (live) setError("Selling settings could not be loaded."); });
    return () => { live = false; };
  }, [productId, valid]);
  if (!valid) return (
    <div className="flex flex-wrap items-center gap-3 border border-garmin-control bg-[#fafafa] px-4 py-3 text-sm" aria-label="Selling">
      <Truck className="h-5 w-5 text-black" aria-hidden />
      <span className="font-medium text-black">Delivery price (₸)</span>
      <input aria-label="Delivery price in tenge" disabled placeholder="3000" className={`${input} w-32`} />
      <span className="text-xs text-muted-foreground">Save the product first, then set its delivery price, pre-order and request options here.</span>
    </div>
  );

  // Saves run one after another (a price saved on blur, then a Free click, land in that order).
  function save(command: Record<string, unknown>): Promise<boolean> {
    const run = queue.current.then(() => send(command));
    queue.current = run.then(() => undefined);
    return run;
  }
  async function send(command: Record<string, unknown>): Promise<boolean> {
    pending.current += 1; setSaving(true); setError(null);
    try {
      const response = await fetch("/api/admin/products/selling", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId, ...command }) });
      const body = await response.json();
      if (response.ok) { const next = body as Selling; setSelling(next); if (next.delivery.feeMinor) setFee(minorToTenge(next.delivery.feeMinor)); return true; }
      setError(body?.error?.message ?? "Could not save.");
      return false;
    } catch { setError("Could not save."); return false; }
    finally { pending.current -= 1; if (pending.current === 0) setSaving(false); }
  }
  const free = selling?.delivery.mode !== "fixed";
  function saveFee(raw: string) {
    // Free unticked but no price stored yet: say so, even if nothing was typed (the store still uses the Free rule).
    const missing = !free && !selling?.delivery.feeMinor;
    // Only a price the owner typed saves: tabbing past a greyed-out price while Free is ticked changes nothing.
    if (!feeTyped.current) { if (missing) setError("Enter the delivery price, or tick Free delivery."); return; }
    if (raw.trim() === "") { if (!free) setError("Enter the delivery price, or tick Free delivery."); return; }
    const feeMinor = tengeToMinor(raw);
    if (!feeMinor) { setError("Enter the delivery price in whole tenge, e.g. 3000."); return; }
    if (!free && feeMinor === selling?.delivery.feeMinor) { feeTyped.current = false; return; }
    // Kept until the save succeeds, so Enter or leaving the field again retries a failed save.
    void save({ action: "delivery", mode: "fixed", feeMinor }).then(saved => { if (saved) feeTyped.current = false; });
  }
  function changeFree(checked: boolean) {
    // The tick moves at once; a failed save puts the stored setting back.
    const before = selling;
    const optimistic = (delivery: Selling["delivery"]) => setSelling(current => current ? { ...current, delivery } : current);
    const revertOnFailure = (saved: boolean) => { if (!saved && before) setSelling(before); };
    if (checked) { optimistic({ mode: "free", feeMinor: null }); void save({ action: "delivery", mode: "free", feeMinor: null }).then(revertOnFailure); return; }
    const feeMinor = tengeToMinor(fee);
    if (feeMinor) { optimistic({ mode: "fixed", feeMinor }); void save({ action: "delivery", mode: "fixed", feeMinor }).then(revertOnFailure); return; }
    setError(fee.trim() ? "Enter the delivery price in whole tenge, e.g. 3000." : "Enter the delivery price, or tick Free delivery.");
    setSelling(current => current ? { ...current, delivery: { mode: "fixed", feeMinor: null } } : current);
    requestAnimationFrame(() => feeInput.current?.focus());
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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Truck className="h-5 w-5 text-black" aria-hidden />
        <label className="flex items-center gap-2 text-sm font-medium text-black">Delivery price (₸)
          <input ref={feeInput} aria-label="Delivery price in tenge" inputMode="numeric" disabled={!selling} value={fee} placeholder="3000"
            className={`${input} w-32 tabular-nums ${free ? "text-muted-foreground" : ""}`}
            onChange={event => { feeTyped.current = true; setFee(event.target.value); }} onBlur={event => saveFee(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); saveFee(event.currentTarget.value); } }} />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium text-black">
          <input type="checkbox" aria-label="Free delivery" className="h-4 w-4 accent-black" disabled={!selling} checked={free} onChange={event => changeFree(event.target.checked)} />
          Free delivery
        </label>
        {saving && <span className="text-xs text-muted-foreground">Saving…</span>}
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        {free
          ? "Free: delivery is free when the order reaches the minimum amount in Settings ▸ Delivery; below it the store delivery fee applies. Type a price to charge this product's own delivery instead."
          : `Charged ${fee ? fee + " ₸ " : ""}for each unit of this product, whatever the order total. Several such items in one cart add up; free items ride along. Tick Free delivery to use the store rule.`}
      </p>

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
