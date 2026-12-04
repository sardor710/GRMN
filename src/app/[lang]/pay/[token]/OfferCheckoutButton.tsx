"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";

/** Puts the staff offer into this visitor's cart (agreed price), then opens the cart to check out as usual. */
export function OfferCheckoutButton({ token, label, failed }: { token: string; label: string; failed: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/cart/offer", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? failed); return;
      }
      router.push("/cart");
    } catch { setError(failed); }
    finally { setBusy(false); }
  }
  return (
    <>
      <button type="button" onClick={() => void go()} disabled={busy} className="g-btn g-btn--lg g-btn--primary w-full sm:w-auto">{label}</button>
      {error && <p role="alert" className="mt-3 text-[14px] text-garmin-error">{error}</p>}
    </>
  );
}
