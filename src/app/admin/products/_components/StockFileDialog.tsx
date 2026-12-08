"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { FileSpreadsheet, Upload } from "lucide-react";
import { AdminModal } from "@/components/admin/AdminModal";
import { Button } from "@/components/admin/ui";
import { STOCK_DOWNLOADS, stockDownloadHref } from "./StockFileButtons";
import { cn } from "@/lib/utils";

// F1 stock file: download every SKU's stock (or the template), upload an edited file, review the preview,
// then Apply. qty is the new absolute on-hand amount at the main location; SKUs not in the file never change.
// 2026-12-08 (owner): price (₸) too; an empty price or qty cell keeps that value.
const ENDPOINT = "/api/admin/inventory/stock-file";

/** A numbered step of the upload guide. */
function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold", done ? "border-black bg-black text-white" : "border-black bg-white text-black")}>{n}</span>
      <div className="min-w-0 flex-1 space-y-2 pt-0.5"><p className="font-semibold">{title}</p>{children}</div>
    </li>
  );
}
const MAX_BYTES = 2 * 1024 * 1024;

interface Change { variantId: string; sku: string; fileSku?: string; product: string; from: number; to: number }
interface PriceChange { variantId: string; sku: string; fileSku?: string; product: string; fromMinor: string | null; toMinor: string; clearsCompareAt: boolean }
interface Preview {
  changes: Change[];
  priceChanges: PriceChange[];
  unchanged: number;
  unknown: string[];
  invalid: { line: number; sku: string; raw: string; reason: string }[];
  duplicates: string[];
  belowReserved: { sku: string; reserved: number; to: number }[];
}
interface ApplyResult { applied: number; pricesApplied: number; conflicts: string[] }
type State =
  | { step: "idle" }
  | { step: "previewing" }
  | { step: "preview"; file: File; rows: number; preview: Preview }
  | { step: "applying"; file: File; rows: number; preview: Preview }
  | { step: "done"; result: ApplyResult; preview: Preview };

async function errorMessage(response: Response, fallback: string) {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    return body.error?.message || fallback;
  } catch { return fallback; }
}

const th = "border-b border-[#d9d9d9] px-2 py-1.5 text-left text-[12px] font-medium uppercase tracking-[0.04em] text-[#666]";
const td = "border-b border-[#eee] px-2 py-1.5 align-top";

function Section({ title, count, tone = "neutral", children }: { title: string; count: number; tone?: "neutral" | "warn"; children: React.ReactNode }) {
  const format = useAdminFormat();
  if (!count) return null;
  return (
    <section className="space-y-2">
      <h3 className={cn("text-[13px] font-semibold uppercase tracking-[0.04em]", tone === "warn" ? "text-[#a30d28]" : "text-black")}>
        {title} <span className="font-normal text-[#666]">({format.number(count)})</span>
      </h3>
      {children}
    </section>
  );
}

function SkuList({ skus }: { skus: string[] }) {
  return <p className="break-words font-mono text-[13px] text-[#333]">{skus.join(", ")}</p>;
}

