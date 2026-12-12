"use client";

import { useId } from "react";
import { Select } from "@/components/admin/ui";
import type { ProductOption, ProductVariant } from "@/lib/cms/types";
import { variantChips } from "./variants-state";

/** "47 mm / Black" for a variant (its option values), else its title, else its SKU. */
export const variantDisplayName = (options: readonly ProductOption[], variant: ProductVariant): string =>
  variantChips(options, variant).map((chip) => chip.label).join(" / ") || variant.title.trim() || variant.sku || "Variant";

interface VariantSwitcherProps {
  options: readonly ProductOption[];
  variants: readonly ProductVariant[];
  /** The selected variant id; null = "Main model (default)". */
  value: string | null;
  onChange: (variantId: string | null) => void;
  /** Extra text after a variant's name in the list, e.g. "Custom" or "Linked" for the block being edited. */
  note?: (variant: ProductVariant) => string;
  label?: string;
}

// Picks which model's text a content tab edits: the main model first, then every variant by name and SKU.
// The selection lives in the editor state, so Overview, Specs and In the box keep the same variant.
export function VariantSwitcher({ options, variants, value, onChange, note, label = "Edit text for" }: VariantSwitcherProps) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-[12px] font-bold text-black">{label}</label>
      <Select id={id} value={value ?? ""} onChange={(event) => onChange(event.target.value || null)} wrapperClassName="max-w-xl">
        <option value="">Main model (default)</option>
        {variants.map((variant) => {
          const extra = note?.(variant);
          return (
            <option key={variant.id} value={variant.id}>
              {variantDisplayName(options, variant)} · {variant.sku || "no SKU"}{extra ? ` — ${extra}` : ""}
            </option>
          );
        })}
      </Select>
    </div>
  );
}
