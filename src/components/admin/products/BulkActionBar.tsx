"use client";

import { useTranslations } from "next-intl";

export type BulkProductAction = "publish" | "draft" | "archive" | "delete";

export type BulkResult =
  | { id: string; ok: true; version?: number }
  | { id: string; ok: false; code: string; message: string };

export interface BulkOutcome {
  updated: number;
  unchanged: number;
  /** One line per product that was not changed. */
  reasons: { id: string; name: string; message: string }[];
  /** A request that failed part-way (its products were not changed and stay selected). */
  error?: string;
}

// Labels live in products.bulk.<action> (en/ru/kk).
const ACTIONS: Exclude<BulkProductAction, "delete">[] = ["publish", "draft", "archive"];

// The known refusal reasons, in English (the stored value) with their message keys. BulkResultMessage shows them in
// the admin language at render time, so callers can build the outcome outside React.
const REASONS = {
  versionConflict: "changed elsewhere; reload and try again", // i18n-ignore: translated by key in BulkResultMessage
  hasOrders: "has orders or checkout history; archive it instead", // i18n-ignore
  needsPrice: "needs a default variant with a price first", // i18n-ignore
  staleSelection: "changed elsewhere; open its page to refresh it, then try again", // i18n-ignore
  notFound: "no longer exists", // i18n-ignore
  fallback: "could not be updated", // i18n-ignore
} as const;
const REASON_KEYS = new Map<string, keyof typeof REASONS>(Object.entries(REASONS).map(([key, text]) => [text, key as keyof typeof REASONS]));

/** Owner-facing reason for one refused bulk item (English; BulkResultMessage translates the known ones). */
export function bulkReason(action: BulkProductAction, code: string, message: string) {
  if (code === "VERSION_CONFLICT") return REASONS.versionConflict;
  if (code === "CONFLICT" && action === "delete") return REASONS.hasOrders;
  if (code === "CONFLICT") return REASONS.needsPrice;
  if (code === "STALE_SELECTION") return REASONS.staleSelection;
  if (code === "NOT_FOUND") return REASONS.notFound;
  return message || REASONS.fallback;
}

interface BulkActionBarProps {
  count: number;
  onAction: (action: BulkProductAction) => void;
  onClear: () => void;
  busy: boolean;
}

export function BulkActionBar({ count, onAction, onClear, busy }: BulkActionBarProps) {
  const t = useTranslations("products.bulk");
  if (count === 0) return null;

  const confirmDelete = () => {
    if (window.confirm(t("confirmDelete", { count }))) {
      onAction("delete");
    }
  };

  const buttonClass =
    "g-btn g-btn--secondary g-btn--sm disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-1";

  return (
    <div
      role="region"
      aria-label={t("region")}
      className="flex flex-col gap-3 border border-black bg-neutral-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between rounded-none"
    >
      <p className="text-[13px] font-medium text-black" aria-live="polite">
        {t("selected", { count })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {ACTIONS.map((action) => (
          <button key={action} type="button" disabled={busy} onClick={() => onAction(action)} className={buttonClass}>
            {t(action)}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={confirmDelete}
          className={`${buttonClass} text-garmin-error hover:border-garmin-error`}
        >
          {t("delete")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onClear}
          className="px-2 py-1.5 text-xs text-neutral-600 underline-offset-2 hover:text-black hover:underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black"
        >
          {t("clear")}
        </button>
      </div>
    </div>
  );
}

/** Result of the last bulk action: "n updated · m not changed", then why each product was not changed. */
export function BulkResultMessage({ outcome, onDismiss }: { outcome: BulkOutcome; onDismiss: () => void }) {
  const t = useTranslations("products.bulk");
  const reasonText = (message: string) => {
    const key = REASON_KEYS.get(message);
    return key ? t(`reasons.${key}`) : message;
  };
  return (
    <div
      role="status"
      className={`border px-4 py-3 text-[13px] rounded-none ${
        outcome.unchanged > 0 || outcome.error ? "border-garmin-badge-gold bg-garmin-badge-gold/20 text-black" : "border-garmin-badge-lime bg-garmin-badge-lime/25 text-black"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium">
          {t("result", { updated: outcome.updated, unchanged: outcome.unchanged })}
        </p>
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black"
        >
          {t("dismiss")}
        </button>
      </div>
      {outcome.error && <p className="mt-1.5">{t("errorSuffix", { error: outcome.error })}</p>}
      {outcome.reasons.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
          {outcome.reasons.map((reason) => (
            <li key={reason.id}>
              <span className="font-medium">{reason.name}</span>: {reasonText(reason.message)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
