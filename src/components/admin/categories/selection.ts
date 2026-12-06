import type { AdminAccessory, AdminMenuGroup, AdminMenuItem, AdminMenuLink, AdminNode, AdminPlacement, CategoryTree, LayoutGroup, LayoutLink, LayoutPromo } from "./category-api";

// Owner 2026-12-06 (M6): what is being edited in Admin ▸ Categories is a path in the tree, not a category key —
// the same key can be a top item, its own-page row in the Products column, a row under several menus and a
// "More categories" row. `new-*` selections are the "+ Add …" rows: the editor opens empty and Save creates.

export type Tab = "menu" | "accessories" | "series";

export type Selection =
  | { kind: "item"; item: string }
  | { kind: "group"; item: string; group: string }
  | { kind: "placement"; item: string; key: string }
  | { kind: "link"; item: string; group: string; link: string }
  | { kind: "promos"; item: string }
  | { kind: "promo"; item: string; promo: string }
  | { kind: "others"; item: string }
  | { kind: "other"; item: string; key: string }
  | { kind: "accessory"; key: string }
  | { kind: "type"; accessory: string; key: string }
  | { kind: "series"; key: string }
  | { kind: "new-item" }
  | { kind: "new-group"; item: string }
  | { kind: "new-placement"; item: string }
  | { kind: "new-link"; item: string; group: string }
  | { kind: "new-promo"; item: string }
  | { kind: "new-accessory" }
  | { kind: "new-type"; accessory: string }
  | { kind: "new-series" };

/** A stable string for a selection (React keys, tree highlighting). */
export function selectionId(selection: Selection): string {
  return JSON.stringify(Object.values(selection));
}

export const tabOf = (selection: Selection): Tab =>
  selection.kind === "accessory" || selection.kind === "type" || selection.kind === "new-accessory" || selection.kind === "new-type" ? "accessories"
    : selection.kind === "series" || selection.kind === "new-series" ? "series" : "menu";

/** Groups in the order the tree and the storefront columns show them (by column, stable). */
export const sortedGroups = (item: AdminMenuItem) => [...item.groups].sort((a, b) => a.column - b.column);

export type Resolved =
  | { kind: "item"; item: AdminMenuItem; index: number }
  | { kind: "group"; item: AdminMenuItem; group: AdminMenuGroup; layout: LayoutGroup; place: number; columnSize: number }
  | { kind: "placement"; item: AdminMenuItem; placement: AdminPlacement; index: number; ownPage: boolean }
  | { kind: "link"; item: AdminMenuItem; group: AdminMenuGroup; link: AdminMenuLink; layout: LayoutLink; index: number }
  | { kind: "promos"; item: AdminMenuItem }
  | { kind: "promo"; item: AdminMenuItem; promo: LayoutPromo; index: number; count: number }
  | { kind: "others"; item: AdminMenuItem }
  | { kind: "other"; item: AdminMenuItem; node: AdminNode; linked: boolean }
  | { kind: "accessory"; accessory: AdminAccessory; index: number }
  | { kind: "type"; accessory: AdminAccessory; node: AdminNode; typeKeys: string[]; typeIndex: number }
  | { kind: "series"; node: AdminNode; index: number }
  | { kind: "new-item" }
  | { kind: "new-group"; item: AdminMenuItem }
  | { kind: "new-placement"; item: AdminMenuItem }
  | { kind: "new-link"; item: AdminMenuItem; group: AdminMenuGroup }
  | { kind: "new-promo"; item: AdminMenuItem }
  | { kind: "new-accessory" }
  | { kind: "new-type"; accessory: AdminAccessory }
  | { kind: "new-series" };

/** Finds what a selection points at in the current tree; null when it no longer exists (deleted, restored, reloaded). */
export function resolve(tree: CategoryTree, selection: Selection): Resolved | null {
  if (selection.kind === "new-item" || selection.kind === "new-accessory" || selection.kind === "new-series") return { kind: selection.kind };
  if (selection.kind === "accessory" || selection.kind === "new-type") {
    const key = selection.kind === "accessory" ? selection.key : selection.accessory;
    const index = tree.accessories.findIndex(entry => entry.key === key);
    if (index < 0) return null;
    return selection.kind === "accessory" ? { kind: "accessory", accessory: tree.accessories[index], index } : { kind: "new-type", accessory: tree.accessories[index] };
  }
  if (selection.kind === "type") {
    const accessory = tree.accessories.find(entry => entry.key === selection.accessory);
    const node = accessory?.children.find(entry => entry.key === selection.key);
    if (!accessory || !node) return null;
    const typeKeys = accessory.children.filter(entry => entry.parentKey === accessory.key).map(entry => entry.key);
    return { kind: "type", accessory, node, typeKeys, typeIndex: typeKeys.indexOf(node.key) };
  }
  if (selection.kind === "series") {
    const index = tree.series.findIndex(entry => entry.key === selection.key);
    return index < 0 ? null : { kind: "series", node: tree.series[index], index };
  }
  const index = tree.menu.findIndex(entry => entry.key === selection.item);
  if (index < 0) return null;
  const item = tree.menu[index];
  switch (selection.kind) {
    case "item": return { kind: "item", item, index };
    case "promos": case "others": case "new-group": case "new-placement": case "new-promo":
      return { kind: selection.kind, item };
    case "group": case "new-link": {
      const groups = sortedGroups(item);
      const group = groups.find(entry => entry.id === selection.group);
      const layout = item.layout.groups.find(entry => entry.id === selection.group);
      if (!group || !layout) return null;
      if (selection.kind === "new-link") return group.products ? null : { kind: "new-link", item, group };
      const column = groups.filter(entry => entry.column === group.column);
      return { kind: "group", item, group, layout, place: column.indexOf(group), columnSize: column.length };
    }
    case "placement": {
      const at = item.placements.findIndex(entry => entry.key === selection.key);
      return at < 0 ? null : { kind: "placement", item, placement: item.placements[at], index: at, ownPage: item.placements[at].key === item.key };
    }
    case "link": {
      const group = item.groups.find(entry => entry.id === selection.group);
      const at = group ? group.links.findIndex(entry => entry.id === selection.link) : -1;
      const layout = item.layout.groups.find(entry => entry.id === selection.group)?.links.find(entry => entry.id === selection.link);
      return !group || at < 0 || !layout ? null : { kind: "link", item, group, link: group.links[at], layout, index: at };
    }
    case "promo": {
      const promos = item.layout.promos ?? [];
      const at = promos.findIndex(entry => entry.id === selection.promo);
      return at < 0 ? null : { kind: "promo", item, promo: promos[at], index: at, count: promos.length };
    }
    case "other": {
      const node = item.others.find(entry => entry.key === selection.key);
      return node ? { kind: "other", item, node, linked: item.groups.some(group => group.links.some(link => link.category?.key === node.key)) } : null;
    }
  }
}

