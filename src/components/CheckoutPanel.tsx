"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useApiErrorText } from "@/lib/use-api-error";
import { Link } from "@/i18n/navigation";
import { INTL_LOCALE, type Locale } from "@/i18n/config";
import { useAppLocale } from "@/i18n/useAppLocale";
import type { CartDTO, CartLineDTO, CheckoutQuoteDTO, CheckoutStatusDTO, DeliveryAddressSelection, SavedAddressDTO } from "@/contracts/commerce";
import { gaPriceFromMinor, toGaItem, track, trackPurchaseOnce, type GaItem } from "@/lib/analytics/events";
import { countryName, createAccountClient, formatKzt } from "@/lib/account-client";
import {
  beginCheckout, cardPaymentUrl, checkoutRecovery, createCheckoutClient, createCheckoutStorage, forgetCheckoutKey, kindStorage, pollOrderStatus, rememberOrder, resumePendingCheckout,
  retryOrderPayment, returnedOrder, settleCheckoutKey, couponErrorKey, pickBetterQuote, quoteSavingsMinor,
  type CheckoutKind, type PlacedOrder,
} from "@/lib/checkout-client";
import { CartRequestError } from "@/lib/cart-client";
import {
  CHECKOUT_COUNTRY, NEW_ADDRESS, PICKUP, checkoutProblems, checkoutRegionCode, defaultDeliveryChoice, deliveryPayload, isDeliverable, normalizePhone,
  type DeliveryChoice,
} from "@/lib/checkout-address";
import { kzRegionLabel } from "@/lib/kz-regions";
import { AddressForm, type AddressFormValue } from "@/components/address/AddressForm";
import { DemoDot } from "@/components/DemoDot";
import { pickupMapUrl, pickupText, type PickupLocation } from "@/lib/pickup";
import { almatyToday, weeksUntil } from "@/lib/preorder-eta";

/** Task 5.2: a cart line as a GA4 item at the given KZT minor unit price (item_id = SKU, item_group_id = product code). */
const gaLineItem = (line: CartLineDTO, unitMinor: string, quantity: number): GaItem =>
  toGaItem({ productCode: line.productCode || line.productKey, name: line.name, sku: line.sku, variantName: line.variantName, priceMajor: gaPriceFromMinor(unitMinor), quantity });

// Task 14A checkout. The server prices the quote and places the order; this panel only collects
// the delivery contact (D06: name, phone, address; email optional), shows the server's KZT quote
// and submits it once with an idempotency key kept for retries. The method is the one the server offers
// (the quote's paymentMethod, else the cart's): "sandbox" while the store runs demo purchases (D03a: no real
// payment is taken; the server marks the order paid in its sandbox environment and the receipt shows
// "Paid (Demo)" from the server status); otherwise "manual" (O07: the order awaits payment, the receipt shows
// the KZT total and the staff-edited instructions, and staff confirm the payment) or, while the "Demo
// checkout" setting is on, "demo" (Task 3.3: "Pay (demo)", captured by the server as a demo payment,
// labelled DEMO). The browser never decides that an order is paid.
//
// M8.5 delivery step: Kazakhstan only. A signed-in customer chooses a saved address (sent as
// {kind:"saved"}, its recipient and phone come with it) or a new one typed in the map-assisted
// AddressForm (sent as {kind:"inline"}), optionally saved to the address book first. Guests type one.

const sessionStore = createCheckoutStorage(() => sessionStorage);
const sameOrigin = (url: string, init?: RequestInit) => fetch(url, { ...init, credentials: "same-origin" });
// 0039: the pre-order page checks out the pre-order cart, with its own pending checkout key.
const browserClient = (kind: CheckoutKind = "cart") => createCheckoutClient(sameOrigin, kind);
const useClient = (kind: CheckoutKind = "cart") => useMemo(() => browserClient(kind), [kind]);

