"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronRight, Search, Star, TriangleAlert, X } from "lucide-react";
import { useCategoryTree } from "@/components/admin/catalog/useCategoryTree";
import { Button } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import {
  buildCategoryPickerTree,
  filterPickerTree,
  pickerPath,
  type CategoryPickerTree,
  type PickerHeading,
  type PickerNode,
} from "@/lib/admin/category-picker-tree";
import { setPrimaryCategory, toggleCategory, type CategoryRef } from "@/lib/admin/taxonomy-tree";
import { inputClass } from "./shared";

type Section = "menu" | "accessories" | "series" | "other";
interface Labels { products: string; more: string; accessories: string; series: string; other: string }
interface Placed { path: string[]; section: Section }

// pickerPath() returns English constants for its structural labels; this swaps them for the admin's language.
// It walks the tree in the same order as pickerPath so the label slots line up with the path it returned.
function placeOf(tree: CategoryPickerTree, key: string, labels: Labels): Placed | null {
  const path = pickerPath(tree, key);
  if (!path) return null;
  const localized = [...path];
  for (const accessory of tree.accessories) {
    if (accessory.node.key === key || accessory.types.some((node) => node.key === key)) {
      localized[0] = labels.accessories;
      return { path: localized, section: "accessories" };
    }
  }
  for (const item of tree.menu) {
    if (item.node.key === key) return { path: localized, section: "menu" };
    const heading = item.headings.find((entry) => entry.nodes.some((node) => node.key === key));
    if (heading) {
      if (heading.title === null && heading.products) localized[1] = labels.products;
      return { path: localized, section: "menu" };
    }
    if (item.more.some((node) => node.key === key)) {
      localized[1] = labels.more;
      return { path: localized, section: "menu" };
    }
  }
  if (tree.series.some((node) => node.key === key)) {
    localized[0] = labels.series;
    return { path: localized, section: "series" };
  }
  localized[0] = labels.other;
  return { path: localized, section: "other" };
}

// Every id that must be open so the selected keys are visible: top item keys, heading ids, `<item>:more`, accessory keys.
function idsToReveal(tree: CategoryPickerTree, keys: ReadonlySet<string>): Set<string> {
  const open = new Set<string>();
  if (!keys.size) return open;
  for (const item of tree.menu) {
    for (const heading of item.headings) if (heading.nodes.some((node) => keys.has(node.key))) { open.add(item.node.key); open.add(heading.id); }
    if (item.more.some((node) => keys.has(node.key))) { open.add(item.node.key); open.add(`${item.node.key}:more`); }
  }
  for (const accessory of tree.accessories) if (accessory.types.some((node) => keys.has(node.key))) open.add(accessory.node.key);
  return open;
}

const DEPTH_PADDING = ["pl-1", "pl-[22px]", "pl-[40px]", "pl-[58px]"];

