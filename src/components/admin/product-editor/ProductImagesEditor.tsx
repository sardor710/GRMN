"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, ImagePlus, Layers, Link2, Loader2, Star, Trash2, UploadCloud, X } from "lucide-react";
import type { ProductImage, ProductOption, ProductVariant } from "@/lib/cms/types";
import { cn } from "@/lib/utils";
import { inputClass, labelClass, linkButtonClass, newId, secondaryButtonClass } from "./shared";
import { VariantPhotoGroups } from "./VariantPhotoGroups";

interface ProductImagesEditorProps {
  images: ProductImage[];
  defaultImageId: string;
  onChange: (images: ProductImage[], defaultImageId: string) => void;
  /** With variants, a "Groups" toggle shows the photos grouped by variant (read-only). */
  variants?: ProductVariant[];
  options?: ProductOption[];
}

interface PendingUpload {
  key: string;
  name: string;
  progress: number;
  error?: string;
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_CONCURRENCY = 3;
const COLLAPSED_COUNT = 30;

/** Default alt text for an uploaded photo: the file name without extension, separators as spaces. */
export const altFromFileName = (name: string) =>
  name
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();

/** Upload one file to /api/admin/uploads with progress; resolves to the stored src. */
function uploadFile(file: File, onProgress: (pct: number) => void, t: (key: string, values?: Record<string, string>) => string): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/admin/uploads");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onerror = () => reject(new Error(t("images.errorNetwork")));
    xhr.onload = () => {
      const body = xhr.response as { images?: { src: string }[]; error?: string } | null;
      if (xhr.status >= 200 && xhr.status < 300 && body?.images?.[0]?.src) resolve(body.images[0].src);
      else if (xhr.status === 401) reject(new Error(t("images.errorSession")));
      else reject(new Error(body?.error || t("images.errorHttp", { status: String(xhr.status) })));
    };
    const form = new FormData();
    form.append("files", file);
    xhr.send(form);
  });
}

