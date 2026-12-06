"use client";

import type { ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { StatusBadge } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import type { AdminNode, CategoryTree as Tree } from "./category-api";
import { MAX_PROMOS } from "./drafts";
import { headingName, placementLabel, selectionId, sortedGroups, type Selection, type Tab } from "./selection";

// Owner 2026-12-06 (M6): the left pane of Admin ▸ Categories. A foldable tree; every row says what it is (type
// chip), whether customers see it (Hidden badge) and how many products it has; the row being edited is
// highlighted; "+ Add …" sits at the end of each level. Rows keep the data-category / data-menu-* hooks.

export type Chip = "Top item" | "Heading" | "Link" | "Category" | "Type" | "Series" | "Promo" | "Group";

const CHIP_CLASS: Record<Chip, string> = {
  "Top item": "border-black bg-black text-white",
  Heading: "border-[#d9d9d9] bg-[#d9d9d9] text-black",
  Link: "border-black bg-white text-black",
  Category: "border-[#8c8c8c] bg-white text-[#333]",
  Type: "border-[#8c8c8c] bg-white text-[#333]",
  Series: "border-[#8c8c8c] bg-white text-[#333]",
  Promo: "border-[#f2f2f2] bg-[#f2f2f2] text-[#333]",
  Group: "border-dashed border-[#8c8c8c] bg-white text-[#595959]",
};

export function TypeChip({ chip }: { chip: Chip }) {
  return <span className={cn("inline-flex w-[68px] shrink-0 justify-center border px-1 py-px text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em]", CHIP_CLASS[chip])}>{chip}</span>;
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

const products = (count: number) => `${count} ${count === 1 ? "product" : "products"}`;
const nodeRow = (node: AdminNode, selection: Selection, chip: Chip, extra: Partial<Row> = {}): Row => ({
  selection, label: node.name.en, chip, hidden: !node.navVisible && node.kind !== "group", count: products(node.productCount), hook: ["data-category", node.key], ...extra,
});

function menuRows(tree: Tree): Row[] {
  return tree.menu.map(item => {
    const groups: Row[] = sortedGroups(item).map(group => {
      const groupSelection: Selection = { kind: "group", item: item.key, group: group.id };
      const children: Row[] = group.products
        ? item.placements.map(placement => nodeRow(placement, { kind: "placement", item: item.key, key: placement.key }, "Category", {
          label: placementLabel(placement), note: placement.key === item.key ? "own page" : undefined, dim: group.hidden,
        }))
        : group.links.map(link => ({
          selection: { kind: "link", item: item.key, group: group.id, link: link.id }, label: link.label.en, chip: "Link" as const, hidden: link.hidden,
          dim: group.hidden || (link.category !== null && link.category.state !== "shown"),
          badges: [link.category?.state === "hidden" ? "Category hidden" : "", link.category?.state === "removed" ? "Category deleted" : ""].filter(Boolean),
          note: link.external ? "external" : undefined, hook: ["data-menu-link", link.id] as [HookAttr, string],
        }));
      return {
        selection: groupSelection, label: headingName(group.heading, group.products), chip: "Heading", note: `column ${group.column + 1}`, hidden: group.hidden,
        count: group.products ? `${item.placements.length} in list` : `${group.links.length} ${group.links.length === 1 ? "link" : "links"}`, hook: ["data-menu-group", group.id], children,
        adds: [group.products ? { label: "Add subcategory", selection: { kind: "new-placement", item: item.key } } : { label: "Add link", selection: { kind: "new-link", item: item.key, group: group.id } }],
      };
    });
    const promos = item.layout.promos ?? [];
    const promoRow: Row = {
      selection: { kind: "promos", item: item.key }, label: "Promo pictures", chip: "Group", count: `${promos.length} / ${MAX_PROMOS}`, hook: ["data-menu-promos", item.key],
      children: promos.map(promo => ({ selection: { kind: "promo", item: item.key, promo: promo.id }, label: promo.title.en ?? "(untitled)", chip: "Promo", hidden: !!promo.hidden, hook: ["data-menu-promo", promo.id] })),
      adds: promos.length < MAX_PROMOS ? [{ label: "Add promo picture", selection: { kind: "new-promo", item: item.key } }] : [],
    };
    const others: Row[] = item.others.length ? [{
      selection: { kind: "others", item: item.key }, label: "More categories", chip: "Group", count: String(item.others.length),
      children: item.others.map(node => nodeRow(node, { kind: "other", item: item.key, key: node.key }, "Category", {
        note: item.groups.some(group => group.links.some(link => link.category?.key === node.key)) ? "linked from a heading" : undefined,
      })),
    }] : [];
    return nodeRow(item, { kind: "item", item: item.key }, "Top item", {
      children: [...groups, promoRow, ...others],
      adds: [{ label: "Add heading", selection: { kind: "new-group", item: item.key } }],
    });
  });
}

function accessoryRows(tree: Tree): Row[] {
  return tree.accessories.map(accessory => nodeRow(accessory, { kind: "accessory", key: accessory.key }, "Category", {
    children: accessory.children.map(node => nodeRow(node, { kind: "type", accessory: accessory.key, key: node.key }, "Type", { note: node.parentKey === accessory.key ? undefined : "nested type" })),
    adds: [{ label: "Add type", selection: { kind: "new-type", accessory: accessory.key } }],
  }));
}

const seriesRows = (tree: Tree): Row[] => tree.series.map(node => nodeRow(node, { kind: "series", key: node.key }, "Series"));

const INDENT = ["pl-1", "pl-6", "pl-11", "pl-16", "pl-21"];

function TreeRows({ rows, depth, selectedId, expanded, onSelect, onToggle }: {
  rows: Row[]; depth: number; selectedId: string | null; expanded: Set<string>; onSelect: (selection: Selection) => void; onToggle: (id: string) => void;
}) {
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
                ? <button type="button" aria-label={`${open ? "Fold" : "Unfold"} ${row.label}`} aria-expanded={open} onClick={() => onToggle(id)} className="flex h-7 w-6 shrink-0 items-center justify-center text-[#595959] hover:text-black focus-visible:outline-2 focus-visible:outline-black">
                  {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
                </button>
                : <span className="w-6 shrink-0" aria-hidden />}
              <button type="button" aria-current={selected ? "true" : undefined} onClick={() => onSelect(row.selection)}
                className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left focus-visible:outline-2 focus-visible:outline-black">
                <TypeChip chip={row.chip} />
                <span className={cn("min-w-0 truncate text-[14px]", depth === 0 && "font-medium", row.hidden || row.dim ? "text-[#8c8c8c]" : "text-black")}>{row.label}</span>
                {row.note && <span className="hidden shrink-0 text-[12px] text-[#8c8c8c] sm:inline">{row.note}</span>}
                {row.hidden && <StatusBadge tone="muted">Hidden</StatusBadge>}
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
  const shared = { depth: 0, selectedId, expanded, onSelect, onToggle };
  const add = tab === "menu" ? { label: "Add top item", selection: { kind: "new-item" } as const }
    : tab === "accessories" ? { label: "Add accessory category", selection: { kind: "new-accessory" } as const }
      : { label: "Add series", selection: { kind: "new-series" } as const };
  return (
    <nav aria-label="Categories tree" className="min-w-0 border border-[#d9d9d9] bg-white">
      {tab === "menu"
        ? menuRows(tree).map(row => (
          // One section per top item, named after it (the smoke test and screen readers find a menu by its name).
          <section key={selectionId(row.selection)} aria-label={row.label}><ul><TreeRows rows={[row]} {...shared} /></ul></section>
        ))
        : <ul><TreeRows rows={tab === "accessories" ? accessoryRows(tree) : seriesRows(tree)} {...shared} /></ul>}
      <ul><AddRow depth={0} label={add.label} selected={selectionId(add.selection) === selectedId} onClick={() => onSelect(add.selection)} /></ul>
      {footer}
    </nav>
  );
}
