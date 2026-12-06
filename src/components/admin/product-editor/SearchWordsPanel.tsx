"use client";

// Smart search M2 (owner 2026-12-04): hidden search words per language so shoppers find this product however
// they spell it (EN / RU / KZ, comma or new-line separated). Generate asks the AI for suggestions from the
// current name, family, categories and option values; it fills only empty languages (Shift+click replaces all).
// Nothing is saved until staff press Save.
import { useMemo, useState, type MouseEvent } from "react";
import { Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/admin/ui";
import { useTaxonomy } from "@/components/admin/catalog/useTaxonomy";
import { MAX_SEARCH_WORDS, SEARCH_WORD_LOCALES, splitSearchWords, type SearchWordLocale } from "@/lib/catalog/search-words";
import { applyGeneratedSearchWords, searchWordsRequest } from "./editor-state";
import { Section } from "./Field";
import { inputClass } from "./shared";
import type { ProductEditorState } from "./useProductEditorState";

const PLACEHOLDERS: Record<SearchWordLocale, string> = {
  en: "fenix, fenix 9 pro, smartwatch, gps watch",
  ru: "феникс, умные часы, часы для бега",
  kk: "феникс, смарт сағат, жүгіруге арналған сағат",
};
const textareaClass = inputClass.replace("h-10", "min-h-[84px] py-2");

type Status = { tone: "info" | "error"; text: string } | null;

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** Plain-words message for a failed Generate call (a server message is shown as sent). */
function generateError(status: number, body: unknown, t: Translate): string {
  const message = body && typeof body === "object" && "error" in body ? (body as { error?: { message?: unknown } }).error?.message : undefined;
  const server = typeof message === "string" ? message : "";
  if (status === 401) return t("searchWords.errorSession");
  if (status === 403) return t("searchWords.errorRole");
  if (status === 400) return t("searchWords.needName");
  if (status === 429) return server || t("searchWords.errorLimit");
  if (status === 502) return t("searchWords.errorUnreadable");
  if (status === 503) return server || t("searchWords.errorUnavailable");
  return server || t("searchWords.errorHttp", { status: String(status) });
}

export function SearchWordsPanel({ editor }: { editor: ProductEditorState }) {
  const t = useTranslations("products");
  const { form, update } = editor;
  const { nodes } = useTaxonomy();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const categoryNames = useMemo(() => new Map((nodes ?? []).map((node) => [node.key, node.name])), [nodes]);
  const counts = useMemo(
    () => Object.fromEntries(SEARCH_WORD_LOCALES.map((locale) => [locale, splitSearchWords(form.searchWords[locale]).length])) as Record<SearchWordLocale, number>,
    [form.searchWords],
  );

  const generate = async (event: MouseEvent<HTMLButtonElement>) => {
    const replaceAll = event.shiftKey;
    const request = searchWordsRequest(form, categoryNames);
    if (!request.name) { setStatus({ tone: "error", text: t("searchWords.needName") }); return; }
    // Spare the daily-limited model a call whose answer would not be used.
    if (!replaceAll && SEARCH_WORD_LOCALES.every((locale) => form.searchWords[locale].trim())) { setStatus({ tone: "info", text: t("searchWords.allFilled") }); return; }
    setBusy(true);
    setStatus(null);
    try {
      const response = await fetch("/api/admin/search-words", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) });
      const body = (await response.json().catch(() => null)) as Partial<Record<SearchWordLocale, string[]>> | null;
      if (!response.ok || !body) { setStatus({ tone: "error", text: generateError(response.status, body, t) }); return; }
      const generated = Object.fromEntries(SEARCH_WORD_LOCALES.map((locale) => [locale, Array.isArray(body[locale]) ? body[locale].filter((word): word is string => typeof word === "string") : []]));
      update((previous) => ({ ...previous, searchWords: applyGeneratedSearchWords(previous.searchWords, generated, replaceAll) }));
      setStatus({ tone: "info", text: t("searchWords.generated") });
    } catch {
      setStatus({ tone: "error", text: t("searchWords.errorNetwork") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      id="search-words"
      title={t("searchWords.title")}
      description={t("searchWords.description")}
      actions={
        <Button size="sm" variant="secondary" loading={busy} onClick={generate} title={t("searchWords.generateTitle")} data-testid="search-words-generate">
          {!busy && <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
          {busy ? t("searchWords.generating") : t("searchWords.generate")}
        </Button>
      }
    >
      <div className="grid gap-4">
        {SEARCH_WORD_LOCALES.map((locale) => {
          const over = counts[locale] > MAX_SEARCH_WORDS;
          const id = `search-words-${locale}`;
          return (
            <div key={locale}>
              <label htmlFor={id} className="mb-1 flex items-baseline justify-between gap-2 text-[12px] font-bold text-black">
                {t(`searchWords.label.${locale}`)}
                <span className={over ? "font-normal text-[#c20f2f]" : "font-normal text-[#666]"}>{counts[locale]}/{MAX_SEARCH_WORDS}</span>
              </label>
              <textarea
                id={id}
                value={form.searchWords[locale]}
                placeholder={PLACEHOLDERS[locale]}
                onChange={(event) => { const value = event.target.value; update((previous) => ({ ...previous, searchWords: { ...previous.searchWords, [locale]: value } })); }}
                className={textareaClass}
                aria-invalid={over || undefined}
              />
              {over && <p className="mt-1 text-[12px] text-[#c20f2f]">{t("searchWords.tooMany", { max: MAX_SEARCH_WORDS, count: counts[locale] - MAX_SEARCH_WORDS })}</p>}
            </div>
          );
        })}
        <p className="text-[12px] text-[#666]">{t("searchWords.hint")}</p>
        {status && <p role="status" className={status.tone === "error" ? "text-[13px] text-[#c20f2f]" : "text-[13px] text-black"}>{status.text}</p>}
      </div>
    </Section>
  );
}
