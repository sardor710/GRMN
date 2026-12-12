"use client";

import { useState } from "react";
import { productPath } from "@/lib/catalog/product-url";
import { MobilePreviewFrame } from "@/components/admin/preview/MobilePreviewFrame";
import { PreviewLinkPanel } from "@/components/admin/preview/PreviewLinkPanel";

type Lang = "en" | "ru" | "kk";
const LANGS: Lang[] = ["en", "ru", "kk"];

export interface ProductMobilePreviewProps {
  /** Public key of the saved product; null while the product is new and unsaved. */
  productKey: string | null;
  /** The SAVED status (not the unsaved form value). */
  status: "draft" | "published" | "archived";
  /** The saved public product code (/p/{code}); empty when unknown. */
  productCode: string;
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

/** Content of the product editor's "Mobile" dialog: language chips, draft link panel and the phone frame. */
export function ProductMobilePreview({ productKey, status, productCode, savedCount }: ProductMobilePreviewProps) {
  const [lang, setLang] = useState<Lang>("en");
  const [link, setLink] = useState<string | null>(null);

  let src: string | null = null;
  let emptyMessage = "Nothing to preview yet";
  if (productKey === null) emptyMessage = "Save the product first to preview it on a phone.";
  else if (status === "archived") emptyMessage = "Archived products are not visible.";
  else if (status === "draft") {
    src = link ? sameOriginPath(link) : null;
    emptyMessage = "No preview link yet. Create one in the panel above.";
  } else if (productCode.trim()) src = `/${lang}${productPath(productCode.trim())}`;
  else emptyMessage = "Product code missing";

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
      <PreviewLinkPanel kind="product" id={productKey} status={status} lang={lang} onLink={setLink} />
      <p className="text-[12px] text-[#666]">Shows the saved version. Save to refresh.</p>
      <MobilePreviewFrame src={src} title="Mobile preview of the product" reloadKey={savedCount} emptyMessage={emptyMessage} />
    </div>
  );
}
