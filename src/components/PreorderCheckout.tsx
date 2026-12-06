"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { productPath } from "@/lib/catalog/product-url";
import { formatKzt } from "@/lib/account-client";
import { CartIcon } from "@/components/icons";
import { CheckoutPanel, OrderReceived, resumeCheckout } from "@/components/CheckoutPanel";
import { CartRequestError, createCartClient } from "@/lib/cart-client";
import type { PlacedOrder } from "@/lib/checkout-client";
import type { CartDTO } from "@/contracts/commerce";
import { INTL_LOCALE } from "@/i18n/config";
import { useAppLocale } from "@/i18n/useAppLocale";
import { almatyToday, weeksUntil } from "@/lib/preorder-eta";

// 0039 (owner 2026-12-06): the pre-order checkout. The shopper's pre-order cart holds exactly one product (set by the
// Pre-order button); only its quantity can change here. The regular cart is never read or changed on this page.
export function PreorderCheckout() {
  const t = useTranslations("Preorder");
  const locale = useAppLocale();
  const kzt = (value: Parameters<typeof formatKzt>[0]) => formatKzt(value, INTL_LOCALE[locale]);
  const client = useMemo(() => createCartClient((url, init) => fetch(url, { ...init, credentials: "same-origin" })), []);
  const [cart, setCart] = useState<CartDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);

  const refresh = useCallback(async () => {
    try {
      let current = await client.preorder.get();
      // Review 2026-12-06: a guest who signed in still holds the pre-order under the guest cookie; fold it into the
      // account first (the same merge the cart runs), then read the account's pre-order cart.
      if (current.pendingMerge) { await client.merge().catch(() => undefined); current = await client.preorder.get(); }
      setCart(current); setLoadError(null);
    }
    catch (failure) { setLoadError(failure instanceof Error ? failure.message : String(failure)); }
  }, [client]);

  useEffect(() => {
    let live = true;
    // A pre-order checkout whose response was lost is resent with its own key first (then the cart is re-read).
    void resumeCheckout("preorder").then(order => { if (live && order) setPlaced(order); }).catch(() => { /* kept for the next load */ })
      .finally(() => { if (live) void refresh(); });
    return () => { live = false; };
  }, [refresh]);

  const setQty = async (variantId: string, quantity: number) => {
    if (!cart || quantity < 1) return;
    setBusy(true); setError(null);
    try { setCart(await client.preorder.setQuantity(variantId, quantity, cart.version)); }
    catch (failure) {
      setError(failure instanceof CartRequestError || failure instanceof Error ? failure.message : String(failure));
      void refresh();
    } finally { setBusy(false); }
  };

  if (placed) return <OrderReceived order={placed} kind="preorder" />;
  if (!cart && loadError) return <div className="mx-auto max-w-[640px] px-4 py-24 text-center"><p role="alert" className="border border-garmin-error p-3 text-[14px] leading-[21px] text-garmin-error">{t("loadFailed", { error: loadError })}</p></div>;
  if (!cart) return <div className="mx-auto max-w-[640px] px-4 py-24 text-center text-black">{t("loading")}</div>;
  if (cart.lines.length === 0) {
    return (
      <div className="mx-auto max-w-[1200px] p-4 text-center">
        <h1 className="g-heading g-h1 my-4 text-black">{t("emptyHeading")}</h1>
        <p className="text-[16px] leading-[24px] text-black">{t("emptyBody")}</p>
        <div className="my-4 flex flex-wrap justify-center gap-2">
          <Link href="/c/wearables-smartwatches" className="g-btn g-btn--secondary">{t("startShopping")}</Link>
          <Link href="/cart" className="g-btn g-btn--secondary">{t("viewCart")}</Link>
        </div>
      </div>
    );
  }

  const line = cart.lines[0];
  // Stock may have arrived meanwhile: it is still bought here, on its own.
  const open = line.availability === "preorder" || line.availability === "available";
  const weeks = line.preorderEta ? weeksUntil(line.preorderEta, almatyToday()) : null;
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10">
      <h1 className="g-heading g-h1 m-0 text-black">{t("heading")}</h1>
      <p className="mt-2 text-[16px] leading-[24px] text-black">{t("intro")}</p>
      {error && <p role="alert" className="mt-4 border border-garmin-error p-3 text-[14px] leading-[21px] text-garmin-error">{error}</p>}
      {cart.notices.some(notice => notice.code === "price_changed") && <p role="status" data-preorder-price-changed className="mt-4 border border-garmin-control bg-muted p-3 text-[14px] leading-[21px] text-black">{t("priceChanged")}</p>}
      {!open && <p role="status" className="mt-4 border border-garmin-control bg-muted p-3 text-[14px] leading-[21px] text-black">{line.availability === "preorder_full" ? t("full") : t("unavailable")}</p>}
      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_420px] xl:grid-cols-[minmax(0,1fr)_460px]">
        <div>
          <div className="hidden grid-cols-[1fr_120px_140px] border-b border-garmin-control pb-3 text-[14px] font-bold text-black sm:grid">
            <span>{t("item")}</span>
            <span className="text-center">{t("quantity")}</span>
            <span className="text-right">{t("price")}</span>
          </div>
          <div data-preorder-checkout-line className="grid grid-cols-1 gap-4 border-b border-garmin-control py-6 sm:grid-cols-[1fr_120px_140px] sm:items-center">
            <div className="flex items-center gap-4">
              <div className="relative h-20 w-20 shrink-0">
                {line.image ? <Image src={line.image} alt={line.name} fill sizes="80px" className="object-contain mix-blend-multiply" />
                  : <div className="grid h-full place-items-center bg-muted text-garmin-text-muted"><CartIcon className="h-6 w-6" /></div>}
              </div>
              <div>
                {line.productKey ? <Link href={productPath(line.productCode || line.productKey, line.productCode ? line.sku : null)} className="g-heading g-h4 text-black hover:underline">{line.name}</Link>
                  : <span className="g-heading g-h4 text-black">{line.name}</span>}
                {line.variantName && <p className="text-[14px] leading-[21px] text-black">{line.variantName}</p>}
                {open && <p data-preorder-line suppressHydrationWarning className="text-[14px] leading-[21px] text-black">{weeks ? t("eta", weeks) : t("etaUnknown")}</p>}
              </div>
            </div>
            <div className="flex items-center justify-center">
              <div className="flex items-center border border-black">
                <button type="button" aria-label={t("decrease")} disabled={busy || line.quantity <= 1} onClick={() => void setQty(line.variantId, line.quantity - 1)} className="grid h-9 w-9 place-items-center text-lg text-black hover:bg-muted disabled:opacity-40">−</button>
                <span className="w-8 text-center text-[16px]">{line.quantity}</span>
                <button type="button" aria-label={t("increase")} disabled={busy || !open || line.quantity >= 99} onClick={() => void setQty(line.variantId, line.quantity + 1)} className="grid h-9 w-9 place-items-center text-lg text-black hover:bg-muted disabled:opacity-40">+</button>
              </div>
            </div>
            <div className="text-right text-[16px] leading-[24px]"><p className="font-bold text-black">{kzt(line.lineTotal)}</p></div>
          </div>
          <div className="mt-4"><Link href="/cart" className="text-[14px] text-garmin-blue underline hover:text-garmin-blue-hover">{t("viewCart")}</Link></div>
        </div>
        <CheckoutPanel cart={cart} kind="preorder" disabled={busy || !open} onPlaced={(order) => { setPlaced(order); void refresh(); }} onCartStale={refresh} />
      </div>
    </div>
  );
}
