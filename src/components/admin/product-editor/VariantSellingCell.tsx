"use client";

// Owner 2026-12-06 (plan M3): one variant's pre-order (tick, ETA, limit, pre-ordered count) and request-only, inside
// its Variants table row (and, for a product without variants, in General ▸ Selling). Saves at once.
// ETA: staff type DD.MM.YY; turning pre-order on needs one. Older pre-order variants without an ETA say so in red.
import { useRef, useState } from "react";
import { almatyToday, formatEta, parseEtaInput, weeksUntil } from "@/lib/preorder-eta";
import { cn } from "@/lib/utils";
import type { VariantSellingApi, VariantSellingDTO } from "./useVariantSelling";

const input = "h-8 border border-[#bfbfbf] bg-white px-2 text-[13px] tabular-nums focus:border-black focus:outline-none disabled:opacity-50";
const ETA_ERRORS = { format: "Type the ETA as DD.MM.YY, e.g. 10.08.27.", invalid: "That date does not exist.", past: "The ETA must be after today." } as const;

export function VariantSellingCell({ name, row, api, className }: { name: string; row: VariantSellingDTO | undefined; api: VariantSellingApi; className?: string }) {
  const [wantPreorder, setWantPreorder] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Ticks move at once; the stored value takes over when the save answers (a refused save puts it back).
  const [ticks, setTicks] = useState<{ preorderEnabled?: boolean; requestOnly?: boolean }>({});
  const etaRef = useRef<HTMLInputElement>(null);

  if (!row) {
    return (
      <div className={cn("text-[12px] text-[#666]", className)} data-selling-cell="unsaved">
        {api.loaded ? "Pre-order / request only: save the product first." : api.error ? "Pre-order settings unavailable." : "Loading pre-order settings…"}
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
    setProblem("Type the ETA (DD.MM.YY) to turn pre-order on.");
    requestAnimationFrame(() => etaRef.current?.focus());
  };
  const saveEta = async (raw: string) => {
    const text = raw.trim();
    if (!text) {
      if (row.preorderEnabled || wantPreorder) { setProblem("An ETA is needed while pre-order is on."); return; }
      if (row.preorderEta) void save({ preorderEta: null });
      return;
    }
    const parsed = parseEtaInput(text, today);
    if (!parsed.ok) { setProblem(ETA_ERRORS[parsed.error]); return; }
    if (parsed.iso === row.preorderEta && !wantPreorder) { setProblem(null); return; }
    const saved = await save({ preorderEta: parsed.iso, ...(wantPreorder ? { preorderEnabled: true } : {}) });
    if (saved) setWantPreorder(false);
  };
  const saveLimit = (raw: string) => {
    const trimmed = raw.trim();
    const limit = trimmed === "" ? null : Number(trimmed.replace(/\s/g, ""));
    if (limit !== null && (!Number.isInteger(limit) || limit < 0 || limit > 100000)) { setProblem("The limit is a whole number up to 100000 (empty = no limit)."); return; }
    if (limit !== row.preorderLimit) void save({ preorderLimit: limit });
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]", className)} data-selling-cell={row.sku}>
      <label className="inline-flex items-center gap-1.5">
        <input type="checkbox" className="h-4 w-4 accent-black" aria-label={`Pre-order ${name}`} disabled={disabled || requestOnly} checked={preorderOn} onChange={event => togglePreorder(event.target.checked)} />
        Pre-order
      </label>
      {(preorderOn || row.preorderEta) && (
        <label className="inline-flex items-center gap-1.5">
          <span className="text-[12px] text-[#595959]">ETA</span>
          <input ref={etaRef} key={`eta:${row.preorderEta ?? ""}`} aria-label={`Pre-order ETA for ${name} (DD.MM.YY)`} placeholder="DD.MM.YY" defaultValue={row.preorderEta ? formatEta(row.preorderEta) : ""} disabled={disabled}
            aria-invalid={(row.preorderEnabled && !row.preorderEta) || undefined}
            className={cn(input, "w-[92px]", row.preorderEnabled && !row.preorderEta && "border-[#c20f2f]")}
            onBlur={event => void saveEta(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void saveEta(event.currentTarget.value); } }} />
          {weeks && <span className="text-[12px] text-[#595959]">{weeks.from}–{weeks.to} wk</span>}
        </label>
      )}
      {row.preorderEnabled && (
        <>
          <label className="inline-flex items-center gap-1.5">
            <span className="text-[12px] text-[#595959]">Limit</span>
            <input key={`limit:${row.preorderLimit ?? ""}`} aria-label={`Pre-order limit for ${name}`} inputMode="numeric" placeholder="No limit" defaultValue={row.preorderLimit ?? ""} disabled={disabled}
              className={cn(input, "w-[76px]")} onBlur={event => saveLimit(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); saveLimit(event.currentTarget.value); } }} />
          </label>
          <span className="text-[12px] tabular-nums text-[#595959]" title="Pre-order units sold and not yet served from stock">Pre-ordered {row.preorderOutstanding}{row.preorderLimit !== null ? ` / ${row.preorderLimit}` : ""}</span>
        </>
      )}
      <label className="inline-flex items-center gap-1.5">
        <input type="checkbox" className="h-4 w-4 accent-black" aria-label={`Request only ${name}`} disabled={disabled} checked={requestOnly} onChange={event => { setWantPreorder(false); void save({ requestOnly: event.target.checked }); }} />
        Request only
      </label>
      {row.preorderEnabled && !row.preorderEta && <span data-eta-missing className="text-[12px] font-semibold text-[#c20f2f]">ETA missing</span>}
      {row.preorderEnabled && row.preorderEta && !weeks && <span className="text-[12px] font-semibold text-[#c20f2f]">ETA has passed — update it</span>}
      {problem && <span role="alert" className="basis-full text-[12px] text-[#a30d28]">{problem}</span>}
    </div>
  );
}
