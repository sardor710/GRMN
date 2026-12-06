"use client";

import { Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import type { TranslationStatus } from "@/lib/cms/translation-input";
import { LOCALE_CODE_LABEL, LOCALE_LABEL } from "@/i18n/config";

/** Content language being edited in an admin editor. `en` edits the base record. */
export type ContentLocale = "en" | "ru" | "kk";

export type LocaleStatusMap = { ru: TranslationStatus; kk: TranslationStatus };

// Each language is named in itself (English, Русский, Қазақша) whatever the admin language is.
const TABS: { id: ContentLocale; code: string; label: string }[] = [
  { id: "en", code: LOCALE_CODE_LABEL.en, label: LOCALE_LABEL.en },
  { id: "ru", code: LOCALE_CODE_LABEL.ru, label: LOCALE_LABEL.ru },
  { id: "kk", code: LOCALE_CODE_LABEL.kk, label: LOCALE_LABEL.kk },
];

const DOT_CLASS: Record<TranslationStatus, string> = {
  complete: "bg-garmin-badge-lime",
  partial: "bg-garmin-badge-gold",
  empty: "bg-neutral-300",
};

interface LocaleTabsProps {
  value: ContentLocale;
  onChange: (locale: ContentLocale) => void;
  status: LocaleStatusMap;
  className?: string;
}

/** EN / RU / KK content-language switch with a completeness dot on each translation tab. */
export function LocaleTabs({ value, onChange, status, className = "" }: LocaleTabsProps) {
  const t = useTranslations("common.localeTabs");
  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      <span className="text-xs font-semibold text-muted-foreground">
        {t("label")}
      </span>
      <div role="tablist" aria-label={t("label")} className="inline-flex border border-border">
        {TABS.map((tab) => {
          const selected = value === tab.id;
          const state = tab.id === "en" ? undefined : status[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              title={state ? t("tabStatus", { language: tab.label, status: t(`status.${state}`) }) : t("base", { language: tab.label })}
              onClick={() => onChange(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition-colors rounded-none ${
                selected ? "bg-black text-white" : "bg-white text-neutral-600 hover:text-black"
              }`}
            >
              <span>{tab.code}</span>
              {state && (
                <>
                  <span aria-hidden="true" data-status-dot className={`h-2 w-2 rounded-none ${DOT_CLASS[state]}`} />
                  <span className="sr-only">({t(`status.${state}`)})</span>
                </>
              )}
            </button>
          );
        })}
      </div>
      {value !== "en" && (
        <span className="text-xs text-muted-foreground">
          {t("fallbackNote")}
        </span>
      )}
    </div>
  );
}

/** Note shown next to read-only fields in a RU/KK tab. */
export function SharedAcrossLanguages({ className = "" }: { className?: string }) {
  const t = useTranslations("common.localeTabs");
  return (
    <p className={`inline-flex items-center gap-1 text-xs text-muted-foreground ${className}`}>
      <Lock className="h-3 w-3" aria-hidden="true" />
      {t("shared")}
    </p>
  );
}
