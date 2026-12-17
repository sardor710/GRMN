// Pure builder for the product-editor category picker (plan 2026-12-17, M1). It reads the same tree as Admin ▸
// Categories (GET /api/admin/catalog/categories) plus the flat taxonomy, so both screens show one structure.
// No React, no next-intl, no src/server: it runs under `node --experimental-strip-types` in unit tests.
import type { TaxonomyNode } from "../../contracts/admin-catalog.ts";
import type { AdminMenuLink, AdminNode, CategoryTree } from "../../components/admin/categories/category-api.ts";
import { normalizeSearch } from "./taxonomy-tree.ts";

export interface PickerNode { key: string; name: string; kind: string; hidden: boolean; productCount: number }
export interface PickerHeading { id: string; title: string | null; products: boolean; hidden: boolean; nodes: PickerNode[] }
export interface PickerMenuItem { node: PickerNode; headings: PickerHeading[]; more: PickerNode[] }
export interface PickerAccessory { node: PickerNode; types: PickerNode[] }
export interface CategoryPickerTree { menu: PickerMenuItem[]; accessories: PickerAccessory[]; series: PickerNode[]; other: PickerNode[] }

// English path labels; the UI localizes its own section titles, these only label chips and paths.
const PRODUCTS = "Products";
const MORE = "More categories";
const ACCESSORIES = "Accessories";
const SERIES = "Series";
const OTHER = "Not in the menu";

const pickerNode = (node: AdminNode): PickerNode => ({ key: node.key, name: node.name.en, kind: node.kind, hidden: !node.navVisible, productCount: node.productCount });

export function buildCategoryPickerTree(tree: CategoryTree, taxonomy: readonly TaxonomyNode[]): CategoryPickerTree {
  const byKey = new Map<string, TaxonomyNode>();
  for (const node of taxonomy) byKey.set(node.key, node);

  // Product counts live only on the Categories tree; one pass indexes every node it carries.
  const counts = new Map<string, number>();
  const count = (node: AdminNode) => { if (!counts.has(node.key)) counts.set(node.key, node.productCount); };
  for (const item of tree.menu) { count(item); item.placements.forEach(count); item.others.forEach(count); }
  for (const accessory of tree.accessories) { count(accessory); accessory.children.forEach(count); }
  tree.series.forEach(count);

  const placed = new Set<string>();
  const place = (node: PickerNode) => { placed.add(node.key); return node; };

  // A menu link: nothing for a custom href or a removed category; hidden when the category is hidden from the menu.
  const linkNode = (link: AdminMenuLink): PickerNode | null => {
    const category = link.category;
    if (!category || category.state === "removed") return null;
    const known = byKey.get(category.key);
    return place({
      key: category.key, name: known?.name ?? category.name.en, kind: known?.kind ?? "catalog",
      hidden: category.state === "hidden" || link.hidden, productCount: counts.get(category.key) ?? 0,
    });
  };

  const menu = tree.menu.map((item): PickerMenuItem => ({
    node: place(pickerNode(item)),
    headings: [...item.groups].sort((a, b) => a.column - b.column).map((group): PickerHeading => ({
      id: group.id, title: group.heading?.en || null, products: group.products, hidden: group.hidden,
      nodes: group.products ? item.placements.map(entry => place(pickerNode(entry))) : group.links.map(linkNode).filter((node): node is PickerNode => node !== null),
    })),
    more: item.others.map(entry => place(pickerNode(entry))),
  }));
  const accessories = tree.accessories.map((accessory): PickerAccessory => ({
    node: place(pickerNode(accessory)),
    types: accessory.children.filter(child => child.parentKey === accessory.key).map(child => place(pickerNode(child))),
  }));
  const series = tree.series.map(entry => place(pickerNode(entry)));

  const other: PickerNode[] = [];
  for (const node of [...taxonomy].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))) {
    // The series root is only the folder of the Series section, never a category a product is filed under.
    if (placed.has(node.key) || node.key === "watch-series") continue;
    other.push({ key: node.key, name: node.name, kind: node.kind, hidden: !node.navVisible, productCount: counts.get(node.key) ?? 0 });
  }
  return { menu, accessories, series, other };
}

/** The first place a key appears, in this order: accessories (an accessory linked from a menu heading still reads as Accessories ›), menu, series, other. */
export function pickerPath(tree: CategoryPickerTree, key: string): string[] | null {
  for (const accessory of tree.accessories) {
    if (accessory.node.key === key) return [ACCESSORIES, accessory.node.name];
    const type = accessory.types.find(node => node.key === key);
    if (type) return [ACCESSORIES, accessory.node.name, type.name];
  }
  for (const item of tree.menu) {
    if (item.node.key === key) return [item.node.name];
    for (const heading of item.headings) {
      const found = heading.nodes.find(node => node.key === key);
      if (!found) continue;
      const title = heading.title ?? (heading.products ? PRODUCTS : null);
      return title ? [item.node.name, title, found.name] : [item.node.name, found.name];
    }
    const more = item.more.find(node => node.key === key);
    if (more) return [item.node.name, MORE, more.name];
  }
  const series = tree.series.find(node => node.key === key);
  if (series) return [SERIES, series.name];
  const other = tree.other.find(node => node.key === key);
  return other ? [OTHER, other.name] : null;
}

/**
 * Keeps nodes whose name matches every search word, plus the ancestors of matches. `expanded` holds the keys to
 * open: top item keys, heading ids, `<item key>:more` for More categories, accessory keys. A parent that matches
 * with no matching child keeps all its children. An empty query returns the same tree and 0 matches.
 */
export function filterPickerTree(tree: CategoryPickerTree, query: string): { tree: CategoryPickerTree; expanded: Set<string>; matches: number } {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  const expanded = new Set<string>();
  if (!words.length) return { tree, expanded, matches: 0 };
  let matches = 0;
  const hit = (node: PickerNode) => { const name = normalizeSearch(node.name); const ok = words.every(word => name.includes(word)); if (ok) matches++; return ok; };
  const keep = (nodes: PickerNode[]) => nodes.filter(hit);

  const menu: PickerMenuItem[] = [];
  for (const item of tree.menu) {
    const self = hit(item.node);
    const headings = item.headings.map(heading => ({ heading, nodes: keep(heading.nodes) }));
    const more = keep(item.more);
    const any = headings.some(entry => entry.nodes.length) || more.length > 0;
    if (!self && !any) continue;
    if (any) {
      expanded.add(item.node.key);
      for (const entry of headings) if (entry.nodes.length) expanded.add(entry.heading.id);
      if (more.length) expanded.add(`${item.node.key}:more`);
      menu.push({ node: item.node, headings: headings.filter(entry => entry.nodes.length).map(entry => ({ ...entry.heading, nodes: entry.nodes })), more });
    } else menu.push(item);
  }
  const accessories: PickerAccessory[] = [];
  for (const accessory of tree.accessories) {
    const self = hit(accessory.node);
    const types = keep(accessory.types);
    if (!self && !types.length) continue;
    if (types.length) expanded.add(accessory.node.key);
    accessories.push(types.length ? { node: accessory.node, types } : accessory);
  }
  return { tree: { menu, accessories, series: keep(tree.series), other: keep(tree.other) }, expanded, matches };
}
