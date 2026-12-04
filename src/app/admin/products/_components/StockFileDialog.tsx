"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { AdminModal } from "@/components/admin/AdminModal";
import { Button, buttonClass } from "@/components/admin/ui";
import { controlRadius } from "@/components/admin/ui/shape";
import { cn } from "@/lib/utils";

// F1 stock file: download every SKU's stock (or the template), upload an edited file, review the preview,
// then Apply. qty is the new absolute on-hand amount at the main location; SKUs not in the file never change.
const ENDPOINT = "/api/admin/inventory/stock-file";
const MAX_BYTES = 2 * 1024 * 1024;

type Format = "xlsx" | "csv";
export type StockFileIntent = "download" | "template" | "upload";
interface Change { variantId: string; sku: string; fileSku?: string; product: string; from: number; to: number }
interface Preview {
  changes: Change[];
  unchanged: number;
  unknown: string[];
  invalid: { line: number; sku: string; raw: string; reason: string }[];
  duplicates: string[];
  belowReserved: { sku: string; reserved: number; to: number }[];
}
interface ApplyResult { applied: number; conflicts: string[] }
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
  if (!count) return null;
  return (
    <section className="space-y-2">
      <h3 className={cn("text-[13px] font-semibold uppercase tracking-[0.04em]", tone === "warn" ? "text-[#a30d28]" : "text-black")}>
        {title} <span className="font-normal text-[#666]">({count.toLocaleString("en-US")})</span>
      </h3>
      {children}
    </section>
  );
}

function SkuList({ skus }: { skus: string[] }) {
  return <p className="break-words font-mono text-[13px] text-[#333]">{skus.join(", ")}</p>;
}

