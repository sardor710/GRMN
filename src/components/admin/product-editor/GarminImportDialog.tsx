"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { EditorDialog } from "./EditorDialog";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass, type ProductDraft } from "./shared";

interface GarminImportDialogProps {
  open: boolean;
  onClose: () => void;
  /** True when the editor already holds data that applying a draft would overwrite. */
  formHasData: boolean;
  onApply: (draft: ProductDraft) => void;
}

interface ImportResult {
  draft: ProductDraft;
  warnings: string[];
}

/** Message key of the progress line for the seconds spent so far. */
const progressHint = (seconds: number, downloading: boolean) => {
  if (seconds < 6) return "garminImport.progressFetch";
  if (seconds < 10 || !downloading) return "garminImport.progressRead";
  return "garminImport.progressPhotos";
};

export function GarminImportDialog({ open, onClose, formHasData, onApply }: GarminImportDialogProps) {
  const t = useTranslations("products");
  const tc = useTranslations("common");
  const [url, setUrl] = useState("");
  const [downloadImages, setDownloadImages] = useState(true);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(timer);
  }, [busy]);

  const close = () => {
    abortRef.current?.abort();
    onClose();
  };

  const runImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setResult(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setElapsed(0);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/import/garmin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), downloadImages }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as Partial<ImportResult> & { error?: string };
      if (!res.ok || !data.draft) {
        setError(
          res.status === 401
            ? t("garminImport.errorSession")
            : data.error || t("garminImport.errorHttp", { status: String(res.status) }),
        );
        return;
      }
      setResult({ draft: data.draft, warnings: data.warnings || [] });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") setError(t("garminImport.cancelled"));
      else setError(err instanceof Error ? err.message : t("garminImport.failed"));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const apply = () => {
    if (!result) return;
    if (formHasData && !window.confirm(t("garminImport.confirmReplace"))) {
      return;
    }
    onApply(result.draft);
    setResult(null);
    setUrl("");
    onClose();
  };

  const draft = result?.draft;

  return (
    <EditorDialog
      open={open}
      onClose={close}
      title={t("garminImport.title")}
      subtitle={t("garminImport.subtitle")}
      footer={
        <>
          <button type="button" onClick={close} className={secondaryButtonClass}>
            {busy ? t("garminImport.cancelImport") : tc("actions.close")}
          </button>
          {result && (
            <button type="button" onClick={apply} className={primaryButtonClass}>
              {t("garminImport.apply")}
            </button>
          )}
        </>
      }
    >
      <form onSubmit={runImport} className="space-y-4">
        <div>
          <label className={labelClass} htmlFor="garmin-url">
            {t("garminImport.link")}
          </label>
          <input
            id="garmin-url"
            type="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={"https://www.garmin.com/en-US/p/1953453" /* i18n-ignore: example URL */}
            disabled={busy}
            className={`mt-1 ${inputClass} font-mono`}
          />
        </div>
        <label className="flex items-center gap-2 text-[13px] text-black">
            <input
              type="checkbox"
              checked={downloadImages}
              onChange={(e) => setDownloadImages(e.target.checked)}
              disabled={busy}
              className="h-4 w-4 accent-black"
            />
            {t("garminImport.downloadPhotos")}
          </label>
        <button type="submit" disabled={busy || !url.trim()} className={primaryButtonClass}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          {busy ? t("garminImport.importing") : result ? t("garminImport.importAgain") : t("garminImport.import")}
        </button>
      </form>

      {busy && (
        <div className="mt-4 border border-garmin-control bg-muted p-3 text-xs text-black" role="status" aria-live="polite">
          <div className="flex items-center justify-between">
            <span>{t(progressHint(elapsed, downloadImages))}</span>
            <span className="tabular-nums">{t("garminImport.seconds", { seconds: elapsed })}</span>
          </div>
          <progress className="mt-2 h-1 w-full accent-garmin-blue" aria-label={t("garminImport.inProgress")} />
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 flex items-start gap-2 border border-garmin-error bg-white p-3 text-xs text-garmin-error">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      {draft && (
        <div className="mt-4 space-y-3 border border-border p-4">
          <div className="flex items-start gap-3">
            {draft.image && (
              // eslint-disable-next-line @next/next/no-img-element -- imported photo preview
              <img src={draft.image} alt="" className="h-20 w-20 shrink-0 border border-border object-contain p-1" />
            )}
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-xs text-black">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> {t("garminImport.draftReady")}
              </p>
              <p className="g-heading text-[18px] leading-tight text-black">{draft.name}</p>
              <p className="text-xs text-muted-foreground">
                {[draft.family, draft.category, draft.subCategory].filter(Boolean).join(" · ")}
              </p>
              <p className="mt-1 text-[13px] text-black">{t("garminImport.priceNotSet")}</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            {[
              [t("fields.variants"), draft.variants?.length ?? 0],
              [t("fields.photos"), draft.images?.length ?? 0],
              [t("garminImport.specGroups"), draft.specGroups?.length ?? 0],
              [t("fields.inTheBox"), draft.inTheBox?.length ?? 0],
            ].map(([label, value]) => (
              <div key={label} className="border border-border bg-neutral-50 px-2 py-1.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-[16px] font-medium text-black">{value}</dd>
              </div>
            ))}
          </dl>
          {(draft.options?.length ?? 0) > 0 && (
            <div>
              <p className={labelClass}>{t("garminImport.options")}</p>
              <ul className="mt-1 space-y-0.5 text-xs text-neutral-700">
                {draft.options?.map((o) => (
                  <li key={o.id}>
                    <strong className="text-black">{o.name}</strong> ({o.values.length}):{" "}
                    {o.values.map((v) => v.label).join(", ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.warnings.length > 0 && (
            <details className="border border-garmin-badge-gold bg-garmin-badge-gold/20 p-2 text-xs text-black">
              <summary className="cursor-pointer font-semibold">
                {t("garminImport.warnings", { count: result.warnings.length })}
              </summary>
              <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5">
                {result.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </EditorDialog>
  );
}