/** On page load: resends a checkout whose response was lost (same key), returning its order if one exists (review I1). */
export function resumeCheckout(kind: CheckoutKind = "cart"): Promise<PlacedOrder | null> { return resumePendingCheckout(browserClient(kind), kindStorage(sessionStore, kind)); }
/** Back from the card payment page (/cart?order=<id>): the order this tab placed, so its receipt shows. */
export function returnedFromPayment(kind: CheckoutKind = "cart"): PlacedOrder | null { return returnedOrder(kindStorage(sessionStore, kind), window.location.search); }
// Forms.spec.md inputs (Task 5a.2 .g-input): 1px #D9D9D9, black border on focus.
const input = "g-input mb-0";
const sectionTitle = "text-[14px] font-bold leading-[21px] text-black";

type Field = "name" | "phone" | "email" | "coupon";
type Account = { status: "loading" } | { status: "guest" } | { status: "signed-in"; addresses: SavedAddressDTO[] };
const EMPTY_ADDRESS: AddressFormValue = { label: "Delivery", recipientName: "", phone: "", countryCode: CHECKOUT_COUNTRY, region: "", city: "", line1: "", line2: "", postalCode: "", lat: null, lng: null, geoPrecision: null };

function savedAddressLines(address: SavedAddressDTO, language: Locale): string[] {
  const place = [address.city, kzRegionLabel(address.region, language), address.postalCode].filter((part, index, parts) => Boolean(part) && parts.indexOf(part) === index).join(", ");
  return [[address.line1, address.line2].filter(Boolean).join(", "), place, isDeliverable(address) ? "" : countryName(address.countryCode, language), `${address.recipientName} · ${address.phone}`].filter(Boolean);
}

