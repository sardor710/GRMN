"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Link as LinkIcon, X } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { PreviewLinkPanel, type PreviewLinkPanelProps } from "./PreviewLinkPanel";

export type ShareLinkButtonProps = Pick<PreviewLinkPanelProps, "kind" | "id" | "status" | "lang"> & { className?: string };

/** Editor header button: opens a small dialog with the private link (create, copy, regenerate, revoke) for any status. */
export function ShareLinkButton({ kind, id, status, lang, className }: ShareLinkButtonProps) {
  const t = useTranslations("preview");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <Button type="button" size="sm" variant="outline" className={className} onClick={() => setOpen(true)} aria-label={t("share.label")} aria-haspopup="dialog">
        <LinkIcon className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden md:inline">{t("share.label")}</span>
      </Button>
      {open && createPortal(
        <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 p-4 pt-24" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-label={t("share.label")} className="w-full max-w-[460px] border border-[#d9d9d9] bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="g-heading text-[18px] uppercase tracking-[0.02em]">{t("share.label")}</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label={t("share.close")} className="p-1 text-[#4d4d4d] hover:text-black"><X className="h-4 w-4" aria-hidden="true" /></button>
            </div>
            <PreviewLinkPanel kind={kind} id={id} status={status} lang={lang} />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