/** Where to go when a selection disappears: the nearest parent that still exists. */
export function parentOf(selection: Selection): Selection | null {
  switch (selection.kind) {
    case "group": case "placement": case "promos": case "others": case "new-group": case "new-placement": return { kind: "item", item: selection.item };
    case "link": case "new-link": return { kind: "group", item: selection.item, group: selection.group };
    case "promo": case "new-promo": return { kind: "promos", item: selection.item };
    case "other": return { kind: "others", item: selection.item };
    case "type": return { kind: "accessory", key: selection.accessory };
    case "new-type": return { kind: "accessory", key: selection.accessory };
    default: return null;
  }
}

/** The selection resolved against the tree, falling back to parents; null when nothing is left. */
export function resolveOrParent(tree: CategoryTree, selection: Selection | null): { selection: Selection; resolved: Resolved } | null {
  let current = selection;
  while (current) {
    const resolved = resolve(tree, current);
    if (resolved) return { selection: current, resolved };
    current = parentOf(current);
  }
  return null;
}

/** Tree ids of every row above a selection, so selecting something unfolds its parents. */
export function ancestorIds(selection: Selection): string[] {
  const ids: string[] = [];
  let current = parentOf(selection);
  while (current) { ids.push(selectionId(current)); current = parentOf(current); }
  return ids;
}

/** Fallback names of a heading without English text, in the admin language (categories.headingName.*). */
export interface HeadingNames { products: string; none: string }
export const headingName = (heading: { en?: string } | null | undefined, products: boolean | undefined, names: HeadingNames) => heading?.en || (products ? names.products : names.none);
export const placementLabel = (placement: AdminPlacement, name = placement.name.en) =>
  placement.label?.en && placement.label.en !== placement.name.en ? placement.label.en : name;

/** Every category node by key (top items, placements, more categories, accessories, types, series) for counts. */
export function nodesByKey(tree: CategoryTree): Map<string, AdminNode> {
  const map = new Map<string, AdminNode>();
  for (const item of tree.menu) { map.set(item.key, item); for (const node of [...item.placements, ...item.others]) if (!map.has(node.key)) map.set(node.key, node); }
  for (const accessory of tree.accessories) { map.set(accessory.key, accessory); for (const node of accessory.children) map.set(node.key, node); }
  for (const node of tree.series) map.set(node.key, node);
  return map;
}

/** Where a category key sits after a create, so the new row is selected (Products column first, then More categories). */
export function locateCreated(before: CategoryTree, after: CategoryTree, created: Selection): Selection | null {
  const known = nodesByKey(before);
  const fresh = (keys: string[]) => keys.find(key => !known.has(key));
  switch (created.kind) {
    case "new-item": { const key = fresh(after.menu.map(item => item.key)); return key ? { kind: "item", item: key } : null; }
    case "new-placement": {
      const item = after.menu.find(entry => entry.key === created.item);
      if (!item) return null;
      const placed = fresh(item.placements.map(entry => entry.key));
      if (placed) return { kind: "placement", item: item.key, key: placed };
      const other = fresh(item.others.map(entry => entry.key));
      return other ? { kind: "other", item: item.key, key: other } : null;
    }
    case "new-accessory": { const key = fresh(after.accessories.map(entry => entry.key)); return key ? { kind: "accessory", key } : null; }
    case "new-type": {
      const accessory = after.accessories.find(entry => entry.key === created.accessory);
      const key = accessory && fresh(accessory.children.map(entry => entry.key));
      return key ? { kind: "type", accessory: created.accessory, key } : null;
    }
    case "new-series": { const key = fresh(after.series.map(entry => entry.key)); return key ? { kind: "series", key } : null; }
    default: return null;
  }
}