export function CheckoutPanel({ cart, disabled, onPlaced, onCartStale, kind = "cart" }: { cart: CartDTO; disabled: boolean; onPlaced: (order: PlacedOrder) => unknown; onCartStale?: () => unknown; kind?: CheckoutKind }) {
  const session = useMemo(() => kindStorage(sessionStore, kind), [kind]);
  const t = useTranslations("Checkout");
  const message = useApiErrorText();
  const locale = useAppLocale();
  const kzt = (value: Parameters<typeof formatKzt>[0]) => formatKzt(value, INTL_LOCALE[locale]);
  // COUPON_NOT_BETTER carries both savings (tiyn); other promo-code refusals have no values.
  const couponErrorValues = (failure: CartRequestError) => ({
    current: kzt({ amountMinor: failure.details?.currentDiscountMinor ?? "0", currency: "KZT" }),
    offered: kzt({ amountMinor: failure.details?.codeDiscountMinor ?? "0", currency: "KZT" }),
  });
  const client = useClient(kind);
  const account = useMemo(() => createAccountClient(sameOrigin), []);
  // Hook order matters to the component tests: contact form, quote, busy, error, retry, then the delivery step.
  const [form, setForm] = useState<Record<Field, string>>({ name: "", phone: "", email: "", coupon: "" });
  const [quote, setQuote] = useState<CheckoutQuoteDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(false);
  const [who, setWho] = useState<Account>({ status: "loading" });
  const [choice, setChoice] = useState<DeliveryChoice>(NEW_ADDRESS);
  const [address, setAddress] = useState<AddressFormValue>(EMPTY_ADDRESS);
  const [saveNew, setSaveNew] = useState(false);
  // 0033 (owner 2026-11-26): the pickup store (Settings ▸ Store pickup); null until loaded or when switched off.
  const [store, setStore] = useState<PickupLocation | null>(null);
  // A quote is for one cart revision; any cart change needs a new one.
  const current = quote && quote.cartVersion === cart.version ? quote : null;
  const addresses = who.status === "signed-in" ? who.addresses : [];
  const typing = choice === NEW_ADDRESS;
  const pickingUp = choice === PICKUP && store !== null;
  const offersPickup = store !== null;
  const locked = busy || disabled;
  // The server offers exactly one method (sandbox while demo purchases run, else demo or manual by the setting).
  const method = current?.paymentMethod ?? cart.paymentMethods[0] ?? "manual";
  const demo = method === "demo";
  const sandbox = method === "sandbox";

  // Signed-in customers get their saved addresses (primary preselected) and their name and phone prefilled.
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const signedIn = await account.session();
        if (!signedIn.user || signedIn.staff) { if (live) setWho({ status: "guest" }); return; }
        const [page, profile] = await Promise.all([account.addresses(), account.profile().catch(() => null)]);
        if (!live) return;
        setWho({ status: "signed-in", addresses: page.items });
        setChoice(defaultDeliveryChoice(page.items));
        if (profile) setForm(previous => ({ ...previous, name: previous.name || profile.name, phone: previous.phone || profile.phone || "", email: previous.email || profile.email || "" }));
      } catch { if (live) setWho({ status: "guest" }); }
    })();
    return () => { live = false; };
  }, [account]);

  useEffect(() => {
    let live = true;
    void fetch("/api/store/pickup", { credentials: "same-origin" })
      .then(response => response.ok ? response.json() as Promise<PickupLocation | { enabled: false }> : null)
      .then(value => { if (live && value && value.enabled && "address" in value) setStore(value); })
      .catch(() => { /* without the store, checkout offers delivery only */ });
    return () => { live = false; };
  }, []);

  const edit = (field: Field, value: string) => { setForm(previous => ({ ...previous, [field]: value })); setQuote(null); };
  const choose = (next: DeliveryChoice) => { setChoice(next); setQuote(null); setError(null); };
  const contact = { name: form.name, phone: form.phone, email: form.email };

  // Task 5.2: GA4 begin_checkout, once per visit, when the shopper first works in the checkout form (the panel
  // sits beside the cart, so showing it is not yet a checkout): the sold cart lines and the cart subtotal.
  const checkoutStarted = useRef(false);
  // 0034 (owner 2026-11-27): the promo code last applied to a quote. A new code replaces it only when the order gets
  // cheaper; a refused code falls back to it.
  const appliedCoupon = useRef<string | null>(null);
  const startCheckout = () => {
    if (checkoutStarted.current) return;
    checkoutStarted.current = true;
    const items = cart.lines.flatMap(line => line.unitPrice ? [gaLineItem(line, line.unitPrice.amountMinor, line.quantity)] : []);
    track("begin_checkout", { currency: "KZT", value: gaPriceFromMinor(cart.subtotal.amountMinor), items });
  };

  async function review() {
    const problems = checkoutProblems(contact, choice, addresses, address);
    if (problems.length) { setQuote(null); setRetry(false); setError(problems.join(". ") + "."); return; }
    setBusy(true); setError(null); setRetry(false);
    try {
      let delivery: DeliveryAddressSelection = deliveryPayload(contact, choice, addresses, address);
      if (typing && saveNew && who.status === "signed-in" && delivery.kind === "inline") {
        // Saved first, then quoted as that saved address so the order links to it.
        let saved: SavedAddressDTO;
        try {
          saved = await account.saveAddress({ ...delivery.address, label: address.label.trim() || "Delivery", region: checkoutRegionCode(address), lat: address.lat ?? null, lng: address.lng ?? null, geoPrecision: address.geoPrecision ?? null, isPrimary: false });
        } catch (failure) { setQuote(null); setError(t("addressSaveFailed", { error: message(failure, t("failed")) })); return; }
        setWho({ status: "signed-in", addresses: [...addresses, saved] });
        setChoice(saved.id); setSaveNew(false);
        delivery = { kind: "saved", addressId: saved.id, version: saved.version };
      }
      const coupon = form.coupon.trim(), previousCoupon = appliedCoupon.current;
      const ask = (code: string | null) => client.quote({ cartVersion: cart.version, displayCurrency: "KZT", delivery, ...(code ? { couponCode: code } : {}) });
      const switching = Boolean(coupon && previousCoupon && previousCoupon.toLowerCase() !== coupon.toLowerCase());
      let next: CheckoutQuoteDTO;
      try { next = await ask(coupon || null); }
      catch (failure) {
        const key = couponErrorKey(failure);
        if (!key) throw failure;
        const reason = t(key, couponErrorValues(failure as CartRequestError));
        // A refused code never costs the customer the code they already had.
        if (switching) { setQuote(await ask(previousCoupon)); setForm(f => ({ ...f, coupon: previousCoupon as string })); setError(reason); return; }
        appliedCoupon.current = null; setQuote(null); setError(reason); return;
      }
      if (switching) {
        const previous = await ask(previousCoupon).catch(() => null);
        if (previous && pickBetterQuote(previous, next) === "current") {
          setQuote(previous); setForm(f => ({ ...f, coupon: previousCoupon as string }));
          setError(t("codeNotBetter", { code: coupon.toUpperCase(), current: kzt({ amountMinor: quoteSavingsMinor(previous), currency: "KZT" }), offered: kzt({ amountMinor: quoteSavingsMinor(next), currency: "KZT" }) }));
          return;
        }
      }
      appliedCoupon.current = coupon || null;
      setQuote(next);
    } catch (failure) {
      setQuote(null);
      // Pickup was switched off meanwhile: drop the option and fall back to an address.
      if (failure instanceof CartRequestError && failure.code === "PICKUP_UNAVAILABLE") { setStore(null); setChoice(addresses.length ? defaultDeliveryChoice(addresses) : NEW_ADDRESS); setError(t("pickup.unavailable")); }
      else setError(message(failure, t("failed")));
    } finally { setBusy(false); }
  }

  async function place() {
    if (!current) return;
    setBusy(true); setError(null);
    const email = form.email.trim();
    try {
      // Owner 2026-12-06: email is required at checkout (prefilled from the signed-in profile).
      if (!email) { setError(t("emailRequired")); return; }
      const command = { quoteId: current.id, cartVersion: current.cartVersion, paymentMethod: method, contactEmail: email };
      const result = await client.placeOrder(command, beginCheckout(session, command));
      // A demo order whose capture failed keeps its key for the receipt's "Try again" (Task 3.3).
      settleCheckoutKey(session, result);
      const preorderLines = cart.lines.filter(line => line.availability === "preorder");
      const etas = preorderLines.flatMap(line => line.preorderEta ? [line.preorderEta] : []).sort();
      const placed: PlacedOrder = { orderId: result.orderId, orderNumber: result.orderNumber, statusToken: result.statusToken, ...(preorderLines.length ? { preorder: { eta: etas.length === preorderLines.length ? etas[etas.length - 1] : null } } : {}) };
      rememberOrder(session, placed);
      // Task 5.2: GA4 purchase with the server's quote (prices, totals), once per order number (a retried or
      // replayed checkout returns the same order and sends nothing more).
      // The order is placed: nothing here may turn that into a checkout error.
      try {
        const cartLine = new Map(cart.lines.map(line => [line.variantId, line]));
        trackPurchaseOnce(result.orderNumber, {
          currency: "KZT", value: gaPriceFromMinor(current.total.amountMinor), shipping: gaPriceFromMinor(current.shipping.amountMinor), tax: gaPriceFromMinor(current.tax.amountMinor),
          ...(current.coupon ? { coupon: current.coupon.code } : {}),
          items: current.lines.flatMap(quoted => { const line = cartLine.get(quoted.variantId); return line ? [gaLineItem(line, quoted.unitPrice.amountMinor, quoted.quantity)] : []; }),
        });
      } catch { /* analytics only */ }
      setRetry(false);
      onPlaced(placed);
      // Owner 2026-12-15: a card order goes straight to the secure payment page; the receipt shows meanwhile.
      const payAt = cardPaymentUrl(result.paymentRedirectUrl);
      if (payAt) window.location.assign(payAt);
    } catch (failure) {
      const next = checkoutRecovery(failure);
      // Task 3.3: demo checkout was switched while this page was open. Re-read the cart so the offered
      // method (and the button) is current; the server message is English, so show ours by its code.
      // PAYMENT_UNAVAILABLE (store switched between demo and live) carries English "Demo purchases…" text: customers
      // never read "demo" (owner 2026-11-22), so it gets the same neutral line.
      if (failure instanceof CartRequestError && (failure.code === "PAYMENT_METHOD_UNAVAILABLE" || failure.code === "PAYMENT_UNAVAILABLE")) { forgetCheckoutKey(session); setQuote(null); setRetry(false); setError(t("methodChanged")); void onCartStale?.(); }
      else if (next === "retry") { setRetry(true); setError(t("retryNotice")); }
      else if (failure instanceof CartRequestError && failure.code === "PICKUP_UNAVAILABLE") { forgetCheckoutKey(session); setQuote(null); setRetry(false); setStore(null); setChoice(addresses.length ? defaultDeliveryChoice(addresses) : NEW_ADDRESS); setError(t("pickup.unavailable")); }
      else if (next === "requote") {
        // Promo-code refusals get the shopper's language (the server text is English); the applied code is dropped.
        const key = couponErrorKey(failure);
        if (key) appliedCoupon.current = null;
        forgetCheckoutKey(session); setQuote(null); setRetry(false);
        setError(t("requote", { error: key ? t(key, couponErrorValues(failure as CartRequestError)) : message(failure, t("failed")) }));
      }
      else { setRetry(false); setError(message(failure, t("failed"))); }
    } finally { setBusy(false); }
  }

  const contactFields = (
    <div className="space-y-3">
      {(typing || pickingUp) && (
        <>
          <label className="g-label text-black">
            {pickingUp ? t("fields.pickupName") : t("fields.recipientName")}
            <input name="name" value={form.name} autoComplete="name" required maxLength={200} disabled={locked} onChange={event => edit("name", event.target.value)} className={input} />
          </label>
          <label className="g-label text-black">
            {t("fields.phone")}
            <input name="phone" type="tel" value={form.phone} placeholder="+77011234567" autoComplete="tel" required inputMode="tel" disabled={locked} onChange={event => edit("phone", event.target.value)}
              onBlur={event => { const next = normalizePhone(event.target.value); if (next !== form.phone) edit("phone", next); }} className={input} />
          </label>
        </>
      )}
      <label className="g-label text-black">
        {t("fields.email")}
        <input name="email" type="email" value={form.email} autoComplete="email" required maxLength={254} disabled={locked} onChange={event => edit("email", event.target.value)} className={input} />
      </label>
    </div>
  );

  return (
    <aside className="h-fit min-w-0 border border-garmin-control p-4 sm:p-6">
      <h2 className="g-heading g-h4 m-0 text-black">{t("title")}</h2>
      <dl className="mt-4 space-y-3 text-[16px] leading-[24px]">
        <div className="flex justify-between"><dt className="font-medium text-black">{t("subtotal")}</dt><dd className="text-black">{kzt(cart.subtotal)}</dd></div>
      </dl>
      <form className="mt-4 space-y-5" noValidate onFocusCapture={startCheckout} onSubmit={event => { event.preventDefault(); startCheckout(); void review(); }}>
        <fieldset className="min-w-0 space-y-3">
          <legend className={sectionTitle}>{t("deliveryLegend")}</legend>
          {who.status === "loading" ? (
            <p className="text-[14px] leading-[21px] text-black" aria-live="polite">{t("loadingDelivery")}</p>
          ) : (
            <>
              {(addresses.length > 0 || offersPickup) && (
                <div role="radiogroup" aria-label={t("deliveryAddress")} className="space-y-2">
                  {addresses.map(saved => {
                    const ships = isDeliverable(saved), selected = choice === saved.id;
                    return (
                      <label key={saved.id} className={`flex gap-3 border-2 p-3 text-[14px] leading-[21px] ${selected ? "border-black" : "border-garmin-option"} ${ships ? "cursor-pointer" : "cursor-not-allowed bg-muted text-garmin-text-muted"}`}>
                        <input type="radio" name="delivery-address" value={saved.id} checked={selected} disabled={!ships || locked} onChange={() => choose(saved.id)} className="mt-1 shrink-0 accent-black" />
                        <span className="min-w-0 break-words">
                          <span className="block font-bold text-black">{saved.label}{saved.isPrimary && <span className="ml-2 text-[12px] font-normal uppercase">{t("primary")}</span>}</span>
                          {savedAddressLines(saved, locale).map(line => <span key={line} className="block">{line}</span>)}
                          {!ships && <span className="mt-1 block text-[14px] text-black">{t("editToShip")} <Link href="/account" className="underline">{t("openAccount")}</Link></span>}
                        </span>
                      </label>
                    );
                  })}
                  {store && (
                    <label className={`flex cursor-pointer gap-3 border-2 p-3 text-[14px] leading-[21px] ${pickingUp ? "border-black" : "border-garmin-option"}`}>
                      <input type="radio" name="delivery-address" value={PICKUP} checked={pickingUp} disabled={locked} onChange={() => choose(PICKUP)} className="mt-1 shrink-0 accent-black" />
                      <span className="min-w-0 break-words">
                        <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-bold text-black">{t("pickup.title")}</span><span className="text-[13px] text-black">{t("pickup.free")}</span></span>
                        <span className="block">{pickupText(store.name, locale)} · {pickupText(store.address, locale)}</span>
                        <span className="block text-garmin-text-muted">{pickupText(store.hours, locale)}</span>
                      </span>
                    </label>
                  )}
                  <label className={`flex cursor-pointer gap-3 border-2 p-3 text-[14px] leading-[21px] ${typing ? "border-black" : "border-garmin-option"}`}>
                    <input type="radio" name="delivery-address" value={NEW_ADDRESS} checked={typing} disabled={locked} onChange={() => choose(NEW_ADDRESS)} className="mt-1 shrink-0 accent-black" />
                    <span className="font-bold text-black">{addresses.length > 0 ? t("newAddress") : t("deliverToAddress")}</span>
                  </label>
                </div>
              )}
              {typing && (
                <>
                  {contactFields}
                  <AddressForm idPrefix="checkout-address" value={address} onChange={next => { setAddress(next); setQuote(null); }} showLabel={false} showContact={false} disabled={locked} />
                  {who.status === "signed-in" && (
                    <label className="flex items-center gap-2 text-[14px] leading-[21px] text-black">
                      <input type="checkbox" name="saveAddress" checked={saveNew} disabled={locked} onChange={event => setSaveNew(event.target.checked)} className="accent-black" />
                      {t("saveToAddresses")}
                    </label>
                  )}
                </>
              )}
              {pickingUp && store && (
                <div className="border border-garmin-control bg-muted p-3 text-[14px] leading-[21px] text-black" data-pickup-store>
                  <p className="font-bold">{pickupText(store.name, locale)}</p>
                  <p>{pickupText(store.address, locale)}</p>
                  <p>{t("pickup.hours", { hours: pickupText(store.hours, locale) })}</p>
                  {store.phone && <p>{t("pickup.phone", { phone: store.phone })}</p>}
                  <a href={pickupMapUrl(store)} target="_blank" rel="noreferrer" className="mt-1 inline-block text-garmin-blue underline">{t("pickup.map")}</a>
                  <p className="mt-2 text-[13px] text-garmin-text-muted">{t("pickup.note")}</p>
                </div>
              )}
              {!typing && contactFields}
            </>
          )}
        </fieldset>
        <label className="g-label text-black">
          {t("fields.coupon")}
          <input name="coupon" value={form.coupon} autoComplete="off" maxLength={64} disabled={locked} onChange={event => edit("coupon", event.target.value)} className={input} />
        </label>
        <button type="submit" disabled={locked || who.status === "loading"} className="g-btn g-btn--lg g-btn--black mt-2 w-full">{t("review")}</button>
      </form>
      {disabled && <p className="mt-3 text-[14px] leading-[21px] text-black">{t("resolveNotices")}</p>}
      {error && <p role="alert" className="mt-3 border border-garmin-error p-3 text-[14px] leading-[21px] text-garmin-error">{error}</p>}
      {current && (
        <div className="mt-5 border-t border-garmin-control pt-4">
          <dl className="space-y-2 text-[16px] leading-[24px]">
            {/* Plan 2026-11-27 T5.3: campaign savings are inside the quote's unit prices; the subtotal shown before the
                discount lines adds them back so the column adds up to the total (display only). */}
            <div className="flex justify-between"><dt className="font-medium text-black">{t("subtotal")}</dt><dd>{kzt({ ...current.subtotal, amountMinor: (current.campaigns ?? []).reduce((sum, c) => sum + BigInt(c.amount.amountMinor), BigInt(current.subtotal.amountMinor)).toString() })}</dd></div>
            {(current.campaigns ?? []).map(c => <div key={c.code} className="flex justify-between"><dt className="font-medium text-black">{t("campaignDiscount", { code: c.code })}</dt><dd>−{kzt(c.amount)}</dd></div>)}
            {current.discount.amountMinor !== "0" && <div className="flex justify-between"><dt className="font-medium text-black">{t("discount")}{current.coupon ? ` (${current.coupon.code})` : ""}</dt><dd>−{kzt(current.discount)}</dd></div>}
            <div className="flex justify-between"><dt className="font-medium text-black">{t("shipping")}</dt><dd>{kzt(current.shipping)}</dd></div>
            <div className="flex justify-between"><dt className="font-medium text-black">{t("tax")}</dt><dd>{kzt(current.tax)}</dd></div>
            <div className="flex justify-between border-t border-garmin-control pt-2 font-bold"><dt>{t("total")}</dt><dd>{kzt(current.total)}</dd></div>
          </dl>
          {sandbox ? (
            <div role="note" className="mt-3 border border-garmin-control bg-muted p-3 text-[14px] leading-[21px] text-black">
              <p className="font-bold">{t("sandboxNoticeTitle")}</p>
              <p className="mt-1">{t("sandboxNoticeBody", { time: new Date(current.expiresAt).toLocaleTimeString(INTL_LOCALE[locale]) })}</p>
            </div>
          ) : !demo && <p className="mt-3 text-[14px] leading-[21px] text-black">{t("paymentNotice", { time: new Date(current.expiresAt).toLocaleTimeString(INTL_LOCALE[locale]) })}</p>}
          <button type="button" disabled={busy || disabled} onClick={() => { void place(); }} className="g-btn g-btn--lg g-btn--primary mt-4 w-full">
            {retry ? t("retry") : sandbox ? t("placeDemo") : demo ? t("payDemo") : t("place")}
          </button>
          {demo && <p className="mt-2 text-[14px] leading-[21px] text-black">{t("demoNote")}</p>}
        </div>
      )}
    </aside>
  );
}

