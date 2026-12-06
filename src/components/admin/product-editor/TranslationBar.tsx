"use client";

import { useCallback } from "react";
import { LanguageSwitch } from "@/components/admin/LanguageSwitch";
import { cn } from "@/lib/utils";
import { getLocalizedField, setLocalizedField, windowMissing, type ContentLocale, type LocalizedValue, type OverlayPath, type TranslationWindow } from "./localized-field";
import type { ProductEditorState } from "./useProductEditorState";

export interface LocaleProps {
  /** The language this window shows and edits (shared by every window of the editor). */
  locale: ContentLocale;
  onLocale: (locale: ContentLocale) => void;
}

/** The EN | RU | KZ switch of one editor window, with a dot on languages that still miss text here. */
export function TranslationBar({ editor, window, locale, onLocale, structural = true, className }: LocaleProps & {
  editor: ProductEditorState;
  window: TranslationWindow;
  /** The window also has rows, photos or ordering that only English edits. */
  structural?: boolean;
  className?: string;
}) {
  const { form } = editor;
  const missing = { ru: windowMissing(form, "ru", window), kk: windowMissing(form, "kk", window) };
  return (
    <div className={cn("mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 border border-[#e5e5e5] bg-white px-3 py-2", className)}>
      <span className="text-[12px] font-bold text-black">Language</span>
      <LanguageSwitch value={locale} onChange={onLocale} missing={missing} />
      <p className="min-w-0 flex-1 text-[12px] text-[#666]" role="status">
        {locale === "en"
          ? missing.ru || missing.kk ? "Switch to RU or KZ to review and fix the translation of this window." : "English is the main text."
          : `${structural ? "Structure is edited in English. " : ""}Empty fields show the English text in grey; the store uses English there until you fill them.`}
      </p>
    </div>
  );
}

/** Reads and writes texts of the current window in `locale` (EN = the form's base fields, RU/KK = the overlay). */
export function useLocalizedFields(editor: ProductEditorState, locale: ContentLocale) {
  const { form, update } = editor;
  const get = useCallback((path: OverlayPath): LocalizedValue => getLocalizedField(form, locale, path), [form, locale]);
  const set = useCallback((path: OverlayPath, value: string) => update((previous) => setLocalizedField(previous, locale, path, value)), [locale, update]);
  return { get, set };
}

/** A missing RU/KK text is tinted so gaps stand out while reviewing. */
export const missingClass = (field: LocalizedValue) => (field.missing ? "bg-[#fffbea]" : "");