// Opened from the Products header's Upload icon (owner 2026-12-05): three steps — get a file, change qty, drop it
// here — then the preview and Apply.
export function StockFileDialog({ onClose, onApplied }: { onClose: () => void; onApplied: () => void }) {
  const t = useTranslations("products");
  const format = useAdminFormat();
  const n = (value: number) => format.number(value);
  const [state, setState] = useState<State>({ step: "idle" });
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const close = () => {
    if (state.step === "applying") return;
    setState({ step: "idle" }); setError(""); onClose();
  };

  const upload = (file: File) => {
    if (state.step === "previewing" || state.step === "applying") return;
    setError("");
    setState({ step: "previewing" });
    void checkFile(file);
  };
  // Async only: every state update happens after an await or in a rejected-file branch.
  const checkFile = async (file: File) => {
    await Promise.resolve();
    if (!/\.(csv|xlsx)$/i.test(file.name)) { setState({ step: "idle" }); setError(t("stockFile.errors.type")); return; }
    if (file.size > MAX_BYTES) { setState({ step: "idle" }); setError(t("stockFile.errors.size")); return; }
    const form = new FormData();
    form.append("mode", "preview");
    form.append("file", file);
    try {
      const response = await fetch(ENDPOINT, { method: "POST", body: form, cache: "no-store" });
      if (!response.ok) throw new Error(await errorMessage(response, t("stockFile.errors.checkHttp", { status: response.status })));
      const body = (await response.json()) as { rows: number; preview: Preview };
      setState({ step: "preview", file, rows: body.rows, preview: body.preview });
    } catch (failure) {
      setState({ step: "idle" });
      setError(failure instanceof Error ? failure.message : t("stockFile.errors.check"));
    }
  };

  const apply = async () => {
    if (state.step !== "preview") return;
    setError("");
    setState({ ...state, step: "applying" });
    const form = new FormData();
    form.append("mode", "apply");
    form.append("file", state.file);
    // The on-hand amounts shown in this preview: stock that moved since is reported, not overwritten.
    form.append("expected", JSON.stringify(Object.fromEntries(state.preview.changes.map((change) => [change.variantId, change.from]))));
    // The same for prices: a price changed since this preview is reported, not overwritten.
    form.append("expectedPrices", JSON.stringify(Object.fromEntries(state.preview.priceChanges.map((change) => [change.variantId, change.fromMinor]))));
    try {
      const response = await fetch(ENDPOINT, { method: "POST", body: form, cache: "no-store" });
      if (!response.ok) throw new Error(await errorMessage(response, t("stockFile.errors.saveHttp", { status: response.status })));
      const result = (await response.json()) as ApplyResult;
      setState({ step: "done", result, preview: state.preview });
      onApplied();
    } catch (failure) {
      setState({ ...state, step: "preview" });
      setError(failure instanceof Error ? failure.message : t("stockFile.errors.save"));
    }
  };

  const preview = state.step === "preview" || state.step === "applying" || state.step === "done" ? state.preview : null;
  const skipped = preview ? preview.unknown.length + preview.invalid.length + preview.duplicates.length + preview.belowReserved.length : 0;
  const changeCount = preview ? preview.changes.length + preview.priceChanges.length : 0;
  const tenge = (minor: string | null) => (minor === null ? "—" : format.kzt(Number(minor) / 100));

  return (
    <AdminModal isOpen onClose={close} title={t("stockFile.title")} subtitle={preview ? t("stockFile.subtitlePreview") : t("stockFile.subtitle")} maxWidth="3xl">
      {/* A file dropped anywhere in the window (not only on the drop zone) must not open in the browser tab. */}
      <div className="space-y-6 font-sans text-[14px] text-black" onDragOver={(event) => event.preventDefault()} onDrop={(event) => event.preventDefault()}>
        {!preview && (
          <ol className="space-y-5">
            <Step n={1} title={t("stockFile.step1")}>
              <div className="flex flex-wrap gap-2">
                {STOCK_DOWNLOADS.map(item => (["xlsx", "csv"] as const).map(format => (
                  <a key={item.key + format} href={stockDownloadHref(format, item.template)} download
                    className="inline-flex items-center gap-1.5 border border-[#d9d9d9] px-2.5 py-1.5 text-[13px] hover:border-black">
                    <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> {t("stockFile.downloadLink", { file: t(`stockFile.downloads.${item.key}.label`), format: format === "xlsx" ? "Excel" : "CSV" })}
                  </a>
                )))}
              </div>
              <p className="text-[13px] text-[#666]">{t("stockFile.step1Hint")}</p>
            </Step>
            <Step n={2} title={t("stockFile.step2")}>
              <p className="text-[13px] text-[#666]">
                {t("stockFile.step2Hint")}
              </p>
            </Step>
            <Step n={3} title={t("stockFile.step3")}>
              <button type="button" disabled={state.step === "previewing"}
                onClick={() => input.current?.click()}
                onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); setDragging(false); const file = event.dataTransfer.files?.[0]; if (file) upload(file); }}
                className={cn("flex w-full flex-col items-center gap-2 border-2 border-dashed px-4 py-8 text-center transition-colors",
                  dragging ? "border-black bg-[#f2f2f2]" : "border-[#bfbfbf] bg-white hover:border-black")}>
                <Upload className="h-6 w-6" aria-hidden="true" />
                <span className="font-semibold">{state.step === "previewing" ? t("stockFile.checking") : t("stockFile.drop")}</span>
                <span className="text-[12px] text-[#666]">{t("stockFile.dropHint", { rows: n(5000) })}</span>
              </button>
              <input ref={input} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" tabIndex={-1} aria-hidden="true"
                onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) upload(file); }} />
            </Step>
          </ol>
        )}

        {error && <p role="alert" className="border border-[#a30d28] bg-[#fdf2f4] px-3 py-2 text-[#a30d28]">{error}</p>}

        {state.step === "done" && (
          <div role="status" className="space-y-1 border border-black bg-[#f7f7f7] px-3 py-2">
            <p className="font-semibold">{t("stockFile.applied", { count: state.result.applied, formatted: n(state.result.applied) })}</p>
            {state.result.pricesApplied > 0 && <p className="font-semibold">{t("stockFile.pricesApplied", { count: state.result.pricesApplied, formatted: n(state.result.pricesApplied) })}</p>}
            {state.result.conflicts.length > 0 && (
              <p className="text-[#a30d28]">{t("stockFile.conflicts")} <span className="font-mono">{state.result.conflicts.join(", ")}</span></p>
            )}
            {skipped > 0 && <p className="text-[#666]">{t("stockFile.skipped", { count: skipped, formatted: n(skipped) })}</p>}
            <div className="flex gap-2 pt-2">
              <Button variant="outline" onClick={() => { setState({ step: "idle" }); setError(""); }}>{t("stockFile.uploadAnother")}</Button>
              <Button variant="primary" onClick={close}>{t("stockFile.done")}</Button>
            </div>
          </div>
        )}

        {preview && (
          <div className="space-y-5">
            {state.step !== "done" && (
              <p aria-live="polite">
                {"rows" in state ? t("stockFile.rowsRead", { count: state.rows, formatted: n(state.rows) }) + " " : ""}
                {t.rich(skipped ? "stockFile.summaryProblems" : "stockFile.summary", {
                  changes: n(changeCount), unchanged: n(preview.unchanged), skipped: n(skipped),
                  b: (chunks) => <strong>{chunks}</strong>, warn: (chunks) => <span className="text-[#a30d28]">{chunks}</span>,
                })}
              </p>
            )}

            <Section title={t("stockFile.changes")} count={preview.changes.length}>
              <div className="max-h-72 overflow-auto border border-[#eee]">
                <table className="w-full border-collapse text-[13px]">
                  <thead className="sticky top-0 bg-white"><tr><th className={th}>SKU</th><th className={th}>{t("fields.product")}</th><th className={cn(th, "text-right")}>{t("stockFile.old")}</th><th className={cn(th, "text-right")}>{t("stockFile.new")}</th></tr></thead>
                  <tbody>
                    {preview.changes.map((change) => (
                      <tr key={change.variantId}>
                        <td className={cn(td, "font-mono")}>{change.sku}{change.fileSku && <span className="block text-[12px] text-[#666]">{t("stockFile.fileSku", { sku: change.fileSku })}</span>}</td>
                        <td className={td}>{change.product}</td>
                        <td className={cn(td, "text-right tabular-nums text-[#666]")}>{change.from}</td>
                        <td className={cn(td, "text-right font-semibold tabular-nums")}>{change.to}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            <Section title={t("stockFile.priceChanges")} count={preview.priceChanges.length}>
              <div className="max-h-72 overflow-auto border border-[#eee]">
                <table className="w-full border-collapse text-[13px]">
                  <thead className="sticky top-0 bg-white"><tr><th className={th}>SKU</th><th className={th}>{t("fields.product")}</th><th className={cn(th, "text-right")}>{t("stockFile.old")}</th><th className={cn(th, "text-right")}>{t("stockFile.new")}</th></tr></thead>
                  <tbody>
                    {preview.priceChanges.map((change) => (
                      <tr key={change.variantId}>
                        <td className={cn(td, "font-mono")}>{change.sku}{change.fileSku && <span className="block text-[12px] text-[#666]">{t("stockFile.fileSku", { sku: change.fileSku })}</span>}</td>
                        <td className={td}>{change.product}</td>
                        <td className={cn(td, "whitespace-nowrap text-right tabular-nums text-[#666]")}>{tenge(change.fromMinor)}</td>
                        <td className={cn(td, "whitespace-nowrap text-right font-semibold tabular-nums")}>
                          {tenge(change.toMinor)}
                          {change.clearsCompareAt && <span className="block text-[12px] font-normal text-[#666]">{t("stockFile.compareCleared")}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            <Section title={t("stockFile.unknown")} count={preview.unknown.length} tone="warn"><SkuList skus={preview.unknown} /></Section>

            <Section title={t("stockFile.invalid")} count={preview.invalid.length} tone="warn">
              <div className="max-h-48 overflow-auto border border-[#eee]">
                <table className="w-full border-collapse text-[13px]">
                  <thead className="sticky top-0 bg-white"><tr><th className={th}>{t("stockFile.line")}</th><th className={th}>SKU</th><th className={th}>{t("stockFile.value")}</th><th className={th}>{t("stockFile.problem")}</th></tr></thead>
                  <tbody>
                    {preview.invalid.map((row) => (
                      <tr key={row.line}><td className={cn(td, "tabular-nums")}>{row.line}</td><td className={cn(td, "font-mono")}>{row.sku || "—"}</td><td className={cn(td, "font-mono")}>{row.raw || "—"}</td><td className={td}>{row.reason}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            <Section title={t("stockFile.duplicates")} count={preview.duplicates.length} tone="warn"><SkuList skus={preview.duplicates} /></Section>

            <Section title={t("stockFile.belowReserved")} count={preview.belowReserved.length} tone="warn">
              <ul className="space-y-0.5 text-[13px]">
                {preview.belowReserved.map((row) => <li key={row.sku}><span className="font-mono">{row.sku}</span>: {t("stockFile.belowReservedRow", { to: row.to, reserved: row.reserved })}</li>)}
              </ul>
            </Section>

            {state.step !== "done" && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#eee] pt-4">
                <Button variant="ghost" disabled={state.step === "applying"} onClick={() => { setState({ step: "idle" }); setError(""); }}>{t("stockFile.chooseAnother")}</Button>
                <Button variant="primary" loading={state.step === "applying"} disabled={!changeCount} onClick={apply}>
                  {t("stockFile.apply", { count: changeCount, formatted: n(changeCount) })}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </AdminModal>
  );
}
