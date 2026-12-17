"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ImageIcon, Loader2, Upload, X } from "lucide-react";
import { ACCEPTED_IMAGE_TYPES, uploadImageFile } from "@/components/admin/product-editor/upload";
import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";

// Owner 2026-12-08: the blog cover is uploaded, not only typed. One picture serves as the blog-card thumbnail and
// as the main picture at the top of the article. The path stays editable (an existing /images/… or https URL).
export function BlogCoverField({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (src: string) => void }) {
  const t = useTranslations("blog");
  const errorText = useAdminErrorText();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);

  const upload = async (file: File) => {
    setError("");
    setBusy(true);
    try {
      onChange(await uploadImageFile(file, "blog"));
    } catch (failure) {
      setError(errorText(failure, t("cover.failed")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="mb-1 block text-xs font-semibold text-neutral-700">{t("fields.coverImage")}</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); const file = event.dataTransfer.files?.[0]; if (file) void upload(file); }}
          aria-label={t("cover.upload")}
          disabled={busy}
          className={`relative flex aspect-[16/9] w-full shrink-0 items-center justify-center overflow-hidden border bg-[#f7f7f7] sm:w-56 ${dragging ? "border-black" : "border-[#d9d9d9] hover:border-black"}`}
        >
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element -- admin preview of any stored path or URL
            <img src={value} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImageIcon className="h-8 w-8 text-[#999]" aria-hidden="true" />
          )}
          {busy && <span className="absolute inset-0 flex items-center justify-center bg-white/70"><Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" /></span>}
        </button>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => input.current?.click()}
              className="inline-flex h-9 items-center gap-1.5 border border-black bg-black px-3 text-[13px] font-medium text-white hover:bg-[#333] disabled:opacity-50">
              <Upload className="h-4 w-4" aria-hidden="true" /> {busy ? t("cover.uploading") : value ? t("cover.replace") : t("cover.upload")}
            </button>
            {value && (
              <button type="button" disabled={busy} onClick={() => onChange("")}
                className="inline-flex h-9 items-center gap-1.5 border border-[#d9d9d9] bg-white px-3 text-[13px] text-black hover:border-black disabled:opacity-50">
                <X className="h-4 w-4" aria-hidden="true" /> {t("cover.remove")}
              </button>
            )}
          </div>
          <input
            type="text"
            aria-label={t("cover.path")}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder}
            className="h-9 w-full rounded-none border border-border bg-white px-3 text-[13px] tabular-nums text-black focus:border-black focus:outline-none"
          />
          <p className="text-[12px] text-[#666]">{t("cover.hint")}</p>
          {error && <p role="alert" className="text-[12px] text-garmin-error">{error}</p>}
        </div>
      </div>
      <input ref={input} type="file" accept={ACCEPTED_IMAGE_TYPES.join(",")} className="sr-only" tabIndex={-1} aria-hidden="true"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />
    </div>
  );
}
