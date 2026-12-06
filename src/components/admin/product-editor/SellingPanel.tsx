"use client";

// Owner 2026-12-04 (plan F2/F4/F5): how this product sells. Delivery: free (store rule) or a fixed fee per unit.
// 2026-12-05: the delivery price box is always shown (any product can carry a fee, e.g. heavy items) with a Free tick;
// `productId` is the editor's product key (its public key), resolved on the server.
// Per variant: pre-order at zero stock (with a limit) and request-only (Request button, no price, no cart).
// Saved on change through /api/admin/products/selling, outside the editor's versioned Save (like the serial setting).
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Truck } from "lucide-react";
import { VariantSellingCell } from "./VariantSellingCell";
import { useVariantSelling } from "./useVariantSelling";

interface VariantSelling { id: string; sku: string; name: string | null; status: string; preorderEnabled: boolean; preorderLimit: number | null; requestOnly: boolean; preorderOutstanding: number }
interface Selling { productId: string; delivery: { mode: "free" | "fixed"; feeMinor: string | null }; variants: VariantSelling[] }
const input = "h-9 border border-garmin-control bg-white px-2 text-sm font-normal focus:border-black focus:outline-none disabled:opacity-50";

/** Whole tenge typed by staff → minor units string; null when empty or not a positive whole number. */
function tengeToMinor(raw: string): string | null {
  const digits = raw.replace(/[\s ,]/g, "");
  return /^[1-9][0-9]{0,9}$/.test(digits) ? digits + "00" : null;
}
const minorToTenge = (minor: string | null) => minor ? minor.replace(/00$/, "") : "";

export function SellingPanel({ productId, simple = false, refresh }: { productId: string | undefined; simple?: boolean; refresh?: unknown }) {
  const t = useTranslations("products");
  const tc = useTranslations("common");
  const [selling, setSelling] = useState<Selling | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fee, setFee] = useState("");
  const valid = !!productId && productId.trim().length > 0;
  const feeInput = useRef<HTMLInputElement>(null);
  const feeTyped = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);
  const variantSelling = useVariantSelling(simple ? productId : undefined, refresh);
  const single = simple ? [...variantSelling.bySku.values()][0] : undefined;

  useEffect(() => {
    if (!valid) return;
    let live = true;
    fetch(`/api/admin/products/selling?productId=${encodeURIComponent(productId!)}`, { cache: "no-store" })
      .then(async response => { const body = await response.json(); if (!live) return; if (response.ok) { setSelling(body as Selling); setFee(minorToTenge((body as Selling).delivery.feeMinor)); } else setError(body?.error?.message ?? t("selling.panel.loadFailed")); })
      .catch(() => { if (live) setError(t("selling.panel.loadFailed")); });
    return () => { live = false; };
  }, [productId, valid, t]);
  if (!valid) return (
    <div className="flex flex-wrap items-center gap-3 border border-garmin-control bg-[#fafafa] px-4 py-3 text-sm" aria-label={t("selling.panel.region")}>
      <Truck className="h-5 w-5 text-black" aria-hidden />
      <span className="font-medium text-black">{t("selling.panel.deliveryPrice")}</span>
      <input aria-label={t("selling.panel.deliveryPriceAria")} disabled placeholder="3000" className={`${input} w-32`} />
      <span className="text-xs text-muted-foreground">{t("selling.panel.saveFirst")}</span>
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
      setError(body?.error?.message ?? t("selling.couldNotSave"));
      return false;
    } catch { setError(t("selling.couldNotSave")); return false; }
    finally { pending.current -= 1; if (pending.current === 0) setSaving(false); }
  }
  const free = selling?.delivery.mode !== "fixed";
  function saveFee(raw: string) {
    // Free unticked but no price stored yet: say so, even if nothing was typed (the store still uses the Free rule).
    const missing = !free && !selling?.delivery.feeMinor;
    // Only a price the owner typed saves: tabbing past a greyed-out price while Free is ticked changes nothing.
    if (!feeTyped.current) { if (missing) setError(t("selling.panel.enterPrice")); return; }
    if (raw.trim() === "") { if (!free) setError(t("selling.panel.enterPrice")); return; }
    const feeMinor = tengeToMinor(raw);
    if (!feeMinor) { setError(t("selling.panel.wholeTenge")); return; }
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
    setError(fee.trim() ? t("selling.panel.wholeTenge") : t("selling.panel.enterPrice"));
    setSelling(current => current ? { ...current, delivery: { mode: "fixed", feeMinor: null } } : current);
    requestAnimationFrame(() => feeInput.current?.focus());
  }
  return (
    <div className="space-y-4 border border-garmin-control bg-[#fafafa] px-4 py-3" aria-label={t("selling.panel.region")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Truck className="h-5 w-5 text-black" aria-hidden />
        <label className="flex items-center gap-2 text-sm font-medium text-black">{t("selling.panel.deliveryPrice")}
          <input ref={feeInput} aria-label={t("selling.panel.deliveryPriceAria")} inputMode="numeric" disabled={!selling} value={fee} placeholder="3000"
            className={`${input} w-32 tabular-nums ${free ? "text-muted-foreground" : ""}`}
            onChange={event => { feeTyped.current = true; setFee(event.target.value); }} onBlur={event => saveFee(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); saveFee(event.currentTarget.value); } }} />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium text-black">
          <input type="checkbox" aria-label={t("selling.panel.freeDelivery")} className="h-4 w-4 accent-black" disabled={!selling} checked={free} onChange={event => changeFree(event.target.checked)} />
          {t("selling.panel.freeDelivery")}
        </label>
        {saving && <span className="text-xs text-muted-foreground">{tc("actions.saving")}</span>}
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        {free
          ? t("selling.panel.freeHelp")
          : t("selling.panel.chargedHelp", { fee: fee || "none" })}
      </p>

      {/* Owner 2026-12-06: pre-order (with ETA) and request-only moved into the Variants table rows. A product sold
          as one item has no rows there, so its single variant keeps them here. */}
      {simple ? (
        <div className="border-t border-[#e5e5e5] pt-3">
          <p className="mb-2 text-sm font-medium text-black">{t("selling.panel.preorderAndRequest")}</p>
          <VariantSellingCell name={t("selling.panel.thisProduct")} row={single} api={variantSelling} />
        </div>
      ) : (
        <p className="border-t border-[#e5e5e5] pt-3 text-xs text-muted-foreground">{t.rich("selling.panel.perVariant", { b: (chunks) => <strong className="font-medium text-black">{chunks}</strong> })}</p>
      )}
      <p className="text-xs text-muted-foreground">{t("selling.panel.explain")}</p>
      {error && <span role="alert" className="text-xs text-garmin-error">{error}</span>}
    </div>
  );
}
