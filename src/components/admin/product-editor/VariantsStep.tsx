"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import type { ProductImage, ProductOption, ProductVariant } from "@/lib/cms/types";
import { Button } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import { OptionsEditor } from "./OptionsEditor";
import { VariantsTable, type VariantsUpdater } from "./VariantsTable";
import type { VariantSellingApi } from "./useVariantSelling";
import { MAX_VARIANTS, previewGenerate, summarizeVariants, type GeneratePreview, type VariantsSummary } from "./variants-state";

// The Variants tab (plan M6.2): step 1 "What do customers choose?" (options as chips), step 2 the variant
// list with the one place that creates variants (the sync bar), step 3 the bulk bar inside the list.
// Contract: docs/design-references/admin-variants/README.md.
interface VariantsStepProps {
  options: ProductOption[];
  variants: ProductVariant[];
  images: ProductImage[];
  /** Simple-product SKU/price/stock: the seed for newly created combinations. */
  base: { sku: string; price: number; stock: number };
  conflicts: string[];
  focusSku?: string | null;
  onOptions: (options: ProductOption[]) => void;
  onVariants: (updater: VariantsUpdater) => void;
  /** Photos uploaded from a variant's photo panel: add to the gallery and assign to that variant. */
  onAddImages?: (images: ProductImage[], assignToVariantId: string) => void;
  /** Owner 2026-12-06: per-variant pre-order / request-only (saved at once). */
  selling?: VariantSellingApi;
}

/** "33 variants · 21 ready to sell · 12 out of stock" (+ drafts, archived, SKU problems) in the admin language. */
function useSummaryLine(): (summary: VariantsSummary) => string {
  const t = useTranslations("products");
  return (summary) => {
    if (!summary.total) return t("variants.summary.none");
    const parts = [t("variants.summary.total", { count: summary.total }), t("variants.summary.ready", { count: summary.ready })];
    if (summary.outOfStock) parts.push(t("variants.summary.outOfStock", { count: summary.outOfStock }));
    if (summary.drafts) parts.push(t("variants.summary.drafts", { count: summary.drafts }));
    if (summary.archived) parts.push(t("variants.summary.archived", { count: summary.archived }));
    if (summary.skuProblems) parts.push(t("variants.summary.skuProblems", { count: summary.skuProblems }));
    return parts.join(" · ");
  };
}

const bold = (chunks: ReactNode) => <strong className="font-medium text-black">{chunks}</strong>;
const boldStrong = (chunks: ReactNode) => <strong className="font-semibold text-black">{chunks}</strong>;

export function VariantsStep({ options, variants, images, base, conflicts, focusSku, onOptions, onVariants, onAddImages, selling }: VariantsStepProps) {
  const t = useTranslations("products");
  const summaryLine = useSummaryLine();
  const preview = useMemo(() => previewGenerate(options, variants, base), [options, variants, base]);
  const summary = useMemo(() => summarizeVariants(variants, conflicts), [variants, conflicts]);
  const [result, setResult] = useState<string | null>(null);

  const apply = (next: ProductVariant[], text: string) => {
    onVariants(() => next);
    setResult(text);
  };

  return (
    <div className="space-y-10">
      <section aria-labelledby="variants-step-1">
        <StepHeader number={1} id="variants-step-1" title={t("variants.step.step1Title")}>
          {t.rich("variants.step.step1Help", { b: bold })}
        </StepHeader>
        <OptionsEditor options={options} images={images} onChange={(next) => { setResult(null); onOptions(next); }} />
      </section>

      <section aria-labelledby="variants-step-2">
        <StepHeader
          number={2}
          id="variants-step-2"
          title={t("fields.variants")}
          aside={variants.length ? <p className="text-[13px] tabular-nums text-black" aria-live="polite">{summaryLine(summary)}</p> : null}
        >
          {t.rich("variants.step.step2Help", { b: bold })}
        </StepHeader>
        <SyncBar preview={preview} variantCount={variants.length} onApply={apply} />
        {result && preview.kind === "none" && (
          <p role="status" className="mb-3 flex items-center gap-2 text-[13px] text-[#4d5900]">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {result}
          </p>
        )}
        {variants.length === 0 && preview.kind === "none" ? (
          <p className="border border-dashed border-[#bfbfbf] bg-white px-5 py-5 text-[13px] text-[#666]">
            {t("variants.step.noVariants")}
          </p>
        ) : (
          <VariantsTable options={options} variants={variants} images={images} conflicts={conflicts} focusSku={focusSku} onChange={onVariants} onOptions={onOptions} onAddImages={onAddImages} selling={selling} />
        )}
      </section>
    </div>
  );
}

function StepHeader({ number, id, title, aside, children }: { number: number; id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  const t = useTranslations("products");
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div className="flex min-w-0 max-w-2xl gap-3">
        <span aria-hidden="true" className="g-heading grid h-8 w-8 shrink-0 place-items-center bg-black text-[18px] leading-none text-white">{number}</span>
        <div className="min-w-0">
          <h3 id={id} className="g-heading text-[20px] uppercase leading-8 tracking-[0.02em] text-black">
            <span className="sr-only">{t("variants.step.stepSr", { number })}</span>{title}
          </h3>
          <p className="mt-0.5 text-[13px] text-[#666]">{children}</p>
        </div>
      </div>
      {aside}
    </div>
  );
}

