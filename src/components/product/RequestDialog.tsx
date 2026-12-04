"use client";

// Owner 2026-12-04 (plan F5): request-only models. The Request button sends the variant; a signed-in customer with a
// phone on the account needs nothing else, a guest (or an account without a phone) leaves a name and phone. Then the
// thank-you message: staff call back with the price and delivery time and send a 72 h payment link.
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

type Step = "idle" | "contact" | "sending" | "done";
const PHONE = /^\+[1-9][0-9]{7,14}$/;
const normalizePhone = (raw: string) => { const digits = raw.replace(/[^\d+]/g, ""); return digits.startsWith("+") ? digits : digits.startsWith("8") && digits.length === 11 ? "+7" + digits.slice(1) : "+" + digits; };

export function RequestButton({ variantId, label }: { variantId: string; label: string }) {
  const t = useTranslations("RequestDialog");
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (step !== "idle" && !dialog.current?.open) dialog.current?.showModal(); }, [step]);

  async function send(contact?: { name: string; phone: string }) {
    setError(null); setStep("sending");
    try {
      const response = await fetch("/api/cart/request", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ variantId, ...(contact ?? {}) }) });
      if (response.ok) { setStep("done"); return; }
      const body = await response.json().catch(() => null) as { error?: { code?: string } } | null;
      if (body?.error?.code === "CONTACT_REQUIRED") { setStep("contact"); return; }
      setError(t("failed")); setStep(contact ? "contact" : "idle");
    } catch { setError(t("failed")); setStep(contact ? "contact" : "idle"); }
  }
  function submit(event: React.FormEvent) {
    event.preventDefault();
    const normalized = normalizePhone(phone);
    if (!name.trim() || !PHONE.test(normalized)) { setError(t("invalidPhone")); return; }
    void send({ name: name.trim(), phone: normalized });
  }
  const close = () => { dialog.current?.close(); setStep("idle"); setError(null); };

  return (
    <>
      <button type="button" onClick={() => void send()} disabled={step === "sending"} className="g-btn g-btn--lg g-btn--primary w-full md:w-auto">{label}</button>
      {error && step === "idle" && <p role="alert" className="w-full text-[14px] text-garmin-error">{error}</p>}
      <dialog ref={dialog} onClose={() => setStep("idle")} aria-labelledby="request-dialog-title" className="m-auto w-[min(92vw,460px)] border border-black bg-white p-6 text-black backdrop:bg-black/40">
        <h2 id="request-dialog-title" className="text-[20px] font-bold leading-[26px]">{step === "done" ? label : t("title")}</h2>
        {step === "done" ? (
          <p role="status" className="mt-3 text-[15px] leading-[22px]">{t("thanks")}</p>
        ) : step === "contact" || step === "sending" ? (
          <form onSubmit={submit} className="mt-3 space-y-3">
            <p className="text-[14px] leading-[21px]">{t("intro")}</p>
            <label className="block text-[13px] font-medium">{t("name")}
              <input value={name} onChange={event => setName(event.target.value)} autoComplete="name" maxLength={120} required className="mt-1 block h-11 w-full border border-garmin-control px-3 text-[15px] focus:border-black focus:outline-none" />
            </label>
            <label className="block text-[13px] font-medium">{t("phone")}
              <input value={phone} onChange={event => setPhone(event.target.value)} autoComplete="tel" inputMode="tel" placeholder="+7 701 123 45 67" required className="mt-1 block h-11 w-full border border-garmin-control px-3 text-[15px] focus:border-black focus:outline-none" />
            </label>
            {error && <p role="alert" className="text-[13px] text-garmin-error">{error}</p>}
            <button type="submit" disabled={step === "sending"} className="g-btn g-btn--lg g-btn--primary w-full">{step === "sending" ? t("sending") : t("send")}</button>
          </form>
        ) : <p className="mt-3 text-[14px]">{t("sending")}</p>}
        <button type="button" onClick={close} className="g-btn g-btn--text mt-4 text-[14px] underline">{t("close")}</button>
      </dialog>
    </>
  );
}
