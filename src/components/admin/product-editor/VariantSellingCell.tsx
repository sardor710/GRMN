"use client";

// Owner 2026-12-06 (plan M3): one variant's pre-order (tick, ETA, limit, pre-ordered count) and request-only, inside
// its Variants table row (and, for a product without variants, in General ▸ Selling). Saves at once.
// ETA: staff type DD.MM.YY; turning pre-order on needs one. Older pre-order variants without an ETA say so in red.
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { almatyToday, formatEta, parseEtaInput, weeksUntil } from "@/lib/preorder-eta";
import { cn } from "@/lib/utils";
import type { VariantSellingApi, VariantSellingDTO } from "./useVariantSelling";

const input = "h-8 border border-[#bfbfbf] bg-white px-2 text-[13px] tabular-nums focus:border-black focus:outline-none disabled:opacity-50";
const ETA_ERRORS = { format: "selling.etaFormat", invalid: "selling.etaInvalid", past: "selling.etaPast" } as const;

export function VariantSellingCell({ name, row, api, className }: { name: string; row: VariantSellingDTO | undefined; api: VariantSellingApi; className?: string }) {
  const t = useTranslations("products");
  const [wantPreorder, setWantPreorder] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Ticks move at once; the stored value takes over when the save answers (a refused save puts it back).
  const [ticks, setTicks] = useState<{ preorderEnabled?: boolean; requestOnly?: boolean }>({});
  const etaRef = useRef<HTMLInputElement>(null);

  if (!row) {
    return (
      <div className={cn("text-[12px] text-[#666]", className)} data-selling-cell="unsaved">
        {api.loaded ? t("selling.saveFirst") : api.error ? t("selling.unavailable") : t("selling.loading")}
      </div>
    );
  }
  const today = almatyToday();
  const preorderStored = ticks.preorderEnabled ?? row.preorderEnabled;
  const requestOnly = ticks.requestOnly ?? row.requestOnly;
  const preorderOn = preorderStored || wantPreorder;
  const weeks = row.preorderEta ? weeksUntil(row.preorderEta, today) : null;
  const disabled = api.saving;

  const save = async (change: Parameters<VariantSellingApi["setVariants"]>[1]) => {
    setProblem(null);
    const tick = { ...(change.preorderEnabled !== undefined ? { preorderEnabled: change.preorderEnabled } : {}), ...(change.requestOnly !== undefined ? { requestOnly: change.requestOnly } : {}) };
    if (Object.keys(tick).length) setTicks(current => ({ ...current, ...tick }));
    const saved = await api.setVariants([row.id], change);
    if (Object.keys(tick).length) setTicks({});
    return saved;
  };
  const togglePreorder = (checked: boolean) => {
    setProblem(null);
    if (!checked) { setWantPreorder(false); if (row.preorderEnabled) void save({ preorderEnabled: false }); return; }
    if (row.preorderEta && weeks) { void save({ preorderEnabled: true }); return; }
    setWantPreorder(true);
    setProblem(t("selling.typeEtaToTurnOn"));
    requestAnimationFrame(() => etaRef.current?.focus());
  };
  const saveEta = async (raw: string) => {
    const text = raw.trim();
    if (!text) {
      if (row.preorderEnabled || wantPreorder) { setProblem(t("selling.etaNeeded")); return; }
      if (row.preorderEta) void save({ preorderEta: null });
      return;
    }
    const parsed = parseEtaInput(text, today);
    if (!parsed.ok) { setProblem(t(ETA_ERRORS[parsed.error])); return; }
    if (parsed.iso === row.preorderEta && !wantPreorder) { setProblem(null); return; }
    const saved = await save({ preorderEta: parsed.iso, ...(wantPreorder ? { preorderEnabled: true } : {}) });
    if (saved) setWantPreorder(false);
  };
  const saveLimit = (raw: string) => {
    const trimmed = raw.trim();
    const limit = trimmed === "" ? null : Number(trimmed.replace(/\s/g, ""));
    if (limit !== null && (!Number.isInteger(limit) || limit < 0 || limit > 100000)) { setProblem(t("selling.limitInvalid")); return; }
    if (limit !== row.preorderLimit) void save({ preorderLimit: limit });
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]", className)} data-selling-cell={row.sku}>
      <label className="inline-flex items-center gap-1.5">
        <input type="checkbox" className="h-4 w-4 accent-black" aria-label={t("selling.preorderFor", { name })} disabled={disabled || requestOnly} checked={preorderOn} onChange={event => togglePreorder(event.target.checked)} />
        {t("selling.preorder")}
      </label>
      {(preorderOn || row.preorderEta) && (
        <label className="inline-flex items-center gap-1.5">
          <span className="text-[12px] text-[#595959]">{t("selling.eta")}</span>
          <input ref={etaRef} key={`eta:${row.preorderEta ?? ""}`} aria-label={t("selling.etaFor", { name })} placeholder={t("selling.etaPlaceholder")} defaultValue={row.preorderEta ? formatEta(row.preorderEta) : ""} disabled={disabled}
            aria-invalid={(row.preorderEnabled && !row.preorderEta) || undefined}
            className={cn(input, "w-[92px]", row.preorderEnabled && !row.preorderEta && "border-[#c20f2f]")}
            onBlur={event => void saveEta(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void saveEta(event.currentTarget.value); } }} />
          {weeks && <span className="text-[12px] text-[#595959]">{t("selling.weeks", { from: weeks.from, to: weeks.to })}</span>}
        </label>
      )}
      {row.preorderEnabled && (
        <>
          <label className="inline-flex items-center gap-1.5">
            <span className="text-[12px] text-[#595959]">{t("selling.limit")}</span>
            <input key={`limit:${row.preorderLimit ?? ""}`} aria-label={t("selling.limitFor", { name })} inputMode="numeric" placeholder={t("selling.noLimit")} defaultValue={row.preorderLimit ?? ""} disabled={disabled}
              className={cn(input, "w-[76px]")} onBlur={event => saveLimit(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); saveLimit(event.currentTarget.value); } }} />
          </label>
          <span className="text-[12px] tabular-nums text-[#595959]" title={t("selling.preorderedTitle")}>{row.preorderLimit !== null ? t("selling.preorderedOf", { count: row.preorderOutstanding, limit: row.preorderLimit }) : t("selling.preordered", { count: row.preorderOutstanding })}</span>
        </>
      )}
      <label className="inline-flex items-center gap-1.5">
        <input type="checkbox" className="h-4 w-4 accent-black" aria-label={t("selling.requestOnlyFor", { name })} disabled={disabled} checked={requestOnly} onChange={event => { setWantPreorder(false); void save({ requestOnly: event.target.checked }); }} />
        {t("selling.requestOnly")}
      </label>
      {row.preorderEnabled && !row.preorderEta && <span data-eta-missing className="text-[12px] font-semibold text-[#c20f2f]">{t("selling.etaMissing")}</span>}
      {row.preorderEnabled && row.preorderEta && !weeks && <span className="text-[12px] font-semibold text-[#c20f2f]">{t("selling.etaPassed")}</span>}
      {problem && <span role="alert" className="basis-full text-[12px] text-[#a30d28]">{problem}</span>}
    </div>
  );
}
