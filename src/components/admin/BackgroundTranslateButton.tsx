"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

interface Job { id: string; status: "queued" | "running" | "done" | "failed"; filled: number; remaining: number | null; error: string | null; createdAt: string; finishedAt: string | null }
const DAY_MS = 24 * 60 * 60 * 1000;
const POLL_MS = 4000;

/**
 * Owner 2026-12-13: translates the SAVED product into RU and KZ on the server (the worker), so the editor can be closed.
 * Staff come back, reload the product and review the RU/KZ tabs; only empty fields are filled.
 */
export function BackgroundTranslateButton({ productKey, dirty, onReload }: { productKey: string; dirty: boolean; onReload: () => void }) {
  const t = useTranslations("common.autoTranslate.background");
  const [job, setJob] = useState<Job | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const openedAt = useRef(Date.now());
  const url = `/api/admin/translate/jobs?kind=product&key=${encodeURIComponent(productKey)}`;

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(url, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { job?: Job | null } | null;
      if (res.ok && data) setJob(data.job ?? null);
    } catch { /* offline: the next poll retries */ }
  }, [url]);

  useEffect(() => { void refresh(); }, [refresh]);
  const active = job?.status === "queued" || job?.status === "running";
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => { void refresh(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [active, refresh]);

  const start = async () => {
    if (dirty && !window.confirm(t("confirmUnsaved"))) return;
    setStarting(true); setError("");
    try {
      const res = await fetch("/api/admin/translate/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "product", key: productKey }) });
      const data = (await res.json().catch(() => null)) as { job?: Job; error?: { message?: string } } | null;
      if (!res.ok || !data?.job) throw new Error(data?.error?.message || t("unavailable"));
      setJob(data.job);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("unavailable"));
    } finally { setStarting(false); }
  };

  const finishedAt = job?.finishedAt ? Date.parse(job.finishedAt) : 0;
  const finishedHere = job?.status === "done" && finishedAt > openedAt.current;
  const recent = job && job.finishedAt && Date.now() - finishedAt < DAY_MS;
  let message = error;
  if (!message && job) {
    if (job.status === "queued") message = t("queued");
    else if (job.status === "running") message = t("running", { count: job.filled });
    else if (finishedHere) message = t("done", { count: job.filled });
    else if (job.status === "done" && recent && job.filled > 0) message = t("doneEarlier", { count: job.filled, time: new Date(finishedAt).toLocaleString() });
    else if (job.status === "failed" && recent) message = t("failed", { error: job.error ?? "" });
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={start} disabled={starting || active} className="g-btn g-btn--secondary g-btn--sm gap-1.5 disabled:opacity-50">
        {starting ? t("starting") : t("button")}
      </button>
      {finishedHere && (
        <button type="button" className="g-btn g-btn--secondary g-btn--sm" onClick={() => { if (!dirty || window.confirm(t("confirmReload"))) onReload(); }}>{t("reload")}</button>
      )}
      {message && <span role="status" className="text-xs text-neutral-600">{message}</span>}
    </div>
  );
}
