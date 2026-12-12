"use client";

import { useState } from "react";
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
  const [lang, setLang] = useState<Lang>("en");
  const [link, setLink] = useState<string | null>(null);

  let src: string | null = null;
  let emptyMessage = "Nothing to preview yet";
  if (blogId === null) emptyMessage = "Save the post first to preview it on a phone.";
  else if (status === "archived") emptyMessage = "Archived posts are not visible.";
  else if (status === "draft") {
    src = link ? sameOriginPath(link) : null;
    emptyMessage = "No preview link yet. Create one in the panel above.";
  } else if (slug.trim()) src = `/${lang}/blog/${encodeURIComponent(slug.trim())}`;
  else emptyMessage = "Post slug missing";

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Preview language" className="flex gap-2">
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
      <p className="text-[12px] text-[#666]">Shows the saved version. Save to refresh.</p>
      <MobilePreviewFrame src={src} title="Mobile preview of the blog post" reloadKey={savedCount} emptyMessage={emptyMessage} />
    </div>
  );
}
