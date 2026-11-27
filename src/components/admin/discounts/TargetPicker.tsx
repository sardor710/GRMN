"use client";

import { useDeferredValue, useEffect, useId, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  loadDiscountTargets,
  pruneTarget,
  sameTarget,
  type CategoryKind,
  type DiscountTargets,
  type TargetCategory,
  type TargetProduct,
  type TargetScope,
  type TargetValue,
} from "./targets-client";

// Owner 2026-11-27 (plan T7.1, D4): one picker for automatic discounts, promo codes and the customer-group rule
// "bought products". Categories of all three kinds as trees (a ticked parent includes its subcategories, resolved at
// price time); products grouped with their SKUs (a ticked whole product includes SKUs added later; single SKUs only
// themselves). Products start collapsed and the list is capped, so ~550 SKUs stay quick to search.

const SCOPES: { id: TargetScope; label: string; hint: string }[] = [
  { id: "all", label: "Entire catalogue", hint: "Every product" },
  { id: "categories", label: "Categories", hint: "Subcategories included" },
  { id: "products", label: "Products & SKUs", hint: "Whole products or single SKUs" },
];
const SECTIONS: { kind: CategoryKind; label: string }[] = [
  { kind: "catalog", label: "Catalogue" },
  { kind: "accessory", label: "Accessories & sensors" },
  { kind: "group", label: "Series & groups" },
];
const PAGE = 60;
const INDENT = ["pl-0", "pl-5", "pl-10", "pl-15", "pl-20", "pl-25"];

export interface TargetPickerProps {
  value: TargetValue;
  onChange: (value: TargetValue) => void;
  /** Which scopes to offer; a single scope hides the radios (e.g. ["products"] for a group rule). */
  allowedScopes?: TargetScope[];
  /** Accessible name of the whole picker. */
  label?: string;
}

const checkboxClass = "h-4 w-4 shrink-0 accent-black rounded-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black disabled:opacity-60";

