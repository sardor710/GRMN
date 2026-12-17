"use client";

import { useState } from "react";
import { useLocale } from "next-intl";
import { getPathname } from "@/i18n/navigation";
import type { Locale } from "@/i18n/config";
import { useApiErrorText } from "@/lib/use-api-error";

/** Puts the staff offer into this visitor's cart (agreed price), then opens the cart to check out as usual. */
export function OfferCheckoutButton({ token, label, failed }: { token: string; label: string; failed: string }) {
  const locale = useLocale() as Locale;
  const apiText = useApiErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/cart/offer", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
        setError(body?.error ? apiText(body.error, failed) : failed); setBusy(false); return;
      }
      // A full page load: the header and cart state were loaded before the offer line existed.
      window.location.assign(getPathname({ href: "/cart", locale }));
    } catch { setError(failed); setBusy(false); }
  }
  return (
    <>
      <button type="button" onClick={() => void go()} disabled={busy} className="g-btn g-btn--lg g-btn--primary w-full sm:w-auto">{label}</button>
      {error && <p role="alert" className="mt-3 text-[14px] text-garmin-error">{error}</p>}
    </>
  );
}
