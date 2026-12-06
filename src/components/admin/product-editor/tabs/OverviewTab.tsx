"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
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
  loading: () => <OverviewLoading />,
});

function OverviewLoading() {
  const t = useTranslations("products");
  return (
    <div aria-busy="true" aria-label={t("overview.loading")} className="space-y-2">
      <div className="h-10 animate-pulse border border-[#d9d9d9] bg-[#f2f2f2]" />
      <div className="h-[480px] animate-pulse border border-[#d9d9d9] bg-white" />
    </div>
  );
}

export function OverviewTab({ editor, onPreview, locale, onLocale }: { editor: ProductEditorState; onPreview: () => void } & LocaleProps) {
  const t = useTranslations("products");
  const format = useAdminFormat();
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
      title={translated ? t("overview.titleLanguage", { language: locale }) : t("overview.title")}
      description={translated
        ? t("overview.descriptionLanguage", { language: locale })
        : t("overview.description")}
      actions={
        <>
          {!translated && <Button size="sm" variant="secondary" onClick={onPreview}>{t("overview.preview")}</Button>}
          {translated && field.missing && (
            <Button size="sm" variant="secondary" onClick={() => set(["overviewHtml"], field.fallback)}>{t("overview.startFromEnglish")}</Button>
          )}
          {html && (
            <Button size="sm" variant="ghost" className="text-[#c20f2f]" onClick={() => { if (window.confirm(translated ? t("overview.confirmClearLanguage", { language: locale }) : t("overview.confirmClear"))) set(["overviewHtml"], ""); }}>
              {t("overview.clear")}
            </Button>
          )}
        </>
      }
    >
      {translated && field.missing && (
        <p className="mb-2 border border-[#f0b800] bg-[#fffbea] px-3 py-2 text-[13px] text-[#5c4300]">
          {t("overview.missing", { language: locale })}
        </p>
      )}
      {failure ? (
        <>
          <p role="alert" className="mb-2 text-[13px] text-[#a30d28]">{t("overview.editorFailed", { error: failure })}</p>
          <label htmlFor="product-overview-html" className="sr-only">{t("overview.htmlLabel")}</label>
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
        {t("overview.rules")}
        {" "}
        <span className={cn("tabular-nums", size > OVERVIEW_LIMIT && "font-semibold text-[#a30d28]")}>
          {t("overview.htmlSize", { size: format.number(size), limit: format.number(OVERVIEW_LIMIT) })}
        </span>
      </p>
    </Section>
    </div>
  );
}
