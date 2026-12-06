"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** Content language of an admin editor window; `en` is the base text. */
export type SwitchLocale = "en" | "ru" | "kk";

// The codes stay EN / RU / KZ in every admin language; their full names are interface text (products.languageSwitch).
const OPTIONS: { id: SwitchLocale; code: string }[] = [
  { id: "en", code: "EN" },
  { id: "ru", code: "RU" },
  { id: "kk", code: "KZ" },
];

/**
 * EN | RU | KZ segmented control (M4, owner 2026-12-06): check and edit the same window's text in each language. A dot
 * marks a language that still has untranslated text in this window.
 */
export function LanguageSwitch({ value, onChange, missing = {}, label, className }: {
  value: SwitchLocale;
  onChange: (locale: SwitchLocale) => void;
  missing?: Partial<Record<SwitchLocale, boolean>>;
  label?: string;
  className?: string;
}) {
  const t = useTranslations("products.languageSwitch");
  return (
    <div role="group" aria-label={label ?? t("label")} className={cn("inline-flex shrink-0", className)} data-language-switch>
      {OPTIONS.map((option, index) => {
        const selected = value === option.id;
        const gap = Boolean(missing[option.id]);
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected}
            title={gap ? t("missingTitle", { language: t(option.id) }) : t(option.id)}
            onClick={() => onChange(option.id)}
            className={cn(
              "relative inline-flex h-8 min-w-11 items-center justify-center gap-1.5 border px-3 text-[12px] font-bold tracking-[0.06em] transition-colors",
              "focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black",
              index > 0 && "-ml-px",
              selected ? "z-[1] border-black bg-black text-white" : "border-[#d9d9d9] bg-white text-[#333] hover:border-black hover:text-black",
            )}
          >
            {option.code}
            {gap && (
              <>
                <span aria-hidden="true" data-missing-dot className={cn("h-1.5 w-1.5 rounded-full", selected ? "bg-[#f0b800]" : "bg-[#d97a00]")} />
                <span className="sr-only">{t("missingSr")}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
