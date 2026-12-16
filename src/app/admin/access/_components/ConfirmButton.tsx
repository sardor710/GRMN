"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** Two-step button for actions that cut someone off: the first click asks, the second one acts. */
export function ConfirmButton({ label, confirmLabel, onConfirm, disabled, title, danger = false }: {
  label: string; confirmLabel: string; onConfirm: () => void | Promise<void>; disabled?: boolean; title?: string; danger?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <button type="button" disabled={disabled} title={title}
      onBlur={() => setAsking(false)}
      onClick={() => { if (!asking) { setAsking(true); return; } setAsking(false); void onConfirm(); }}
      className={cn("g-btn g-btn--sm", asking ? "g-btn--black" : "g-btn--secondary", danger && !asking && "text-garmin-error")}>
      {asking ? confirmLabel : label}
    </button>
  );
}