// Categories (plan 2026-12-17, M3): the same structure as Admin > Categories (Menu > heading > categories, Accessories,
// Series), a checkbox per category, exactly one primary (star), selected chips on top. Saved to product_categories by key.
export function CategoryPicker({ value, onChange }: { value: CategoryRef[]; onChange: (next: CategoryRef[]) => void }) {
  const t = useTranslations("products");
  const tt = useTranslations("products.catalog.taxonomy");
  const tc = useTranslations("common");
  const { tree, nodes, error, loading, retry } = useCategoryTree();
  const [query, setQuery] = useState("");
  const [initialKeys] = useState(() => new Set(value.map((item) => item.key)));
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(() => new Map());

  const labels: Labels = {
    products: t("categoryPicker.products"),
    more: t("categoryPicker.moreCategories"),
    accessories: t("categoryPicker.section.accessories"),
    series: t("categoryPicker.section.series"),
    other: t("categoryPicker.section.other"),
  };
  const picker = useMemo(() => (tree && nodes ? buildCategoryPickerTree(tree, nodes) : null), [tree, nodes]);
  const filtered = useMemo(() => (picker ? filterPickerTree(picker, query) : null), [picker, query]);
  const revealed = useMemo(() => (picker ? idsToReveal(picker, initialKeys) : new Set<string>()), [picker, initialKeys]);
  const selected = useMemo(() => new Map(value.map((item) => [item.key, item.primary])), [value]);
  const searching = query.trim().length > 0;
  const view = filtered?.tree ?? picker;

  const isOpen = (id: string) => toggled.get(id) ?? (searching ? filtered?.expanded.has(id) === true : revealed.has(id));
  const toggleOpen = (id: string) => setToggled((previous) => new Map(previous).set(id, !isOpen(id)));
  const toggle = (key: string) => onChange(toggleCategory(value, key));
  const makePrimary = (key: string) => onChange(setPrimaryCategory(value, key));
  const countIn = (nodesIn: readonly PickerNode[]) => new Set(nodesIn.filter((node) => selected.has(node.key)).map((node) => node.key)).size;

  const sectionOf = useMemo(() => {
    const result = new Map<string, Section>();
    if (picker) for (const item of value) { const placed = placeOf(picker, item.key, labels); if (placed) result.set(item.key, placed.section); }
    return result;
    // labels only changes with the locale, which remounts the editor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picker, value]);

  const hiddenTag = (hidden: boolean) =>
    hidden ? <span className="shrink-0 border border-[#d9d9d9] px-1 text-[10px] uppercase tracking-[0.04em] text-[#666]">{t("categoryPicker.hidden")}</span> : null;

  const chevron = (id: string, name: string, open: boolean) => (
    <button
      type="button"
      onClick={() => toggleOpen(id)}
      aria-label={open ? tt("collapse", { name }) : tt("expand", { name })}
      aria-expanded={open}
      className="grid h-6 w-6 shrink-0 place-items-center text-[#666] hover:text-black focus-visible:outline-2 focus-visible:outline-black"
    >
      <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-90")} aria-hidden="true" />
    </button>
  );
  const spacer = <span className="h-6 w-6 shrink-0" aria-hidden="true" />;

  const checkRow = (node: PickerNode, depth: number, opts: { id?: string; open?: boolean; inside?: number } = {}) => {
    const checked = selected.has(node.key);
    const primary = selected.get(node.key) === true;
    const expandable = opts.id !== undefined;
    return (
      <div className={cn("flex items-center gap-1 pr-1 hover:bg-[#f5f5f5]", DEPTH_PADDING[Math.min(depth, DEPTH_PADDING.length - 1)])}>
        {expandable ? chevron(opts.id as string, node.name, opts.open === true) : spacer}
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5">
          <input
            type="checkbox"
            checked={checked}
            onChange={() => toggle(node.key)}
            className="h-4 w-4 shrink-0 cursor-pointer rounded-none border-2 border-[#737373] accent-black"
          />
          <span className={cn("truncate text-[13px]", checked ? "font-medium text-black" : "text-[#333]")}>{node.name}</span>
          {hiddenTag(node.hidden)}
          {(opts.inside ?? 0) > 0 && <span className="shrink-0 text-[11px] text-[#666]">{tt("selectedInside", { count: opts.inside ?? 0 })}</span>}
        </label>
        {checked && (
          <button
            type="button"
            onClick={() => makePrimary(node.key)}
            aria-pressed={primary}
            aria-label={primary ? tt("isPrimary", { name: node.name }) : tt("makePrimaryFor", { name: node.name })}
            title={primary ? tt("primaryTitle") : tt("makePrimary")}
            className={cn(
              "mr-1 inline-flex h-7 shrink-0 items-center gap-1 px-1.5 text-[11px] uppercase tracking-[0.04em] focus-visible:outline-2 focus-visible:outline-black",
              primary ? "text-black" : "text-[#999] hover:text-black",
            )}
          >
            <Star className={cn("h-3.5 w-3.5", primary && "fill-[#f0b800] text-[#b38900]")} aria-hidden="true" />
            {primary && <span>{tt("primary")}</span>}
          </button>
        )}
      </div>
    );
  };

  const groupRow = (id: string, title: string, hidden: boolean, depth: number, open: boolean, inside: number) => (
    <div className={cn("flex items-center gap-1 pr-1", DEPTH_PADDING[Math.min(depth, DEPTH_PADDING.length - 1)])}>
      {chevron(id, title, open)}
      <span className="min-w-0 truncate py-1.5 text-[12px] font-bold uppercase tracking-[0.04em] text-[#444]">{title}</span>
      {hiddenTag(hidden)}
      {inside > 0 && <span className="shrink-0 text-[11px] text-[#666]">{tt("selectedInside", { count: inside })}</span>}
    </div>
  );

  const renderHeading = (heading: PickerHeading) => {
    const open = isOpen(heading.id);
    const title = heading.title ?? (heading.products ? labels.products : t("categoryPicker.noHeading"));
    return (
      <li key={heading.id} role="treeitem" aria-expanded={open} aria-selected={false}>
        {groupRow(heading.id, title, heading.hidden, 1, open, open ? 0 : countIn(heading.nodes))}
        {open && (
          <ul role="group">
            {heading.nodes.map((node) => (
              <li key={`${heading.id}/${node.key}`} role="treeitem" aria-selected={selected.has(node.key)}>{checkRow(node, 2)}</li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  const renderMenu = (menu: CategoryPickerTree["menu"]) =>
    menu.map((item) => {
      const key = item.node.key;
      const open = isOpen(key);
      const moreId = `${key}:more`;
      const moreOpen = isOpen(moreId);
      const expandable = item.headings.length > 0 || item.more.length > 0;
      const inside = open ? 0 : countIn([...item.headings.flatMap((heading) => heading.nodes), ...item.more]);
      return (
        // The website menu does not link a top item as a whole category: it is a heading here too, with no tickbox.
        // Only the categories inside it can be picked.
        <li key={key} role="treeitem" aria-expanded={expandable ? open : undefined} aria-selected={false}>
          {expandable ? groupRow(key, item.node.name, item.node.hidden, 0, open, inside) : (
            <div className={cn("flex items-center gap-1 pr-1", DEPTH_PADDING[0])}>
              {spacer}
              <span className="min-w-0 truncate py-1.5 text-[12px] font-bold uppercase tracking-[0.04em] text-[#444]">{item.node.name}</span>
              {hiddenTag(item.node.hidden)}
            </div>
          )}
          {open && expandable && (
            <ul role="group">
              {item.headings.map((heading) => renderHeading(heading))}
              {item.more.length > 0 && (
                <li role="treeitem" aria-expanded={moreOpen} aria-selected={false}>
                  {groupRow(moreId, labels.more, false, 1, moreOpen, moreOpen ? 0 : countIn(item.more))}
                  {moreOpen && (
                    <ul role="group">
                      {item.more.map((node) => (
                        <li key={`${moreId}/${node.key}`} role="treeitem" aria-selected={selected.has(node.key)}>{checkRow(node, 2)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              )}
            </ul>
          )}
        </li>
      );
    });

  const renderAccessories = (accessories: CategoryPickerTree["accessories"]) =>
    accessories.map((accessory) => {
      const key = accessory.node.key;
      const open = isOpen(key);
      const expandable = accessory.types.length > 0;
      return (
        <li key={key} role="treeitem" aria-expanded={expandable ? open : undefined} aria-selected={selected.has(key)}>
          {checkRow(accessory.node, 0, { id: expandable ? key : undefined, open, inside: open ? 0 : countIn(accessory.types) })}
          {open && expandable && (
            <ul role="group">
              {accessory.types.map((node) => (
                <li key={`${key}/${node.key}`} role="treeitem" aria-selected={selected.has(node.key)}>{checkRow(node, 1)}</li>
              ))}
            </ul>
          )}
        </li>
      );
    });

  const renderFlat = (list: readonly PickerNode[]) =>
    list.map((node) => <li key={node.key} role="treeitem" aria-selected={selected.has(node.key)}>{checkRow(node, 0)}</li>);

  const sections: { id: Section; empty: boolean; scroll: string; body: React.ReactNode }[] = view
    ? [
        { id: "menu", empty: view.menu.length === 0, scroll: "max-h-[420px]", body: renderMenu(view.menu) },
        { id: "accessories", empty: view.accessories.length === 0, scroll: "max-h-[200px]", body: renderAccessories(view.accessories) },
        { id: "series", empty: view.series.length === 0, scroll: "max-h-[200px]", body: renderFlat(view.series) },
        { id: "other", empty: view.other.length === 0, scroll: "max-h-[200px]", body: renderFlat(view.other) },
      ]
    : [];
  const visible = sections.filter((section) => !(section.id === "other" && section.empty) && !(searching && section.empty));
  const renderSection = (section: (typeof sections)[number]) => {
    const count = value.filter((item) => sectionOf.get(item.key) === section.id).length;
    const title = t(`categoryPicker.section.${section.id}`);
    return (
      <section key={section.id} aria-label={title} className="border border-[#d9d9d9] bg-white">
        <h4 className="flex items-center justify-between border-b border-[#e5e5e5] px-3 py-2 text-[12px] font-bold uppercase tracking-[0.04em] text-black">
          {title}
          {count > 0 && <span className="font-normal normal-case tracking-normal text-[#666]">{t("categoryPicker.count", { count })}</span>}
        </h4>
        <div className={cn("overflow-y-auto", section.scroll)}>
          {section.empty ? (
            <p className="px-3 py-3 text-[13px] text-[#666]">{tt("none")}</p>
          ) : (
            <ul role="tree" aria-label={title} className="py-1">{section.body}</ul>
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-3">
      <div className="min-h-[40px] border border-[#d9d9d9] bg-white p-2" aria-live="polite">
        {value.length === 0 ? (
          <p className="px-1 py-1 text-[13px] text-[#666]">{t("categoryPicker.empty")}</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5" aria-label={t("categoryPicker.selected")}>
            {value.map((item) => {
              const placed = picker ? placeOf(picker, item.key, labels) : null;
              const missing = picker !== null && placed === null;
              const label = placed ? placed.path.join(" › ") : item.key;
              const name = placed ? placed.path[placed.path.length - 1] : item.key;
              return (
                <li
                  key={item.key}
                  className={cn(
                    "inline-flex max-w-full items-center gap-1 border py-0.5 pl-2 pr-0.5 text-[12px]",
                    item.primary ? "border-black bg-black text-white" : "border-[#d9d9d9] bg-[#f5f5f5] text-black",
                    missing && !item.primary && "border-[#c20f2f] bg-[#fdf2f4]",
                  )}
                >
                  {item.primary && <Star className="h-3 w-3 shrink-0 fill-[#f0b800] text-[#f0b800]" aria-label={t("categoryPicker.primary")} />}
                  {missing && <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-[#c20f2f]" role="img" aria-label={t("categoryPicker.missing")} />}
                  <span className="truncate" title={missing ? `${label} — ${t("categoryPicker.missing")}` : label}>{label}</span>
                  {!item.primary && (
                    <button
                      type="button"
                      onClick={() => makePrimary(item.key)}
                      className="px-1 text-[11px] text-[#106fad] hover:underline"
                      aria-label={t("categoryPicker.makePrimaryFor", { name })}
                    >
                      {t("categoryPicker.makePrimary")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toggle(item.key)}
                    className={cn("grid h-6 w-6 place-items-center", item.primary ? "hover:bg-white/15" : "hover:bg-[#e5e5e5]")}
                    aria-label={t("categoryPicker.remove", { name })}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#808080]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("categoryPicker.searchPlaceholder")}
          aria-label={t("categoryPicker.search")}
          className={cn(inputClass, "h-10 pl-9")}
        />
      </div>
      {searching && filtered && !error && !loading && (
        <p className="text-[12px] text-[#666]" aria-live="polite">{filtered.matches > 0 ? t("categoryPicker.matches", { count: filtered.matches }) : tt("noMatch")}</p>
      )}

      {error ? (
        <div role="alert" className="flex items-center justify-between gap-3 border border-[#c20f2f] bg-[#fdf2f4] px-3 py-2 text-[13px] text-[#8a0b21]">
          <span>{error}</span>
          <Button size="sm" variant="secondary" onClick={retry}>{tc("actions.retry")}</Button>
        </div>
      ) : loading || !view ? (
        <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]" aria-busy="true" aria-label={t("categoryPicker.loading")}>
          {[0, 1].map((i) => (
            <div key={i} className="h-64 animate-pulse border border-[#e5e5e5] bg-[#f5f5f5]" />
          ))}
        </div>
      ) : searching && filtered?.matches === 0 ? null : (
        <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-3">{visible.filter((section) => section.id === "menu").map(renderSection)}</div>
          <div className="space-y-3">{visible.filter((section) => section.id !== "menu").map(renderSection)}</div>
        </div>
      )}
    </div>
  );
}
