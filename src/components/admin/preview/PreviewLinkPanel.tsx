"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, RefreshCw } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { PreviewLinkError, getPreviewLink, regeneratePreviewLink, revokePreviewLink, type PreviewKind, type PreviewLink } from "./preview-link-client";

type Lang = "en" | "ru" | "kk";
type Busy = "loading" | "regenerate" | "revoke" | "create" | null;

export interface PreviewLinkPanelProps {
  kind: PreviewKind;
  id: string | null;
  status: "draft" | "published" | "archived";
  lang?: Lang;
  /** Called with the full shareable URL (or null) whenever it changes, to feed the phone frame. */
  onLink?: (url: string | null) => void;
}

export function PreviewLinkPanel({ kind, id, status, lang = "en", onLink }: PreviewLinkPanelProps) {
  const t = useTranslations("preview");
  const [link, setLink] = useState<PreviewLink | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  // A failed request keeps the raw failure, so its text follows the admin language at render time.
  const [error, setError] = useState<{ failure: unknown } | "copy" | null>(null);
  const [copied, setCopied] = useState(false);
  const active = id !== null;

  // Fixed client messages are translated; a server-supplied message is shown as it came.
  const message = (failure: unknown): string => {
    if (failure instanceof PreviewLinkError && failure.code !== "server") return t(`errors.${failure.code}`, { status: failure.status ?? 0 });
    return failure instanceof Error ? failure.message : t("link.genericError");
  };

  // The token does not depend on the language, so a language switch only rebuilds the URL (no refetch, no race with Regenerate).
  const url = link ? `${window.location.origin}/${lang}/preview/${link.token}` : null;

  // Loading and resetting on a target change are the point of this effect.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setError(null);
    setCopied(false);
    if (!active || id === null) {
      setLink(null);
      setBusy(null);
      return;
    }
    let cancelled = false;
    setBusy("loading");
    getPreviewLink(kind, id).then(
      (found) => { if (!cancelled) { setLink(found); setBusy(null); } },
      (failure) => { if (!cancelled) { setLink(null); setError({ failure }); setBusy(null); } },
    );
    return () => { cancelled = true; };
  }, [kind, id, active]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => { onLink?.(url); }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(mode: Exclude<Busy, null | "loading">, action: () => Promise<PreviewLink | null>) {
    setBusy(mode);
    setError(null);
    setCopied(false);
    try { setLink(await action()); } catch (failure) { setError({ failure }); }
    setBusy(null);
  }

  function regenerate() {
    if (id === null) return;
    if (!confirm(t("link.confirmRegenerate"))) return;
    void run("regenerate", () => regeneratePreviewLink(kind, id));
  }

  function revoke() {
    if (id === null) return;
    if (!confirm(t("link.confirmRevoke"))) return;
    void run("revoke", async () => { await revokePreviewLink(kind, id); return null; });
  }

  function create() {
    if (id === null) return;
    void run("create", () => getPreviewLink(kind, id));
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError("copy");
    }
  }

  const note = status === "draft" ? t("link.noteDraft") : t("link.noteOther");
  let body;
  if (id === null) body = <p className="text-[13px] text-[#4d4d4d]">{t("link.saveFirst")}</p>;
  else body = (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-[#4d4d4d]">{note}</p>
      {busy === "loading" && <p role="status" className="text-[13px] text-[#4d4d4d]">{t("link.loading")}</p>}
      {url ? (
        <>
          <div className="flex gap-2">
            <input
              readOnly
              value={url}
              aria-label={t("link.title")}
              onFocus={(event) => event.currentTarget.select()}
              className="h-10 min-w-0 flex-1 border border-[#d9d9d9] bg-[#f2f2f2] px-3 text-[13px] text-black"
            />
            <Button type="button" variant="outline" onClick={copy} disabled={busy !== null}>
              {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {copied ? t("link.copied") : t("link.copy")}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={regenerate} loading={busy === "regenerate"} disabled={busy !== null}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t("link.regenerate")}
            </Button>
            <Button type="button" variant="danger" size="sm" onClick={revoke} loading={busy === "revoke"} disabled={busy !== null}>{t("link.revoke")}</Button>
          </div>
        </>
      ) : busy !== "loading" && (
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={create} loading={busy === "create"} disabled={busy !== null}>{t("link.create")}</Button>
        </div>
      )}
      {error && <p role="alert" className="text-[13px] text-[#c20f2f]">{error === "copy" ? t("link.copyFailed") : message(error.failure)}</p>}
    </div>
  );

  return (
    <section aria-label={t("link.title")} className="flex flex-col gap-2">
      <h3 className="text-[13px] font-medium uppercase tracking-[0.04em] text-black">{t("link.title")}</h3>
      {body}
    </section>
  );
}
