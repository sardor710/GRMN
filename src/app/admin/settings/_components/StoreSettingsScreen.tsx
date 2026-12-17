"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { Button } from "@/components/admin/ui";
import type { PickupLocation } from "@/lib/pickup";
import { StorePickupSection } from "./StorePickupSection";
import { formatKzt } from "@/lib/money";
import { ANALYTICS_FIELDS, validateAnalyticsInput, type AnalyticsConfig, type AnalyticsErrors, type AnalyticsField } from "@/lib/analytics/config";

// Task 18B: typed, versioned store settings and the audited KZT-per-USD rate editor (PostgreSQL mode).
// Task 3.1: Payments -> "Demo checkout" (the payment mode): on, checkout offers only the demo method;
// off, only manual payment. DEMO_CHECKOUT_DISABLED=1 on the server forces it off.
// O07 (Task 21C): the payment instructions shown to manual-payment customers and the hold time.
// Task 5.1: Google & analytics: GA4 / GTM ids and Search Console / Yandex Webmaster tokens. Checked here with the
// same rules as the server (inline field errors); saving replaces the stored set, and a blank field is unset.
// Owner 2026-11-27: Delivery: the minimum order (goods after discounts) for free delivery, or no free delivery, next to
// the delivery fee charged below it. Saved on its own, so it never resets unsaved edits in the other forms.

interface Settings {
  version: number; storeName: string | null; contactEmail: string | null; supportPhone: string | null; baseCurrency: string;
  usdDisplayEnabled: boolean; exchangeRate: { version: number; kztPerUsd: string; createdAt: string } | null;
  freeShippingThresholdMinor: string | null; deliveryFeeMinor?: string | null; maintenanceMode: boolean; paymentMode: "demo" | "live"; seoTitle: string | null; seoDescription: string | null;
  manualPayment: { instructions: string | null; holdHours: number };
  demoCheckout: { enabled: boolean; forcedOff: boolean };
  analytics?: AnalyticsConfig;
  pickupLocation?: PickupLocation;
}
// Labels, placeholders, help and error texts of the Google fields: settings.google.fields.<field>.* (the error text
// replaces the English message from validateAnalyticsInput, which checks the same rules as the server).
const googleForm = (config: AnalyticsConfig | undefined): Record<AnalyticsField, string> =>
  ({ ga4Id: config?.ga4Id ?? "", gtmId: config?.gtmId ?? "", googleVerification: config?.googleVerification ?? "", yandexVerification: config?.yandexVerification ?? "" });
/** A failed request: the server's message as sent, or an empty message plus the HTTP status (worded by the screen). */
class RequestFailed extends Error { constructor(message: string, readonly status: number) { super(message); } }
async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
  if (!response.ok) throw new RequestFailed(body?.error?.message ?? "", response.status);
  return body as T;
}
const toMinor = (value: string) => { const match = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(value.trim()); return match ? String(BigInt(match[1]) * BigInt(100) + BigInt((match[2] ?? "").padEnd(2, "0"))) : null; };

const minorToInput = (minor: string | null) => minor === null ? "" : (BigInt(minor) % BigInt(100) === BigInt(0) ? String(BigInt(minor) / BigInt(100)) : (Number(minor) / 100).toFixed(2));
const deliveryForm = (s: Settings) => ({ free: s.freeShippingThresholdMinor !== null, amount: s.freeShippingThresholdMinor === null ? "" : (BigInt(s.freeShippingThresholdMinor) % BigInt(100) === BigInt(0) ? String(BigInt(s.freeShippingThresholdMinor) / BigInt(100)) : (Number(s.freeShippingThresholdMinor) / 100).toFixed(2)) , fee: minorToInput(s.deliveryFeeMinor ?? null) });

