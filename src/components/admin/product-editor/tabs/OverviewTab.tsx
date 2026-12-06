"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Button } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import { Section } from "../Field";
import { inputClass } from "../shared";
import type { ProductEditorState } from "../useProductEditorState";
import { TranslationBar, useLocalizedFields, type LocaleProps } from "../TranslationBar";

const OVERVIEW_LIMIT = 200_000;

// CKEditor 5 is loaded on demand, in the browser only, when this tab opens (plan M5.1).
const OverviewEditor = dynamic(() => import("../OverviewEditor").then((module) => module.OverviewEditor), {
  ssr: false,
  loading: () => (
    <div aria-busy="true" aria-label="Loading the overview editor" className="space-y-2">
      <div className="h-10 animate-pulse border border-[#d9d9d9] bg-[#f2f2f2]" />
      <div className="h-[480px] animate-pulse border border-[#d9d9d9] bg-white" />
    </div>
  ),
});

const LANGUAGE_NAMES = { en: "English", ru: "Russian", kk: "Kazakh" } as const;

export function OverviewTab({ editor, onPreview, locale, onLocale }: { editor: ProductEditorState; onPreview: () => void } & LocaleProps) {
  const { get, set } = useLocalizedFields(editor, locale);
  const field = get(["overviewHtml"]);
  const html = field.value;
  // The editor reads its content once on mount. `synced` is the HTML it last produced (or was mounted with);
  // any other change (Clear, garmin.com import, reload, auto-translate) remounts it with the new content. Each
  // language has its own editor instance (keyed by locale), so an empty RU overview is never seeded with English.
  const [synced, setSynced] = useState({ locale, html });
  const [generation, setGeneration] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  if (synced.locale !== locale || synced.html !== html) {
    setSynced({ locale, html });
    setGeneration(generation + 1);
  }
  const fromEditor = (next: string) => {
    setSynced({ locale, html: next });
    set(["overviewHtml"], next);
  };
  const size = html.length;
  const translated = locale !== "en";

  return (
    <div>
    <TranslationBar editor={editor} window="overview" locale={locale} onLocale={onLocale} structural={false} />
    <Section
      id="overview"
      title={translated ? `Overview — ${LANGUAGE_NAMES[locale]}` : "Overview"}
      description={translated
        ? `The ${LANGUAGE_NAMES[locale]} Overview tab of the product page. Empty = the store shows the English overview.`
        : "The Overview tab of the product page, edited as it will look. Click any text to change it (any language), drag the ⋮⋮ handle beside a block to move it, or cut and paste blocks. Select a video and use the video button to paste another YouTube link."}
      actions={
        <>
          {!translated && <Button size="sm" variant="secondary" onClick={onPreview}>Preview</Button>}
          {translated && field.missing && (
            <Button size="sm" variant="secondary" onClick={() => set(["overviewHtml"], field.fallback)}>Start from the English text</Button>
          )}
          {html && (
            <Button size="sm" variant="ghost" className="text-[#c20f2f]" onClick={() => { if (window.confirm(translated ? `Clear the ${LANGUAGE_NAMES[locale]} overview? The store will show the English one.` : "Clear the whole overview?")) set(["overviewHtml"], ""); }}>
              Clear
            </Button>
          )}
        </>
      }
    >
      {translated && field.missing && (
        <p className="mb-2 border border-[#f0b800] bg-[#fffbea] px-3 py-2 text-[13px] text-[#5c4300]">
          No {LANGUAGE_NAMES[locale]} overview yet — the store shows the English one. Type it below, use Auto-translate at the top, or start from the English text and translate it in place.
        </p>
      )}
      {failure ? (
        <>
          <p role="alert" className="mb-2 text-[13px] text-[#a30d28]">The visual editor could not start ({failure}). You can still edit the HTML below.</p>
          <label htmlFor="product-overview-html" className="sr-only">Overview HTML</label>
          <textarea
            id="product-overview-html"
            rows={22}
            lang={locale}
            value={html}
            placeholder={field.fallback}
            onChange={(event) => set(["overviewHtml"], event.target.value)}
            className={cn(inputClass, "h-auto py-2 font-mono text-[12px] leading-relaxed")}
          />
        </>
      ) : (
        <OverviewEditor key={`${locale}-${generation}`} value={html} onChange={fromEditor} onFailure={setFailure} />
      )}
      <p className="mt-1 text-[12px] text-[#666]">
        Images: upload them here or use garmin.com images. Videos: YouTube only. Scripts, styles, other embeds and unknown formatting are removed when you save.
        {" "}
        <span className={cn("tabular-nums", size > OVERVIEW_LIMIT && "font-semibold text-[#a30d28]")}>
          HTML size {size.toLocaleString("en-US")} / {OVERVIEW_LIMIT.toLocaleString("en-US")}
        </span>
      </p>
    </Section>
    </div>
  );
}
