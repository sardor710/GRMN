"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { Button } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import { BlockScope } from "../BlockScope";
import { TranslationScope } from "../TranslationScope";
import { Section } from "../Field";
import { inputClass } from "../shared";
import { editVariantBlock } from "../variant-content-state";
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
  const { get, set } = useLocalizedFields(editor, locale);
  const field = get(["overviewHtml"]);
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
        </>
      }
    >
      {translated ? (
        // RU / KZ: the language overlay of the main model, or of the selected version's own overview.
        <TranslationScope editor={editor} block="overview">
          {(variant) => {
            const path = variant ? ["variants", variant.id, "content", "overviewHtml"] : ["overviewHtml"];
            const own = get(path);
            return (
              <OverviewBody
                key={`${locale}:${variant?.id ?? "main"}`}
                locale={locale}
                value={own.value}
                fallback={own.fallback}
                missing={own.missing}
                onChange={(html) => set(path, html)}
              />
            );
          }}
        </TranslationScope>
      ) : (
        <BlockScope editor={editor} block="overview">
          {(scope) => (
            <OverviewBody
              key={scope.scopeKey}
              locale={locale}
              value={scope.variant ? scope.shown.overviewHtml : editor.form.overviewHtml}
              onChange={(html) => editor.update((previous) => (scope.variant ? editVariantBlock(previous, scope.variant.id, { overviewHtml: html }) : { ...previous, overviewHtml: html }))}
            />
          )}
        </BlockScope>
      )}
    </Section>
    </div>
  );
}

// value/onChange so it edits the main model's overview (any language) or a variant's own. The parent remounts it (key)
// when the target changes.
function OverviewBody({ value, onChange, locale, fallback, missing }: { value: string; onChange: (html: string) => void; locale: string; fallback?: string; missing?: boolean }) {
  const t = useTranslations("products");
  const format = useAdminFormat();
  const translated = locale !== "en";
  // The editor reads its content once on mount. `synced` is the HTML it last produced (or was mounted with);
  // any other change (Clear, garmin.com import, reload, auto-translate, Import from…) remounts it with the new content.
  const [synced, setSynced] = useState(value);
  const [generation, setGeneration] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  if (value !== synced) {
    setSynced(value);
    setGeneration(generation + 1);
  }
  const fromEditor = (html: string) => {
    setSynced(html);
    onChange(html);
  };
  const size = value.length;

  return (
    <div>
      {translated && missing && (
        <p className="mb-2 border border-[#f0b800] bg-[#fffbea] px-3 py-2 text-[13px] text-[#5c4300]">
          {t("overview.missing", { language: locale })}
        </p>
      )}
      {value && (
        <div className="mb-2 flex justify-end">
          <Button size="sm" variant="ghost" className="text-[#c20f2f]" onClick={() => { if (window.confirm(translated ? t("overview.confirmClearLanguage", { language: locale }) : t("overview.confirmClear"))) onChange(""); }}>
            {t("overview.clear")}
          </Button>
        </div>
      )}
      {failure ? (
        <>
          <p role="alert" className="mb-2 text-[13px] text-[#a30d28]">{t("overview.editorFailed", { error: failure })}</p>
          <label htmlFor="product-overview-html" className="sr-only">{t("overview.htmlLabel")}</label>
          <textarea
            id="product-overview-html"
            rows={22}
            lang={locale}
            value={value}
            placeholder={fallback}
            onChange={(event) => onChange(event.target.value)}
            className={cn(inputClass, "h-auto py-2 font-mono text-[12px] leading-relaxed")}
          />
        </>
      ) : (
        <OverviewEditor key={`${locale}-${generation}`} value={value} onChange={fromEditor} onFailure={setFailure} />
      )}
      <p className="mt-1 text-[12px] text-[#666]">
        {t("overview.rules")}
        {" "}
        <span className={cn("tabular-nums", size > OVERVIEW_LIMIT && "font-semibold text-[#a30d28]")}>
          {t("overview.htmlSize", { size: format.number(size), limit: format.number(OVERVIEW_LIMIT) })}
        </span>
      </p>
    </div>
  );
}
