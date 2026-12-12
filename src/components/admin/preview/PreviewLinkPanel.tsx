"use client";

import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { getPreviewLink, regeneratePreviewLink, revokePreviewLink, type PreviewKind, type PreviewLink } from "./preview-link-client";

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

const message = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");

export function PreviewLinkPanel({ kind, id, status, lang = "en", onLink }: PreviewLinkPanelProps) {
  const [link, setLink] = useState<PreviewLink | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const active = status === "draft" && id !== null;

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
      (failure) => { if (!cancelled) { setLink(null); setError(message(failure)); setBusy(null); } },
    );
    return () => { cancelled = true; };
  }, [kind, id, active]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => { onLink?.(url); }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(mode: Exclude<Busy, null | "loading">, action: () => Promise<PreviewLink | null>) {
    setBusy(mode);
    setError(null);
    setCopied(false);
    try { setLink(await action()); } catch (failure) { setError(message(failure)); }
    setBusy(null);
  }

  function regenerate() {
    if (id === null) return;
    if (!confirm("Generate a new preview link? The old link will stop working for anyone who has it.")) return;
    void run("regenerate", () => regeneratePreviewLink(kind, id));
  }

  function revoke() {
    if (id === null) return;
    if (!confirm("Revoke the preview link? Anyone using it will lose access until you create a new one.")) return;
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
      setError("Could not copy automatically. Select the link and copy it manually.");
    }
  }

  let body;
  if (status === "published") body = <p className="text-[13px] text-[#4d4d4d]">No preview link needed: this item is published, so it is visible on the site.</p>;
  else if (status === "archived") body = <p className="text-[13px] text-[#4d4d4d]">Archived items have no preview link.</p>;
  else if (id === null) body = <p className="text-[13px] text-[#4d4d4d]">Save the draft first to get a preview link.</p>;
  else body = (
    <div className="flex flex-col gap-3">
      {busy === "loading" && <p role="status" className="text-[13px] text-[#4d4d4d]">Loading preview link...</p>}
      {url ? (
        <>
          <div className="flex gap-2">
            <input
              readOnly
              value={url}
              aria-label="Preview link"
              onFocus={(event) => event.currentTarget.select()}
              className="h-10 min-w-0 flex-1 border border-[#d9d9d9] bg-[#f2f2f2] px-3 text-[13px] text-black"
            />
            <Button type="button" variant="outline" onClick={copy} disabled={busy !== null}>
              {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={regenerate} loading={busy === "regenerate"} disabled={busy !== null}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Regenerate
            </Button>
            <Button type="button" variant="danger" size="sm" onClick={revoke} loading={busy === "revoke"} disabled={busy !== null}>Revoke</Button>
          </div>
        </>
      ) : busy !== "loading" && (
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={create} loading={busy === "create"} disabled={busy !== null}>Create link</Button>
        </div>
      )}
      {error && <p role="alert" className="text-[13px] text-[#c20f2f]">{error}</p>}
    </div>
  );

  return (
    <section aria-label="Preview link" className="flex flex-col gap-2">
      <h3 className="text-[13px] font-medium uppercase tracking-[0.04em] text-black">Preview link</h3>
      {body}
    </section>
  );
}