export default function StoreSettingsScreen() {
  const t = useTranslations("settings");
  const fmt = useAdminFormat();
  const failureText = (reason: unknown) => reason instanceof RequestFailed && !reason.message ? t("requestFailed", { status: reason.status }) : reason instanceof Error ? reason.message : String(reason);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [form, setForm] = useState({ storeName: "", contactEmail: "", supportPhone: "", seoTitle: "", seoDescription: "", usd: false, maintenance: true });
  const [rate, setRate] = useState("");
  const [delivery, setDelivery] = useState({ free: false, amount: "", fee: "" });
  const [manual, setManual] = useState({ instructions: "", holdHours: "48" });
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(googleForm(undefined));
  const [googleErrors, setGoogleErrors] = useState<AnalyticsErrors>({});

  function apply(next: Settings) {
    setSettings(next);
    setForm({ storeName: next.storeName ?? "", contactEmail: next.contactEmail ?? "", supportPhone: next.supportPhone ?? "", seoTitle: next.seoTitle ?? "", seoDescription: next.seoDescription ?? "",
      usd: next.usdDisplayEnabled, maintenance: next.maintenanceMode });
    setDelivery(deliveryForm(next));
    setManual({ instructions: next.manualPayment.instructions ?? "", holdHours: String(next.manualPayment.holdHours) });
    setGoogle(googleForm(next.analytics));
  }
  function saveGoogle() {
    if (!settings) return;
    const { config, errors } = validateAnalyticsInput(google);
    setGoogleErrors(errors);
    if (Object.keys(errors).length) { setMessage({ kind: "error", text: t("google.fixFields") }); return; }
    void send("PUT", { expectedVersion: settings.version, analytics: config }, t("google.saved"));
  }
  function saveManual() {
    if (!settings) return;
    const hours = Number(manual.holdHours);
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) { setMessage({ kind: "error", text: t("manual.holdInvalid") }); return; }
    void send("PUT", { expectedVersion: settings.version, manualPaymentInstructions: manual.instructions.trim(), manualPaymentHoldHours: hours }, t("manual.saved"));
  }
  useEffect(() => { fetch("/api/admin/settings", { cache: "no-store" }).then(r => json<Settings>(r)).then(apply).catch(reason => setMessage({ kind: "error", text: failureText(reason) }));
    // Loaded once on mount; failureText only words a failure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Final review M10: the demo toggle updates only the settings record (and so its version); it never
  // overwrites unsaved edits in the general and manual-payment forms, which apply() would reset.
  async function send(method: "PUT" | "POST", body: Record<string, unknown>, done: string, recordOnly = false) {
    setBusy(true); setMessage(null);
    try { const next = await json<Settings>(await fetch("/api/admin/settings", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })); if (recordOnly) setSettings(next); else apply(next); setMessage({ kind: "ok", text: done }); }
    catch (reason) { setMessage({ kind: "error", text: failureText(reason) }); } finally { setBusy(false); }
  }
  function save() {
    if (!settings) return;
    void send("PUT", { expectedVersion: settings.version, storeName: form.storeName || undefined, contactEmail: form.contactEmail, supportPhone: form.supportPhone, seoTitle: form.seoTitle, seoDescription: form.seoDescription,
      usdDisplayEnabled: form.usd, maintenanceMode: form.maintenance }, t("general.saved"));
  }
  async function saveDelivery() {
    if (!settings) return;
    const threshold = delivery.free ? toMinor(delivery.amount.replace(/[\s\u00a0]/g, "")) : null;
    if (delivery.free && threshold === null) { setMessage({ kind: "error", text: t("delivery.minimumInvalid") }); return; }
    // The fee is sent only when it changed (blank = leave it): saving it records a new shipping policy version on the server.
    const fee = delivery.fee.trim() === "" ? null : toMinor(delivery.fee.replace(/[\s\u00a0]/g, ""));
    if (delivery.fee.trim() !== "" && fee === null) { setMessage({ kind: "error", text: t("delivery.feeInvalid") }); return; }
    const feeChanged = fee !== null && fee !== (settings.deliveryFeeMinor ?? null);
    await send("PUT", { expectedVersion: settings.version, freeShippingThresholdMinor: threshold, ...(feeChanged ? { deliveryFeeMinor: fee } : {}) },
      feeChanged ? t("delivery.feeSaved") : threshold === null ? t("delivery.turnedOff") : t("delivery.saved"), true);
  }
  const field = (label: string, key: "storeName" | "contactEmail" | "supportPhone" | "seoTitle" | "seoDescription", placeholder = "") => (
    <label className="block text-sm"><span className="block font-bold">{label}</span>
      <input className="mt-1 w-full h-10 border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none" value={form[key]} placeholder={placeholder} onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} /></label>
  );

  if (!settings) return <div>{message ? <p role="alert" className="text-sm text-garmin-error">{message.text}</p> : <p className="text-sm text-muted-foreground">{t("loading")}</p>}</div>;
  return (
    <div className="max-w-3xl space-y-6">
      <div><h1 className="g-heading g-h2 text-black">{t("title")}</h1><p className="text-sm text-muted-foreground">{t("summary", { version: settings.version, currency: settings.baseCurrency, mode: t(settings.paymentMode === "demo" ? "paymentMode.demo" : "paymentMode.live") })}</p></div>
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={`border p-3 text-sm ${message.kind === "error" ? "border-garmin-error text-garmin-error" : "border-black text-black"}`}>{message.text}</p>}
      <section className="grid gap-4 border border-garmin-control p-4 sm:grid-cols-2">
        {field(t("general.storeName"), "storeName")}{field(t("general.contactEmail"), "contactEmail")}{field(t("general.supportPhone"), "supportPhone", "+77001234567")}
        {field(t("general.seoTitle"), "seoTitle")}{field(t("general.seoDescription"), "seoDescription")}
        <label className="g-checkbox-label"><input className="g-checkbox" type="checkbox" checked={form.usd} onChange={event => setForm(current => ({ ...current, usd: event.target.checked }))} /> {t("general.showUsd")}</label>
        <label className="g-checkbox-label"><input className="g-checkbox" type="checkbox" checked={form.maintenance} onChange={event => setForm(current => ({ ...current, maintenance: event.target.checked }))} /> {t("general.maintenance")}</label>
        <Button variant="primary" size="md" className="justify-self-start sm:col-span-2" type="button" disabled={busy} onClick={save}>{t("general.save")}</Button>
      </section>
      <section className="space-y-3 border border-garmin-control p-4" aria-labelledby="settings-delivery-heading">
        <h2 id="settings-delivery-heading" className="font-sans mb-3 border-b border-garmin-rule pb-2.5 text-sm font-medium tracking-[0.64px] text-black">{t("delivery.title")}</h2>
        {/* The fee reads "1 500,00 ₸" in every admin language (the smoke test reads it in English). */}
        <p className="text-sm">{t("delivery.fee")} <span className="font-bold">{settings.deliveryFeeMinor != null ? formatKzt({ minor: settings.deliveryFeeMinor }, "ru-RU") : t("delivery.feeNotSet")}</span></p>
        <label className="block max-w-xs text-sm"><span className="block font-bold">{t("delivery.feeLabel")}</span>
          <input name="deliveryFee" inputMode="decimal" className="mt-1 w-full h-10 border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none" value={delivery.fee} placeholder="1500" disabled={busy || settings.deliveryFeeMinor == null}
            onChange={event => { const fee = event.target.value; setDelivery(current => ({ ...current, fee })); }} /></label>
        <label className="g-checkbox-label font-bold">
          <input className="g-checkbox" type="checkbox" name="freeDelivery" checked={delivery.free} disabled={busy} onChange={event => { const free = event.target.checked; setDelivery(current => ({ ...current, free })); }} />
          {t("delivery.freeFrom")}
        </label>
        {delivery.free && <label className="block max-w-xs text-sm"><span className="block font-bold">{t("delivery.minimum")}</span>
          <input name="freeDeliveryFrom" inputMode="decimal" className="mt-1 w-full h-10 border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none" value={delivery.amount} placeholder="30000" onChange={event => { const amount = event.target.value; setDelivery(current => ({ ...current, amount })); }} /></label>}
        <p className="text-sm text-muted-foreground">{delivery.free ? t("delivery.freeHelp") : t("delivery.paidHelp")}</p>
        <Button variant="secondary" size="md" type="button" disabled={busy} onClick={() => void saveDelivery()}>{t("delivery.save")}</Button>
      </section>
      {settings.pickupLocation && <StorePickupSection value={settings.pickupLocation} busy={busy} onSave={pickupLocation => void send("PUT", { expectedVersion: settings.version, pickupLocation }, t("pickup.saved"), true)} />}
      <section className="space-y-3 border border-garmin-control p-4" aria-labelledby="settings-google-heading">
        <h2 id="settings-google-heading" className="font-sans mb-3 border-b border-garmin-rule pb-2.5 text-sm font-medium tracking-[0.64px] text-black">{t("google.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("google.intro")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {ANALYTICS_FIELDS.map(key => {
            const id = `settings-${key}`, error = googleErrors[key] ? t(`google.fields.${key}.error`) : undefined;
            return (
              <div key={key} className="text-sm">
                <label htmlFor={id} className="block font-bold">{t(`google.fields.${key}.label`)}</label>
                <input id={id} name={key} autoComplete="off" spellCheck={false} placeholder={t(`google.fields.${key}.placeholder`)} value={google[key]}
                  aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-help ${id}-error` : `${id}-help`}
                  className={`mt-1 w-full h-10 border bg-white px-3 text-sm text-black focus:border-black focus:outline-none ${error ? "border-garmin-error" : "border-garmin-control"}`}
                  onChange={event => { const value = event.target.value; setGoogle(current => ({ ...current, [key]: value })); setGoogleErrors(current => { const rest = { ...current }; delete rest[key]; return rest; }); }} />
                {error && <p id={`${id}-error`} className="mt-1 text-sm text-garmin-error">{error}</p>}
                <p id={`${id}-help`} className="mt-1 text-xs text-muted-foreground">{t(`google.fields.${key}.help`)}</p>
              </div>
            );
          })}
        </div>
        {google.gtmId.trim() && google.ga4Id.trim() && <p role="note" className="border border-garmin-control bg-muted p-2.5 text-sm text-black">{t("google.gtmNote")}</p>}
        <Button variant="secondary" size="md" type="button" disabled={busy} onClick={saveGoogle}>{t("google.save")}</Button>
      </section>
      <section className="space-y-3 border border-garmin-control p-4">
        <h2 className="font-sans mb-3 border-b border-garmin-rule pb-2.5 text-sm font-medium tracking-[0.64px] text-black">{t("payments.title")}</h2>
        <label className="g-checkbox-label font-bold">
          <input className="g-checkbox" type="checkbox" name="demoCheckout" checked={settings.paymentMode === "demo"} disabled={busy}
            onChange={event => void send("PUT", { expectedVersion: settings.version, paymentMode: event.target.checked ? "demo" : "live" }, event.target.checked ? t("payments.demoOn") : t("payments.demoOff"), true)} />
          {t("payments.demoCheckout")}
        </label>
        <p className="text-sm text-muted-foreground">{t("payments.demoHelp")}</p>
        {settings.demoCheckout.forcedOff && <p role="status" className="border border-garmin-control bg-muted p-2.5 text-sm text-black">{t("payments.forcedOff")}</p>}
        <p className="text-sm">{t("payments.offers")} <span className="block font-bold">{settings.demoCheckout.enabled ? t("payments.demoOnly") : t("payments.manualOnly")}</span></p>
      </section>
      <section className="space-y-3 border border-garmin-control p-4">
        <h2 className="font-sans mb-3 border-b border-garmin-rule pb-2.5 text-sm font-medium tracking-[0.64px] text-black">{t("manual.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("manual.intro")}</p>
        <label className="block text-sm"><span className="block font-bold">{t("manual.instructions")}</span>
          <textarea name="manualPaymentInstructions" rows={5} maxLength={2000} className="mt-1 w-full border border-garmin-control px-3 py-2 text-sm font-normal focus:border-black focus:outline-none" placeholder={t("manual.instructionsPlaceholder")}
            value={manual.instructions} onChange={event => setManual(current => ({ ...current, instructions: event.target.value }))} /></label>
        <label className="block text-sm"><span className="block font-bold">{t("manual.hold")}</span>
          <input name="manualPaymentHoldHours" type="number" min={1} max={168} className="mt-1 w-32 h-10 border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none tabular-nums" value={manual.holdHours} onChange={event => setManual(current => ({ ...current, holdHours: event.target.value }))} /></label>
        <Button variant="secondary" size="md" type="button" disabled={busy} onClick={saveManual}>{t("manual.save")}</Button>
      </section>
      <section className="space-y-3 border border-garmin-control p-4">
        <h2 className="font-sans mb-3 border-b border-garmin-rule pb-2.5 text-sm font-medium tracking-[0.64px] text-black">{t("rate.title")}</h2>
        <p className="text-sm">{settings.exchangeRate ? t("rate.current", { rate: settings.exchangeRate.kztPerUsd, version: settings.exchangeRate.version, date: fmt.dateTime(settings.exchangeRate.createdAt) }) : t("rate.none")}</p>
        <p className="text-sm text-muted-foreground">{t("rate.help")}</p>
        <div className="flex gap-2">
          <input aria-label={t("rate.label")} className="h-10 border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none w-40 tabular-nums" value={rate} placeholder="498.25" onChange={event => setRate(event.target.value)} />
          <Button variant="outline" size="md" type="button" disabled={busy || !rate.trim()} onClick={() => void send("POST", { action: "set_exchange_rate", expectedVersion: settings.version, kztPerUsd: rate.trim() }, t("rate.saved"))}>{t("rate.save")}</Button>
        </div>
      </section>
    </div>
  );
}
