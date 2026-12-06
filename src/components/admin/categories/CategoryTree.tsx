"use client";

import type { ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { StatusBadge } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import type { AdminNode, CategoryTree as Tree, Translate } from "./category-api";
import { MAX_PROMOS } from "./drafts";
import { headingName, placementLabel, selectionId, sortedGroups, type Selection, type Tab } from "./selection";

// Owner 2026-12-06 (M6): the left pane of Admin ▸ Categories. A foldable tree; every row says what it is (type
// chip), whether customers see it (Hidden badge) and how many products it has; the row being edited is
// highlighted; "+ Add …" sits at the end of each level. Rows keep the data-category / data-menu-* hooks.

/** What a row is; the chip text is categories.chip.<code>. */
export type Chip = "item" | "heading" | "link" | "category" | "type" | "series" | "promo" | "group";

const CHIP_CLASS: Record<Chip, string> = {
  item: "border-black bg-black text-white",
  heading: "border-[#d9d9d9] bg-[#d9d9d9] text-black", // i18n-ignore (CSS classes, not text)
  link: "border-black bg-white text-black",
  category: "border-[#8c8c8c] bg-white text-[#333]",
  type: "border-[#8c8c8c] bg-white text-[#333]",
  series: "border-[#8c8c8c] bg-white text-[#333]",
  promo: "border-[#8c8c8c] bg-[#f2f2f2] text-[#333]",
  group: "border-dashed border-[#8c8c8c] bg-white text-[#595959]",
};

export function TypeChip({ chip }: { chip: Chip }) {
  const t = useTranslations("categories.chip");
  // min-width, not width: Russian and Kazakh chip words are longer than the English ones and must not be cut.
  return <span className={cn("inline-flex min-w-[68px] shrink-0 justify-center whitespace-nowrap border px-1 py-px text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em]", CHIP_CLASS[chip])}>{t(chip)}</span>;
}

type HookAttr = "data-category" | "data-menu-group" | "data-menu-link" | "data-menu-promo" | "data-menu-promos";
interface Row {
  selection: Selection;
  label: string;
  chip: Chip;
  /** A short grey note after the name ("column 2", "own page"). */
  note?: string;
  hidden?: boolean;
  badges?: string[];
  count?: string;
  /** Not shown to customers for another reason (inside a hidden heading, category hidden). */
  dim?: boolean;
  hook?: [HookAttr, string];
  children?: Row[];
  adds?: { label: string; selection: Selection }[];
}

// `t` reads the "categories" catalog; category names, link texts and headings are data and stay as typed (EN).
const nodeRow = (t: Translate, node: AdminNode, selection: Selection, chip: Chip, extra: Partial<Row> = {}): Row => ({
  selection, label: node.name.en, chip, hidden: !node.navVisible && node.kind !== "group", count: t("products", { count: node.productCount }), hook: ["data-category", node.key], ...extra,
});

function menuRows(tree: Tree, t: Translate): Row[] {
  const names = { products: t("headingName.products"), none: t("headingName.none") };
  return tree.menu.map(item => {
    const groups: Row[] = sortedGroups(item).map(group => {
      const groupSelection: Selection = { kind: "group", item: item.key, group: group.id };
      const children: Row[] = group.products
        ? item.placements.map(placement => nodeRow(t, placement, { kind: "placement", item: item.key, key: placement.key }, "category", {
          label: placementLabel(placement), note: placement.key === item.key ? t("tree.ownPage") : undefined, dim: group.hidden,
        }))
        : group.links.map(link => ({
          selection: { kind: "link", item: item.key, group: group.id, link: link.id }, label: link.label.en, chip: "link" as const, hidden: link.hidden,
          dim: group.hidden || (link.category !== null && link.category.state !== "shown"),
          badges: [link.category?.state === "hidden" ? t("tree.categoryHidden") : "", link.category?.state === "removed" ? t("tree.categoryDeleted") : ""].filter(Boolean),
          note: link.external ? t("tree.external") : undefined, hook: ["data-menu-link", link.id] as [HookAttr, string],
        }));
      return {
        selection: groupSelection, label: headingName(group.heading, group.products, names), chip: "heading", note: t("tree.column", { column: group.column + 1 }), hidden: group.hidden,
        count: group.products ? t("tree.inList", { count: item.placements.length }) : t("tree.links", { count: group.links.length }), hook: ["data-menu-group", group.id], children,
        adds: [group.products ? { label: t("tree.add.subcategory"), selection: { kind: "new-placement", item: item.key } } : { label: t("tree.add.link"), selection: { kind: "new-link", item: item.key, group: group.id } }],
      };
    });
    const promos = item.layout.promos ?? [];
    const promoRow: Row = {
      selection: { kind: "promos", item: item.key }, label: t("tree.promoPictures"), chip: "group", count: `${promos.length} / ${MAX_PROMOS}`, hook: ["data-menu-promos", item.key],
      children: promos.map(promo => ({ selection: { kind: "promo", item: item.key, promo: promo.id }, label: promo.title.en ?? t("tree.untitled"), chip: "promo", hidden: !!promo.hidden, hook: ["data-menu-promo", promo.id] })),
      adds: promos.length < MAX_PROMOS ? [{ label: t("tree.add.promo"), selection: { kind: "new-promo", item: item.key } }] : [],
    };
    const others: Row[] = item.others.length ? [{
      selection: { kind: "others", item: item.key }, label: t("tree.moreCategories"), chip: "group", count: String(item.others.length),
      children: item.others.map(node => nodeRow(t, node, { kind: "other", item: item.key, key: node.key }, "category", {
        note: item.groups.some(group => group.links.some(link => link.category?.key === node.key)) ? t("tree.linkedFromHeading") : undefined,
      })),
    }] : [];
    return nodeRow(t, item, { kind: "item", item: item.key }, "item", {
      children: [...groups, promoRow, ...others],
      adds: [{ label: t("tree.add.heading"), selection: { kind: "new-group", item: item.key } }],
    });
  });
}

function accessoryRows(tree: Tree, t: Translate): Row[] {
  return tree.accessories.map(accessory => nodeRow(t, accessory, { kind: "accessory", key: accessory.key }, "category", {
    children: accessory.children.map(node => nodeRow(t, node, { kind: "type", accessory: accessory.key, key: node.key }, "type", { note: node.parentKey === accessory.key ? undefined : t("tree.nestedType") })),
    adds: [{ label: t("tree.add.type"), selection: { kind: "new-type", accessory: accessory.key } }],
  }));
}

const seriesRows = (tree: Tree, t: Translate): Row[] => tree.series.map(node => nodeRow(t, node, { kind: "series", key: node.key }, "series"));

const INDENT = ["pl-1", "pl-6", "pl-11", "pl-16", "pl-21"];

function TreeRows({ rows, depth, selectedId, expanded, onSelect, onToggle }: {
  rows: Row[]; depth: number; selectedId: string | null; expanded: Set<string>; onSelect: (selection: Selection) => void; onToggle: (id: string) => void;
}) {
  const t = useTranslations("categories.tree");
  const tc = useTranslations("common");
  return (
    <>
      {rows.map(row => {
        const id = selectionId(row.selection);
        const foldable = !!(row.children?.length || row.adds?.length);
        const open = foldable && expanded.has(id);
        const selected = id === selectedId;
        const hook = row.hook ? { [row.hook[0]]: row.hook[1] } : {};
        return (
          <li key={id}>
            <div {...hook} className={cn("flex items-center gap-1 border-b border-l-4 border-b-[#ededed] pr-2", INDENT[Math.min(depth, INDENT.length - 1)], selected ? "border-l-black bg-[#f2f2f2]" : "border-l-transparent hover:bg-[#fafafa]")}>
              {foldable
                ? <button type="button" aria-label={t(open ? "fold" : "unfold", { name: row.label })} aria-expanded={open} onClick={() => onToggle(id)} className="flex h-7 w-6 shrink-0 items-center justify-center text-[#595959] hover:text-black focus-visible:outline-2 focus-visible:outline-black">
                  {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
                </button>
                : <span className="w-6 shrink-0" aria-hidden />}
              <button type="button" aria-current={selected ? "true" : undefined} onClick={() => onSelect(row.selection)}
                className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left focus-visible:outline-2 focus-visible:outline-black">
                <TypeChip chip={row.chip} />
                <span className={cn("min-w-0 truncate text-[14px]", depth === 0 && "font-medium", row.hidden || row.dim ? "text-[#8c8c8c]" : "text-black")}>{row.label}</span>
                {row.note && <span className="hidden shrink-0 text-[12px] text-[#8c8c8c] sm:inline">{row.note}</span>}
                {row.hidden && <StatusBadge tone="muted">{tc("status.hidden")}</StatusBadge>}
                {row.badges?.map(badge => <StatusBadge key={badge} tone="muted">{badge}</StatusBadge>)}
                {row.count && <span className="ml-auto shrink-0 pl-2 text-[12px] tabular-nums text-[#595959]">{row.count}</span>}
              </button>
            </div>
            {open && (
              <ul>
                {row.children && <TreeRows rows={row.children} depth={depth + 1} selectedId={selectedId} expanded={expanded} onSelect={onSelect} onToggle={onToggle} />}
                {row.adds?.map(add => <AddRow key={add.label} depth={depth + 1} label={add.label} selected={selectionId(add.selection) === selectedId} onClick={() => onSelect(add.selection)} />)}
              </ul>
            )}
          </li>
        );
      })}
    </>
  );
}

function AddRow({ depth, label, selected, onClick }: { depth: number; label: string; selected: boolean; onClick: () => void }) {
  return (
    <li className={cn("border-b border-l-4 border-b-[#ededed]", INDENT[Math.min(depth, INDENT.length - 1)], selected ? "border-l-black bg-[#f2f2f2]" : "border-l-transparent")}>
      <button type="button" onClick={onClick} aria-current={selected ? "true" : undefined}
        className="flex items-center gap-1.5 py-2 pl-7 text-[13px] text-[#106fad] hover:text-[#0d5a8c] hover:underline focus-visible:outline-2 focus-visible:outline-black">
        <Plus className="h-4 w-4" aria-hidden />{label}
      </button>
    </li>
  );
}

export function CategoryTree({ tree, tab, selectedId, expanded, onSelect, onToggle, footer }: {
  tree: Tree; tab: Tab; selectedId: string | null; expanded: Set<string>;
  onSelect: (selection: Selection) => void; onToggle: (id: string) => void; footer?: ReactNode;
}) {
  const t = useTranslations("categories");
  const shared = { depth: 0, selectedId, expanded, onSelect, onToggle };
  const add = tab === "menu" ? { label: t("tree.add.item"), selection: { kind: "new-item" } as const }
    : tab === "accessories" ? { label: t("tree.add.accessory"), selection: { kind: "new-accessory" } as const }
      : { label: t("tree.add.series"), selection: { kind: "new-series" } as const };
  return (
    <nav aria-label={t("tree.label")} className="min-w-0 border border-[#d9d9d9] bg-white">
      {tab === "menu"
        ? menuRows(tree, t).map(row => (
          // One section per top item, named after it (the smoke test and screen readers find a menu by its name).
          <section key={selectionId(row.selection)} aria-label={row.label}><ul><TreeRows rows={[row]} {...shared} /></ul></section>
        ))
        : <ul><TreeRows rows={tab === "accessories" ? accessoryRows(tree, t) : seriesRows(tree, t)} {...shared} /></ul>}
      <ul><AddRow depth={0} label={add.label} selected={selectionId(add.selection) === selectedId} onClick={() => onSelect(add.selection)} /></ul>
      {footer}
    </nav>
  );
}
