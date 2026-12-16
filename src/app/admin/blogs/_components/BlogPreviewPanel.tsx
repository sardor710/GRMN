"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { MobilePreviewFrame } from "@/components/admin/preview/MobilePreviewFrame";
import { PreviewLinkPanel } from "@/components/admin/preview/PreviewLinkPanel";

type Lang = "en" | "ru" | "kk";
const LANGS: Lang[] = ["en", "ru", "kk"];

export interface BlogPreviewPanelProps {
  /** Id of the saved blog post; null while the post is new and unsaved. */
  blogId: string | null;
  /** The SAVED status (not the unsaved form value). */
  status: "draft" | "published" | "archived";
  /** The saved slug (/blog/{slug}); empty when unknown. */
  slug: string;
  /** Number of successful saves so far; each save reloads the frame. */
  savedCount: number;
}

/** The link may be absolute; the frame only needs the same-origin path. */
function sameOriginPath(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url;
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

/** Mobile preview section of the blog edit form: language chips, draft link panel and the phone frame. */
export function BlogPreviewPanel({ blogId, status, slug, savedCount }: BlogPreviewPanelProps) {
  const t = useTranslations("blog");
  const [lang, setLang] = useState<Lang>("en");
  const [link, setLink] = useState<string | null>(null);

  let src: string | null = null;
  let emptyMessage = t("preview.emptyNothing");
  if (blogId === null) emptyMessage = t("preview.emptySave");
  else if (status !== "published") {
    src = link ? sameOriginPath(link) : null;
    emptyMessage = t("preview.emptyLink");
  } else if (slug.trim()) src = `/${lang}/blog/${encodeURIComponent(slug.trim())}`;
  else emptyMessage = t("preview.emptySlug");

  return (
    <div className="space-y-4">
      <div role="group" aria-label={t("preview.language")} className="flex gap-2">
        {LANGS.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={lang === item}
            onClick={() => setLang(item)}
            className={`border px-3 py-1 text-[12px] font-semibold tracking-[0.04em] focus-visible:outline-2 focus-visible:outline-black ${lang === item ? "border-black bg-black text-white" : "border-[#d9d9d9] bg-white text-black hover:border-black"}`}
          >
            {item.toUpperCase()}
          </button>
        ))}
      </div>
      <PreviewLinkPanel kind="blog" id={blogId} status={status} lang={lang} onLink={setLink} />
      <p className="text-[12px] text-[#666]">{t("preview.note")}</p>
      <MobilePreviewFrame src={src} title={t("preview.frameTitle")} reloadKey={savedCount} emptyMessage={emptyMessage} />
    </div>
  );
}