export function ProductImagesEditor({ images, defaultImageId, onChange, variants = [], options = [] }: ProductImagesEditorProps) {
  const t = useTranslations("products");
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [urlDraft, setUrlDraft] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [grouped, setGrouped] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Uploads finish asynchronously; keep the latest props so concurrent completions never overwrite each other.
  const latest = useRef({ images, defaultImageId });
  useEffect(() => {
    latest.current = { images, defaultImageId };
  }, [images, defaultImageId]);

  const commit = (next: ProductImage[], nextDefault?: string) => {
    let def = nextDefault ?? latest.current.defaultImageId;
    if (!next.some((i) => i.id === def)) def = next[0]?.id ?? "";
    latest.current = { images: next, defaultImageId: def };
    onChange(next, def);
  };

  const patchPending = (key: string, patch: Partial<PendingUpload>) =>
    setPending((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    const queue: { file: File; key: string }[] = [];
    const entries: PendingUpload[] = files.map((file) => {
      const key = newId("up");
      if (!ACCEPTED_TYPES.includes(file.type)) {
        return { key, name: file.name, progress: 0, error: t("images.errorType") };
      }
      if (file.size > MAX_BYTES) return { key, name: file.name, progress: 0, error: t("images.errorSize") };
      queue.push({ file, key });
      return { key, name: file.name, progress: 0 };
    });
    setPending((list) => [...list, ...entries]);

    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        const { file, key } = queue[cursor++];
        try {
          const src = await uploadFile(file, (pct) => patchPending(key, { progress: pct }), t);
          const image: ProductImage = { id: newId("img"), src, alt: altFromFileName(file.name), source: "upload" };
          commit([...latest.current.images, image]);
          setPending((list) => list.filter((p) => p.key !== key));
        } catch (err) {
          patchPending(key, { error: err instanceof Error ? err.message : t("images.errorFailed") });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, queue.length) }, worker));
  };

  const addByUrl = () => {
    const src = urlDraft.trim();
    if (!src) return;
    commit([...images, { id: newId("img"), src, alt: "", source: "url" }]);
    setUrlDraft("");
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= images.length || from === to) return;
    const next = [...images];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    commit(next);
  };

  const remove = (id: string) => commit(images.filter((i) => i.id !== id));
  const setAlt = (id: string, alt: string) => commit(images.map((i) => (i.id === id ? { ...i, alt } : i)));

  const visible = showAll ? images : images.slice(0, COLLAPSED_COUNT);
  const showGroups = variants.length > 0;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className={labelClass}>{t("images.title", { count: images.length })}</span>
        <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          {!(grouped && showGroups) && (
            <span className="text-xs text-muted-foreground">
              {t.rich("images.dragHint", { star: () => <Star className="inline h-3 w-3 fill-garmin-badge-gold text-black" /> })}
            </span>
          )}
          {variants.length > 0 && (
            <button
              type="button"
              data-photo-groups-toggle
              aria-pressed={grouped}
              onClick={() => setGrouped((value) => !value)}
              title={t("images.groupsTitle")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 border px-2 text-[12px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black",
                grouped ? "border-black bg-black text-white" : "border-[#d9d9d9] bg-white text-black hover:border-black",
              )}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              {t("images.groups")}
            </button>
          )}
        </span>
      </div>

      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          if (dragIndex !== null) return;
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          if (dragIndex !== null) return;
          e.preventDefault();
          setIsDragOver(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center gap-2 border border-dashed px-4 py-6 text-center transition-colors rounded-none ${
          isDragOver ? "border-garmin-blue bg-muted" : "border-border bg-neutral-50"
        }`}
      >
        <UploadCloud className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
        <p className="text-[13px] text-neutral-700">
          {t.rich("images.drop", {
            choose: (chunks) => (
              <button type="button" onClick={() => fileInputRef.current?.click()} className="font-semibold text-garmin-blue underline">
                {chunks}
              </button>
            ),
          })}
        </p>
        <p className="text-xs text-muted-foreground">{t("images.formats")}</p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_TYPES.join(",")}
          className="sr-only"
          aria-label={t("images.uploadAria")}
          onChange={(e) => {
            if (e.target.files) void handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {/* Upload progress / errors */}
      {pending.length > 0 && (
        <ul className="space-y-1" aria-live="polite">
          {pending.map((p) => (
            <li
              key={p.key}
              className={`flex items-center gap-2 border px-2.5 py-1.5 text-xs rounded-none ${
                p.error ? "border-garmin-error bg-white text-garmin-error" : "border-border bg-white text-neutral-700"
              }`}
            >
              {!p.error && <Loader2 className="h-3.5 w-3.5 animate-spin text-garmin-blue" aria-hidden="true" />}
              <span className="truncate tabular-nums">{p.name}</span>
              {p.error ? (
                <span className="ml-auto shrink-0">{p.error}</span>
              ) : (
                <span className="ml-auto flex shrink-0 items-center gap-2">
                  <progress value={p.progress} max={100} aria-label={t("images.uploadingFile", { name: p.name })} className="h-1.5 w-24 accent-garmin-blue" />
                  <span className="w-8 text-right tabular-nums">{p.progress}%</span>
                </span>
              )}
              {p.error && (
                <button
                  type="button"
                  aria-label={t("images.dismissError", { name: p.name })}
                  onClick={() => setPending((list) => list.filter((x) => x.key !== p.key))}
                  className="p-0.5 hover:text-black"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Add by URL */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Link2 className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="text"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addByUrl();
              }
            }}
            placeholder={t("images.urlPlaceholder")}
            aria-label={t("images.urlAria")}
            className={`${inputClass} pl-8 tabular-nums`}
          />
        </div>
        <button type="button" onClick={addByUrl} className={secondaryButtonClass} disabled={!urlDraft.trim()}>
          <ImagePlus className="h-3.5 w-3.5" />
          {t("images.add")}
        </button>
      </div>

      {/* Gallery */}
      {grouped && showGroups ? (
        <VariantPhotoGroups images={images} variants={variants} options={options} />
      ) : images.length === 0 ? (
        <p className="border border-border bg-white p-4 text-center text-xs text-muted-foreground">
          {t("images.empty")}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
          {visible.map((img, idx) => {
            const isDefault = img.id === defaultImageId;
            return (
              <li
                key={img.id}
                draggable
                onDragStart={(e) => {
                  setDragIndex(idx);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => {
                  if (dragIndex === null) return;
                  e.preventDefault();
                }}
                onDrop={(e) => {
                  if (dragIndex === null) return;
                  e.preventDefault();
                  e.stopPropagation();
                  move(dragIndex, idx);
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={`group flex flex-col border bg-white rounded-none ${
                  isDefault ? "border-black ring-1 ring-black" : "border-neutral-200"
                } ${dragIndex === idx ? "opacity-40" : ""}`}
              >
                <div className="relative aspect-square cursor-grab bg-neutral-50 active:cursor-grabbing">
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of arbitrary upload/remote paths */}
                  <img src={img.src} alt={img.alt} loading="lazy" className="h-full w-full object-contain p-1.5" />
                  <span className="absolute left-1 top-1 bg-white/90 px-1 tabular-nums text-xs text-muted-foreground">{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() => commit(images, img.id)}
                    aria-label={isDefault ? t("images.defaultPhoto") : t("images.makeDefault")}
                    aria-pressed={isDefault}
                    title={isDefault ? t("images.defaultPhoto") : t("images.makeDefault")}
                    className="absolute right-1 top-1 bg-white/90 p-1 hover:bg-white"
                  >
                    <Star className={`h-4 w-4 ${isDefault ? "fill-garmin-badge-gold text-black" : "text-neutral-400"}`} />
                  </button>
                </div>
                <div className="space-y-1 border-t border-neutral-100 p-1.5">
                  <input
                    type="text"
                    value={img.alt}
                    onChange={(e) => setAlt(img.id, e.target.value)}
                    placeholder={t("images.altPlaceholder")}
                    aria-label={t("images.altFor", { index: idx + 1 })}
                    className="h-7 w-full border border-border px-1.5 text-xs focus:border-black focus:outline-none rounded-none"
                  />
                  <div className="flex items-center justify-between">
                    <div className="flex">
                      <button
                        type="button"
                        onClick={() => move(idx, idx - 1)}
                        disabled={idx === 0}
                        aria-label={t("images.moveLeft")}
                        className="p-1 text-muted-foreground hover:text-black disabled:opacity-30"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => move(idx, idx + 1)}
                        disabled={idx === images.length - 1}
                        aria-label={t("images.moveRight")}
                        className="p-1 text-muted-foreground hover:text-black disabled:opacity-30"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(img.id)}
                      aria-label={t("images.remove", { index: idx + 1 })}
                      className="p-1 text-muted-foreground hover:text-garmin-error"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!(grouped && showGroups) && images.length > COLLAPSED_COUNT && (
        <button type="button" onClick={() => setShowAll((s) => !s)} className={linkButtonClass}>
          {showAll ? t("images.showFewer") : t("images.showAll", { count: images.length })}
        </button>
      )}
    </div>
  );
}