export function TargetPicker({ value, onChange, allowedScopes = ["all", "categories", "products"], label = "Applies to" }: TargetPickerProps) {
  const id = useId();
  const [targets, setTargets] = useState<DiscountTargets | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadDiscountTargets({ fresh: true }).then(data => { if (live) setTargets(data); }, failure => { if (live) setError(failure instanceof Error ? failure.message : "Products and categories are unavailable."); });
    return () => { live = false; };
  }, []);

  // Ids of archived products, SKUs or categories would make the save fail: drop them once the list is known.
  useEffect(() => {
    if (!targets) return;
    const pruned = pruneTarget(value, targets);
    if (!sameTarget(pruned, value)) onChange(pruned);
  }, [targets, value, onChange]);

  const scopes = SCOPES.filter(scope => allowedScopes.includes(scope.id));
  const scope = allowedScopes.includes(value.scope) ? value.scope : allowedScopes[0];

  return (
    <fieldset data-target-picker className="min-w-0 space-y-3 border border-[#d9d9d9] bg-white p-4">
      <legend className="px-1 text-xs font-semibold text-black">{label}</legend>
      {scopes.length > 1 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {scopes.map(option => (
            <label key={option.id} className={cn("flex cursor-pointer items-start gap-2 border p-3 text-left transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-black", scope === option.id ? "border-black ring-1 ring-black" : "border-[#d9d9d9] hover:border-black")}>
              <input type="radio" name={`${id}-scope`} value={option.id} checked={scope === option.id} onChange={() => onChange({ ...value, scope: option.id })} className="mt-0.5 h-4 w-4 accent-black" />
              <span>
                <span className="block text-xs font-semibold text-black">{option.label}</span>
                <span className="block text-xs text-muted-foreground">{option.hint}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      {scope !== "all" && error && <p role="alert" className="border border-garmin-error p-3 text-sm text-garmin-error">{error}</p>}
      {scope !== "all" && !error && !targets && <p className="text-sm text-muted-foreground" aria-live="polite">Loading products and categories…</p>}
      {scope === "categories" && targets && <CategoryTrees targets={targets} value={value} onChange={onChange} />}
      {scope === "products" && targets && <ProductList targets={targets} value={value} onChange={onChange} />}
    </fieldset>
  );
}

function CategoryTrees({ targets, value, onChange }: { targets: DiscountTargets; value: TargetValue; onChange: (value: TargetValue) => void }) {
  const [open, setOpen] = useState<Record<CategoryKind, boolean>>({ catalog: true, accessory: false, group: false });
  const { children, roots } = useMemo(() => {
    const ids = new Set(targets.categories.map(c => c.id));
    const children = new Map<string, TargetCategory[]>();
    const roots = new Map<CategoryKind, TargetCategory[]>();
    for (const category of targets.categories) {
      if (category.parentId && ids.has(category.parentId)) children.set(category.parentId, [...(children.get(category.parentId) ?? []), category]);
      else roots.set(category.kind, [...(roots.get(category.kind) ?? []), category]);
    }
    return { children, roots };
  }, [targets]);
  const selected = useMemo(() => new Set(value.categoryIds), [value.categoryIds]);

  const descendants = (id: string): string[] => (children.get(id) ?? []).flatMap(child => [child.id, ...descendants(child.id)]);
  const toggle = (category: TargetCategory) => {
    if (selected.has(category.id)) onChange({ ...value, categoryIds: value.categoryIds.filter(id => id !== category.id) });
    else {
      // A parent includes its subcategories: their own ticks are redundant.
      const inside = new Set(descendants(category.id));
      onChange({ ...value, categoryIds: [...value.categoryIds.filter(id => !inside.has(id)), category.id] });
    }
  };

  const renderNode = (category: TargetCategory, included: boolean, depth: number) => {
    const own = selected.has(category.id);
    const kids = children.get(category.id) ?? [];
    return (
      <li key={category.id}>
        <label className={cn("flex cursor-pointer items-center gap-2 py-1 pr-2 text-sm", INDENT[Math.min(depth, INDENT.length - 1)], included && "cursor-default text-muted-foreground")}>
          <input type="checkbox" className={checkboxClass} data-category-id={category.id} checked={own || included} disabled={included} onChange={() => toggle(category)} />
          <span className={cn(own && "font-semibold text-black")}>{category.name}</span>
          {included && <span className="text-xs">(included)</span>}
        </label>
        {kids.length > 0 && <ul>{kids.map(kid => renderNode(kid, included || own, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground" aria-live="polite">{value.categoryIds.length} {value.categoryIds.length === 1 ? "category" : "categories"} chosen. Ticking a category includes all its subcategories.</p>
      {SECTIONS.map(section => {
        const list = roots.get(section.kind) ?? [];
        const count = targets.categories.filter(c => c.kind === section.kind && selected.has(c.id)).length;
        const panel = `cat-${section.kind}`;
        return (
          <section key={section.kind} className="border border-[#d9d9d9]">
            <h4>
              <button type="button" aria-expanded={open[section.kind]} aria-controls={panel} onClick={() => setOpen(prev => ({ ...prev, [section.kind]: !prev[section.kind] }))}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-black hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-black">
                {open[section.kind] ? <ChevronDown aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
                <span>{section.label}</span>
                <span className="ml-auto font-normal text-muted-foreground">{count ? `${count} chosen` : `${targets.categories.filter(c => c.kind === section.kind).length} categories`}</span>
              </button>
            </h4>
            {open[section.kind] && (
              <div id={panel} className="max-h-72 overflow-y-auto border-t border-[#d9d9d9] px-3 py-2">
                {list.length ? <ul>{list.map(category => renderNode(category, false, 0))}</ul> : <p className="text-sm text-muted-foreground">No categories of this kind.</p>}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ProductList({ targets, value, onChange }: { targets: DiscountTargets; value: TargetValue; onChange: (value: TargetValue) => void }) {
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [onlyChosen, setOnlyChosen] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const index = useMemo(() => targets.products.map(product => ({
    product,
    text: [product.name, product.productCode ?? "", ...product.variants.flatMap(v => [v.sku, v.name])].join("\n").toLowerCase(),
  })), [targets]);
  const wholeSet = useMemo(() => new Set(value.productIds), [value.productIds]);
  const variantSet = useMemo(() => new Set(value.variantIds), [value.variantIds]);
  const chosen = (product: TargetProduct) => wholeSet.has(product.id) || product.variants.some(v => variantSet.has(v.id));

  const term = deferred.trim().toLowerCase();
  const matches = useMemo(() => index.filter(entry => (!term || term.split(/\s+/).every(part => entry.text.includes(part))) && (!onlyChosen || wholeSet.has(entry.product.id) || entry.product.variants.some(v => variantSet.has(v.id)))).map(entry => entry.product),
    [index, term, onlyChosen, wholeSet, variantSet]);
  const shown = matches.slice(0, limit);
  const skuCount = value.variantIds.length;

  const toggleWhole = (product: TargetProduct) => {
    if (wholeSet.has(product.id)) onChange({ ...value, productIds: value.productIds.filter(id => id !== product.id) });
    else {
      // The whole product includes every SKU: single-SKU ticks of it are dropped.
      const own = new Set(product.variants.map(v => v.id));
      onChange({ ...value, productIds: [...value.productIds, product.id], variantIds: value.variantIds.filter(id => !own.has(id)) });
    }
  };
  const toggleVariant = (variantId: string) => onChange({ ...value, variantIds: variantSet.has(variantId) ? value.variantIds.filter(id => id !== variantId) : [...value.variantIds, variantId] });
  const toggleOpen = (productId: string) => setExpanded(prev => { const next = new Set(prev); if (next.has(productId)) next.delete(productId); else next.add(productId); return next; });

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" aria-label="Search products or SKUs" value={query} onChange={e => { setQuery(e.target.value); setLimit(PAGE); }} placeholder="Name, SKU or product code"
            className="h-10 w-full border border-[#d9d9d9] bg-white pl-9 pr-3 text-sm text-black focus:border-black focus:outline-none" />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-black">
          <input type="checkbox" className={checkboxClass} checked={onlyChosen} onChange={e => { setOnlyChosen(e.target.checked); setLimit(PAGE); }} />
          Show chosen only
        </label>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        Chosen: {value.productIds.length} whole {value.productIds.length === 1 ? "product" : "products"}, {skuCount} single {skuCount === 1 ? "SKU" : "SKUs"} · {matches.length} of {targets.products.length} products shown
      </p>
      <ul aria-label="Products" className="max-h-[420px] divide-y divide-[#d9d9d9] overflow-y-auto border border-[#d9d9d9]">
        {shown.map(product => {
          const whole = wholeSet.has(product.id);
          const picked = whole ? product.variants.length : product.variants.filter(v => variantSet.has(v.id)).length;
          const open = expanded.has(product.id);
          const skuList = `skus-${product.id}`;
          return (
            <li key={product.id} data-product-id={product.id} className={cn(chosen(product) && "bg-[#f7f7f7]")}>
              <div className="flex items-center gap-2 px-2 py-1.5">
                <button type="button" aria-expanded={open} aria-controls={skuList} aria-label={`${open ? "Hide" : "Show"} SKUs of ${product.name}`} onClick={() => toggleOpen(product.id)}
                  disabled={!product.variants.length} className="flex h-7 w-7 shrink-0 items-center justify-center text-black hover:bg-muted focus-visible:outline-2 focus-visible:outline-black disabled:opacity-30">
                  {open ? <ChevronDown aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
                </button>
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" className={checkboxClass} data-whole-product checked={whole} onChange={() => toggleWhole(product)} aria-label={`Whole product ${product.name}`} />
                  <span className={cn("truncate", whole && "font-semibold")}>{product.name}</span>
                  {product.productCode && <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{product.productCode}</span>}
                </label>
                <span className={cn("shrink-0 tabular-nums text-xs", picked ? "font-semibold text-black" : "text-muted-foreground")}>{picked} of {product.variants.length} SKUs</span>
              </div>
              {open && (
                <ul id={skuList} aria-label={`SKUs of ${product.name}`} className="border-t border-[#ececec] bg-white py-1 pl-11 pr-2">
                  {product.variants.map(variant => (
                    <li key={variant.id}>
                      <label className={cn("flex cursor-pointer items-center gap-2 py-1 text-sm", whole && "cursor-default text-muted-foreground")}>
                        <input type="checkbox" className={checkboxClass} data-variant-id={variant.id} checked={whole || variantSet.has(variant.id)} disabled={whole} onChange={() => toggleVariant(variant.id)} aria-label={`SKU ${variant.sku}${variant.name ? ` (${variant.name})` : ""}`} />
                        <span className="tabular-nums">{variant.sku || "No SKU"}</span>
                        {variant.name && <span className="truncate text-muted-foreground">{variant.name}</span>}
                        {whole && <span className="text-xs">(included)</span>}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
        {!shown.length && <li className="p-3 text-sm text-muted-foreground">No products match.</li>}
      </ul>
      {matches.length > shown.length && (
        <button type="button" onClick={() => setLimit(limit + PAGE)} className="text-xs font-semibold text-black underline focus-visible:outline-2 focus-visible:outline-black">
          Show {Math.min(PAGE, matches.length - shown.length)} more ({matches.length - shown.length} not shown; search to narrow)
        </button>
      )}
    </div>
  );
}