// Opened from the Products header: Download stock / Download template (pick the format here) or Upload stock
// (the header already picked the file; its preview starts at once).
export function StockFileDialog({ intent, initialFile, onClose, onApplied }: { intent: StockFileIntent; initialFile?: File; onClose: () => void; onApplied: () => void }) {
  const [format, setFormat] = useState<Format>("xlsx");
  const [state, setState] = useState<State>(initialFile ? { step: "previewing" } : { step: "idle" });
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const close = () => {
    if (state.step === "applying") return;
    setState({ step: "idle" }); setError(""); onClose();
  };

  const upload = (file: File) => {
    setError("");
    setState({ step: "previewing" });
    void checkFile(file);
  };
  // Async only: every state update happens after an await or in a rejected-file branch.
  const checkFile = async (file: File) => {
    await Promise.resolve();
    if (!/\.(csv|xlsx)$/i.test(file.name)) { setState({ step: "idle" }); setError("Upload a .csv or .xlsx file."); return; }
    if (file.size > MAX_BYTES) { setState({ step: "idle" }); setError("The file is larger than 2 MB."); return; }
    const form = new FormData();
    form.append("mode", "preview");
    form.append("file", file);
    try {
      const response = await fetch(ENDPOINT, { method: "POST", body: form, cache: "no-store" });
      if (!response.ok) throw new Error(await errorMessage(response, `The file could not be checked (HTTP ${response.status}).`));
      const body = (await response.json()) as { rows: number; preview: Preview };
      setState({ step: "preview", file, rows: body.rows, preview: body.preview });
    } catch (failure) {
      setState({ step: "idle" });
      setError(failure instanceof Error ? failure.message : "The file could not be checked.");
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
    try {
      const response = await fetch(ENDPOINT, { method: "POST", body: form, cache: "no-store" });
      if (!response.ok) throw new Error(await errorMessage(response, `Stock could not be saved (HTTP ${response.status}).`));
      const result = (await response.json()) as ApplyResult;
      setState({ step: "done", result, preview: state.preview });
      onApplied();
    } catch (failure) {
      setState({ ...state, step: "preview" });
      setError(failure instanceof Error ? failure.message : "Stock could not be saved.");
    }
  };

  const started = useRef(false);
  useEffect(() => {
    if (!initialFile || started.current) return;
    started.current = true;
    void checkFile(initialFile);
  }, [initialFile]);

  const preview = state.step === "preview" || state.step === "applying" || state.step === "done" ? state.preview : null;
  const skipped = preview ? preview.unknown.length + preview.invalid.length + preview.duplicates.length + preview.belowReserved.length : 0;

  return (
    <AdminModal isOpen onClose={close} title="Stock file" subtitle="Set on-hand stock for many SKUs from an Excel or CSV file." maxWidth="3xl">
      <div className="space-y-6 font-sans text-[14px] text-black">
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="File format" className="inline-flex">
              {(["xlsx", "csv"] as const).map((option, index) => (
                <button key={option} type="button" aria-pressed={format === option} onClick={() => setFormat(option)}
                  className={cn("h-9 border px-3 text-[13px] font-medium uppercase", controlRadius, index > 0 && "-ml-px",
                    format === option ? "z-[1] border-black bg-black text-white" : "border-[#d9d9d9] bg-white text-black hover:border-black")}>
                  .{option}
                </button>
              ))}
            </div>
            <a href={`${ENDPOINT}?format=${format}`} className={buttonClass({ variant: intent === "download" ? "primary" : "outline" })} download>
              <Download className="h-4 w-4" aria-hidden="true" /> Download stock
            </a>
            <a href={`${ENDPOINT}?format=${format}&template=1`} className={buttonClass({ variant: intent === "template" ? "primary" : "outline" })} download>
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Download template
            </a>
            <Button variant={intent === "upload" ? "primary" : "outline"} loading={state.step === "previewing"} disabled={state.step === "applying"} onClick={() => input.current?.click()}>
              <Upload className="h-4 w-4" aria-hidden="true" /> Upload stock
            </Button>
            <input ref={input} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" tabIndex={-1} aria-hidden="true"
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) upload(file); }} />
          </div>
          <p className="text-[13px] text-[#666]">
            Columns: <code className="bg-[#f2f2f2] px-1">sku</code>, <code className="bg-[#f2f2f2] px-1">qty</code> (the new on-hand amount, e.g. 7 sets stock to 7). The product column is ignored.
            Only SKUs in the file change. Up to 5,000 rows and 2 MB. Nothing is saved until you click Apply.
          </p>
        </section>

        {error && <p role="alert" className="border border-[#a30d28] bg-[#fdf2f4] px-3 py-2 text-[#a30d28]">{error}</p>}

        {state.step === "done" && (
          <div role="status" className="space-y-1 border border-black bg-[#f7f7f7] px-3 py-2">
            <p className="font-semibold">{state.result.applied.toLocaleString("en-US")} {state.result.applied === 1 ? "SKU" : "SKUs"} updated.</p>
            {state.result.conflicts.length > 0 && (
              <p className="text-[#a30d28]">Not saved because the stock changed since the preview (reload and upload again): <span className="font-mono">{state.result.conflicts.join(", ")}</span></p>
            )}
            {skipped > 0 && <p className="text-[#666]">{skipped.toLocaleString("en-US")} rows with problems were skipped.</p>}
          </div>
        )}

        {preview && (
          <div className="space-y-5">
            {state.step !== "done" && (
              <p aria-live="polite">
                {"rows" in state ? `${state.rows.toLocaleString("en-US")} rows read. ` : ""}
                <strong>{preview.changes.length.toLocaleString("en-US")}</strong> to change, {preview.unchanged.toLocaleString("en-US")} unchanged
                {skipped ? <>, <span className="text-[#a30d28]">{skipped.toLocaleString("en-US")} with problems (skipped)</span></> : null}.
              </p>
            )}

            <Section title="Changes" count={preview.changes.length}>
              <div className="max-h-72 overflow-auto border border-[#eee]">
                <table className="w-full border-collapse text-[13px]">
                  <thead className="sticky top-0 bg-white"><tr><th className={th}>SKU</th><th className={th}>Product</th><th className={cn(th, "text-right")}>Old</th><th className={cn(th, "text-right")}>New</th></tr></thead>
                  <tbody>
                    {preview.changes.map((change) => (
                      <tr key={change.variantId}>
                        <td className={cn(td, "font-mono")}>{change.sku}{change.fileSku && <span className="block text-[12px] text-[#666]">file: {change.fileSku}</span>}</td>
                        <td className={td}>{change.product}</td>
                        <td className={cn(td, "text-right tabular-nums text-[#666]")}>{change.from}</td>
                        <td className={cn(td, "text-right font-semibold tabular-nums")}>{change.to}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            <Section title="Unknown SKUs" count={preview.unknown.length} tone="warn"><SkuList skus={preview.unknown} /></Section>

            <Section title="Invalid rows" count={preview.invalid.length} tone="warn">
              <div className="max-h-48 overflow-auto border border-[#eee]">
                <table className="w-full border-collapse text-[13px]">
                  <thead className="sticky top-0 bg-white"><tr><th className={th}>Line</th><th className={th}>SKU</th><th className={th}>qty</th><th className={th}>Problem</th></tr></thead>
                  <tbody>
                    {preview.invalid.map((row) => (
                      <tr key={row.line}><td className={cn(td, "tabular-nums")}>{row.line}</td><td className={cn(td, "font-mono")}>{row.sku || "—"}</td><td className={cn(td, "font-mono")}>{row.raw || "—"}</td><td className={td}>{row.reason}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            <Section title="Duplicate SKUs (listed more than once, not changed)" count={preview.duplicates.length} tone="warn"><SkuList skus={preview.duplicates} /></Section>

            <Section title="Below reserved (orders hold more units, not changed)" count={preview.belowReserved.length} tone="warn">
              <ul className="space-y-0.5 text-[13px]">
                {preview.belowReserved.map((row) => <li key={row.sku}><span className="font-mono">{row.sku}</span>: new {row.to}, reserved {row.reserved}</li>)}
              </ul>
            </Section>

            {state.step !== "done" && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#eee] pt-4">
                <Button variant="ghost" disabled={state.step === "applying"} onClick={() => { setState({ step: "idle" }); setError(""); }}>Cancel</Button>
                <Button variant="primary" loading={state.step === "applying"} disabled={!preview.changes.length} onClick={apply}>
                  Apply {preview.changes.length.toLocaleString("en-US")} {preview.changes.length === 1 ? "change" : "changes"}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </AdminModal>
  );
}
