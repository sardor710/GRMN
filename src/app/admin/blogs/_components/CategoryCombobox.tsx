"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/admin/product-editor/Field";
import { inputClass } from "@/components/admin/product-editor/shared";

/**
 * Category as a free-text combobox: suggestions come from the categories already used by posts
 * (GET /api/admin/blogs/categories); typing a new name creates it when the post is saved.
 */
export function CategoryCombobox({ value, suggestions, onChange }: { value: string; suggestions: string[]; onChange: (category: string) => void }) {
  const t = useTranslations("blog");
  const inputId = useId();
  const listId = useId();
  const trimmed = value.trim();
  const known = suggestions.some((item) => item.toLowerCase() === trimmed.toLowerCase());
  return (
    <Field
      label={t("category.label")}
      htmlFor={inputId}
      hint={trimmed && !known ? t("category.hintNew", { name: trimmed }) : t("category.hintPick")}
    >
      <input id={inputId} list={listId} className={inputClass} value={value} maxLength={120} autoComplete="off" placeholder={t("category.placeholder")} onChange={(event) => onChange(event.target.value)} />
      <datalist id={listId}>
        {suggestions.map((item) => <option key={item} value={item} />)}
      </datalist>
      {suggestions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t("category.existing")}>
          {suggestions.slice(0, 8).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={item === value}
              onClick={() => onChange(item)}
              className={`border px-2 py-0.5 text-[12px] focus-visible:outline-2 focus-visible:outline-black ${item === value ? "border-black bg-black text-white" : "border-[#d9d9d9] bg-white text-[#333] hover:border-black"}`}
            >
              {item}
            </button>
          ))}
        </div>
      )}
    </Field>
  );
}