/** Order statuses with a `Checkout.status.*` message. */
const STATUS_KEYS = new Set(["pending_payment", "confirmed", "cancel_requested", "cancelled", "closed"]);

/** The receipt after checkout. It polls the server status; the browser never decides an order is paid. */
export function OrderReceived({ order, kind = "cart" }: { order: PlacedOrder; kind?: CheckoutKind }) {
  const session = useMemo(() => kindStorage(sessionStore, kind), [kind]);
  const t = useTranslations("Checkout");
  const message = useApiErrorText();
  const locale = useAppLocale();
  const kzt = (value: Parameters<typeof formatKzt>[0]) => formatKzt(value, INTL_LOCALE[locale]);
  const client = useClient(kind);
  const [status, setStatus] = useState<CheckoutStatusDTO | null>(null);
  const [reads, setReads] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const preorderWeeks = order.preorder?.eta ? weeksUntil(order.preorder.eta, almatyToday()) : null;
  useEffect(() => {
    const signal = { aborted: false };
    void pollOrderStatus(client, order, { signal, onUpdate: next => { if (!signal.aborted) setStatus(next); } }).catch(() => { /* the receipt stays; status is retried on reload */ });
    return () => { signal.aborted = true; };
  }, [client, order, reads]);
  const demo = status?.paymentMode === "demo";
  // D03a: a sandbox (demo purchase) order; "Paid (Demo)" only once the server reports its sandbox capture.
  const sandbox = status?.paymentMode === "sandbox" ? status : null;
  const sandboxPaid = sandbox?.paymentStatus === "paid";
  // Task 3.2/3.3: a demo order still awaiting payment means its demo capture failed after checkout.
  const unpaidDemo = demo && status?.status === "pending_payment";
  // "Try again" resends the same checkout with the same idempotency key: the server replays this order
  // and captures it once. The browser still only shows what the server status says.
  async function tryAgain() {
    setRetrying(true); setRetryError(null);
    try {
      if (!(await retryOrderPayment(client, session, order.orderId))) setRetryError(t("tryAgainFailed"));
    } catch { setRetryError(t("tryAgainFailed")); }
    finally { setRetrying(false); setReads(count => count + 1); }
  }
  const statusText = status
    ? status.status === "confirmed" && status.paymentStatus === "paid" ? (sandbox ? t("paidDemo") : t("paid")) : STATUS_KEYS.has(status.status) ? t(`status.${status.status}`) : status.status
    : t("status.pending_payment");
  return (
    <div className="mx-auto max-w-[640px] px-4 py-24 text-center">
      {(demo || sandbox) && <DemoDot label={t("demoBadge")} className="mb-4 h-2.5 w-2.5" />}
      <h1 className="g-heading g-h2 m-0 text-black">{t("received", { number: order.orderNumber })}</h1>
      {order.preorder && <p data-preorder-note suppressHydrationWarning className="mt-4 text-[16px] leading-[24px] text-black">{preorderWeeks ? t("preorderReceived", preorderWeeks) : t("preorderReceivedSoon")}</p>}
      <p className="mt-4 text-[16px] leading-[24px] text-black">{t("statusLine", { status: statusText })}{status ? ` · ${t("totalLine", { total: kzt(status.total) })}` : ""}</p>
      {status?.paymentMethod === "freedompay" && status.status === "pending_payment" && (
        <div data-card-payment className="mx-auto mt-6 max-w-[520px] border border-garmin-control p-4 text-left">
          <h2 className="text-[16px] font-bold leading-[24px] text-black">{t("card.title")}</h2>
          <p className="mt-1 text-[14px] leading-[21px] text-black">{t(status.paymentStatus === "pending" ? "card.confirming" : status.paymentRedirectUrl ? "card.ready" : "card.preparing")}</p>
          {cardPaymentUrl(status.paymentRedirectUrl) && <a href={cardPaymentUrl(status.paymentRedirectUrl) ?? undefined} className="g-btn g-btn--black mt-3">{t("card.pay")}</a>}
          {status.payBy && <p className="mt-2 text-[14px] leading-[21px] text-black">{t("heldUntil", { time: new Date(status.payBy).toLocaleString(INTL_LOCALE[locale]) })}</p>}
          <p className="mt-2 text-[14px] leading-[21px] text-black">{t("card.secure")}</p>
        </div>
      )}
      {status?.paymentMethod === "manual" && status.status === "pending_payment" && (
        <div className="mx-auto mt-6 max-w-[520px] border border-garmin-control p-4 text-left">
          <h2 className="text-[16px] font-bold leading-[24px] text-black">{t("howToPay")}</h2>
          <p className="mt-1 text-[14px] leading-[21px] text-black">{t("payLine", { total: kzt(status.total), number: order.orderNumber })}</p>
          {status.paymentInstructions
            ? <p className="mt-2 whitespace-pre-line text-[14px] leading-[21px] text-black">{status.paymentInstructions}</p>
            : <p className="mt-2 text-[14px] leading-[21px] text-black">{t("contactLater")}</p>}
          {status.payBy && <p className="mt-2 text-[14px] leading-[21px] text-black">{t("heldUntil", { time: new Date(status.payBy).toLocaleString(INTL_LOCALE[locale]) })}</p>}
          <p className="mt-2 text-[14px] leading-[21px] text-black">{t("notPaidUntilConfirmed")}</p>
        </div>
      )}
      {unpaidDemo && (
        <div role="alert" className="mx-auto mt-6 max-w-[520px] border border-garmin-error p-4 text-left">
          <h2 className="text-[16px] font-bold leading-[24px] text-garmin-error">{t("paymentNotCompleted")}</h2>
          <p className="mt-1 text-[14px] leading-[21px] text-black">{t("paymentNotCompletedBody")}</p>
          {retryError && <p className="mt-2 text-[14px] leading-[21px] text-garmin-error">{retryError}</p>}
          <button type="button" disabled={retrying} onClick={() => { void tryAgain(); }} className="g-btn g-btn--black mt-3">{t("tryAgain")}</button>
        </div>
      )}
      {demo && !unpaidDemo && <p className="mt-2 text-[14px] leading-[21px] text-black">{t("demoReceipt")}</p>}
      {sandbox && (
        <>
          <p className="mt-2 text-[16px] leading-[24px] text-black">{t("paymentLine", { state: sandboxPaid ? t("paidDemo") : t("awaitingDemoPayment") })}</p>
          <p className="mx-auto mt-2 max-w-[480px] border border-garmin-control bg-muted p-3 text-[14px] leading-[21px] text-black">{t("sandboxReceipt")}</p>
        </>
      )}
      <Link href="/c/wearables-smartwatches" className="g-btn g-btn--black mt-8">{t("continueShopping")}</Link>
    </div>
  );
}