/** The only place variants are created or removed. Shows what will happen before anything changes. */
function SyncBar({ preview, variantCount, onApply }: { preview: GeneratePreview; variantCount: number; onApply: (variants: ProductVariant[], result: string) => void }) {
  const t = useTranslations("products");
  const tc = useTranslations("common");
  const [confirming, setConfirming] = useState(false);
  const signature = preview.kind === "apply" ? `${preview.total}-${preview.created}-${preview.removed}` : preview.kind;
  const [confirmFor, setConfirmFor] = useState(signature);
  // A different preview cancels a pending removal confirmation.
  if (confirmFor !== signature) { setConfirmFor(signature); setConfirming(false); }

  if (preview.kind === "none") return null;
  if (preview.kind === "unnamed") return <Bar tone="warning" title={t("variants.step.nameEvery")}>{t("variants.step.nameEveryHelp")}</Bar>;
  if (preview.kind === "tooMany") {
    return (
      <Bar tone="error" title={t("variants.step.tooManyTitle", { total: preview.total })}>
        {t("variants.step.tooManyHelp", { max: MAX_VARIANTS })}
      </Bar>
    );
  }
  if (preview.kind === "simple") {
    return (
      <Bar
        tone="warning"
        title={t("variants.step.noValuesTitle")}
        action={confirming ? (
          <>
            <Button size="sm" variant="danger" onClick={() => { onApply([], t("variants.step.nowSingle", { count: preview.removed })); setConfirming(false); }}>{t("variants.step.removeCount", { count: preview.removed })}</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>{tc("actions.cancel")}</Button>
          </>
        ) : <Button size="sm" variant="primary" onClick={() => setConfirming(true)}>{t("variants.step.makeSingle")}</Button>}
      >
        {t("variants.step.simpleHelp", { count: preview.removed })}
      </Bar>
    );
  }

  const counts = [
    preview.created && t("variants.step.countCreate", { count: preview.created }),
    preview.kept && variantCount && t("variants.step.countKeep", { count: preview.kept }),
    preview.removed && t("variants.step.countRemove", { count: preview.removed }),
  ].filter(Boolean).join(" · ");
  const resultText = t("variants.step.result", { parts: [preview.created && t("variants.step.resCreated", { count: preview.created }), preview.kept && variantCount && t("variants.step.resKept", { count: preview.kept }), preview.removed && t("variants.step.resRemoved", { count: preview.removed })].filter(Boolean).join(" · ") });
  const doApply = () => { onApply(preview.variants, resultText); setConfirming(false); };

  if (!preview.stale) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 border border-[#d9d9d9] bg-white px-4 py-2.5 text-[13px] text-[#333]">
        <span>{t("variants.step.partial", { kept: preview.kept, total: preview.total })}</span>
        <Button size="sm" variant="link" className="h-auto px-0" onClick={doApply}>{t("variants.step.addOthers", { count: preview.created })}</Button>
      </div>
    );
  }

  const first = variantCount === 0;
  return (
    <Bar
      tone="warning"
      title={first ? t("variants.step.readyToCreate", { count: preview.total }) : t("variants.step.outOfDate")}
      action={confirming ? (
        <>
          <Button size="sm" variant="danger" onClick={doApply}>{t("variants.step.removeAndApply", { count: preview.removed })}</Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>{tc("actions.cancel")}</Button>
        </>
      ) : (
        <Button size="sm" variant="primary" onClick={() => (preview.removed ? setConfirming(true) : doApply())}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> {first ? t("variants.step.createCount", { count: preview.total }) : t("variants.step.applyToVariants")}
        </Button>
      )}
    >
      {first ? (
        <>{t("variants.step.firstHelp")}</>
      ) : (
        <>{t.rich("variants.step.applyHelp", { counts, b: boldStrong })}</>
      )}
      {preview.createdAsDraft && <>{t.rich("variants.step.draftHelp", { b: boldStrong })}</>}
      {confirming && preview.removed > 0 && <>{t("variants.step.removedLose", { count: preview.removed })}</>}
      {preview.warning && <span className="mt-1 block text-[#8a6100]">{preview.warning}</span>}
    </Bar>
  );
}

function Bar({ tone, title, action, children }: { tone: "warning" | "error"; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("mb-3 flex flex-wrap items-center gap-x-6 gap-y-3 border border-l-4 bg-white px-4 py-3", tone === "error" ? "border-[#c20f2f]" : "border-[#d9d9d9] border-l-[#f0b800]")}>
      <div className="min-w-[220px] flex-1">
        <p className="flex items-center gap-2 text-[14px] font-semibold text-black">
          <AlertTriangle className={cn("h-4 w-4 shrink-0", tone === "error" ? "text-[#c20f2f]" : "text-[#b38900]")} aria-hidden="true" /> {title}
        </p>
        <p className="mt-0.5 text-[13px] text-[#333]">{children}</p>
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}
