import type { AdminMenuItem, LayoutGroup, LayoutLink, LayoutPromo, MenuTarget } from "./category-api";
import { clean, type Draft } from "./drafts";
import { draftLink } from "./writes";
import type { Selection } from "./selection";
import { placementLabel } from "./selection";

// Owner 2026-12-06 (M6): the live preview of a top item's dropdown, built from the item's stored layout with the
// editor's unsaved values applied. Same rules as the storefront (src/server/catalog/menu-layout.ts renderLayout /
// renderPromos): headings sit in their column in layout order, the Products heading lists the item's
// subcategories, a category link uses its own text or the category's name, hidden entries and headings without
// visible links are left out. Here they are kept but marked `off` (shown faded) so the editor can point at them.

export const NEW_ID = "__new";

export interface PreviewLink { id: string; label: string; off: boolean; selected: boolean }
export interface PreviewGroup { id: string; heading: string; off: boolean; selected: boolean; links: PreviewLink[] }
export interface PreviewPromo { id: string; title: string; copy: string; image: string; off: boolean; selected: boolean }
export interface PreviewModel { columns: PreviewGroup[][]; promos: PreviewPromo[]; titleOff: boolean; titleSelected: boolean; title: string }

/** Tree ids of the preview entry a selection points at. */
function selectedId(selection: Selection): string | null {
  switch (selection.kind) {
    case "group": return `g:${selection.group}`;
    case "link": return `l:${selection.link}`;
    case "placement": return `p:${selection.key}`;
    case "promo": return `m:${selection.promo}`;
    case "new-group": return `g:${NEW_ID}`;
    case "new-link": return `l:${NEW_ID}`;
    case "new-placement": return `p:${NEW_ID}`;
    case "new-promo": return `m:${NEW_ID}`;
    default: return null;
  }
}

/** Placeholder texts of the preview, in the admin language (categories.menuPreview.*). */
export interface PreviewLabels { newSubcategory: string; chooseCategory: string }

export function buildPreview(item: AdminMenuItem, targets: MenuTarget[], selection: Selection, draft: Draft | null, labels: PreviewLabels): PreviewModel {
  const chosen = selectedId(selection);
  let groups: LayoutGroup[] = item.layout.groups.map(group => ({ ...group, links: [...group.links] }));
  let promos: LayoutPromo[] = [...(item.layout.promos ?? [])];

  if (draft?.type === "heading" && (selection.kind === "group" || selection.kind === "new-group")) {
    const heading = clean(draft.texts);
    if (selection.kind === "group") groups = groups.map(group => group.id === selection.group ? { ...group, heading, column: draft.column, hidden: draft.hidden } : group);
    else groups.push({ id: NEW_ID, column: draft.column, heading, hidden: draft.hidden, links: [] });
  }
  if (draft?.type === "link" && (selection.kind === "link" || selection.kind === "new-link")) {
    const id = selection.kind === "link" ? selection.link : NEW_ID;
    const next = draftLink(id, draft);
    const from = selection.kind === "link" ? selection.group : null;
    groups = groups.map(group => {
      if (group.id === draft.groupId && group.id === from) return { ...group, links: group.links.map(link => link.id === id ? next : link) };
      const links = group.links.filter(link => link.id !== id);
      return group.id === draft.groupId ? { ...group, links: [...links, next] } : { ...group, links };
    });
  }
  if (draft?.type === "promo" && (selection.kind === "promo" || selection.kind === "new-promo")) {
    const value: LayoutPromo = { id: selection.kind === "promo" ? selection.promo : NEW_ID, image: draft.image.trim(), title: clean(draft.title), copy: clean(draft.copy), href: draft.href, hidden: draft.hidden };
    promos = selection.kind === "promo" ? promos.map(promo => promo.id === value.id ? value : promo) : [...promos, value];
  }

  const products: PreviewLink[] = item.placements.map(placement => {
    const editing = draft?.type === "node" && selection.kind === "placement" && selection.key === placement.key;
    return { id: `p:${placement.key}`, label: placementLabel(placement, editing ? draft.en || placement.name.en : placement.name.en), off: editing ? !draft.navVisible : !placement.navVisible, selected: chosen === `p:${placement.key}` };
  });
  if (draft?.type === "node" && selection.kind === "new-placement") products.push({ id: `p:${NEW_ID}`, label: draft.en || labels.newSubcategory, off: !draft.navVisible, selected: true });

  const linkOf = (link: LayoutLink): PreviewLink => {
    const id = `l:${link.id}`, selected = chosen === id;
    if (link.category !== undefined) {
      const target = targets.find(entry => entry.key === link.category);
      return { id, label: link.label?.en ?? target?.name ?? (link.category || labels.chooseCategory), off: !!link.hidden || !target || target.hidden, selected };
    }
    return { id, label: link.label?.en ?? link.href ?? "", off: !!link.hidden, selected };
  };

  const columns: PreviewGroup[][] = [[], [], []];
  for (const group of groups) {
    const links = group.products ? products : group.links.map(linkOf);
    const id = `g:${group.id}`;
    columns[Math.min(2, Math.max(0, group.column))].push({ id, heading: group.heading?.en ?? "", off: !!group.hidden || links.every(link => link.off), selected: chosen === id, links });
  }

  const editingItem = draft?.type === "node" && selection.kind === "item";
  return {
    columns: columns.filter(column => column.length),
    promos: promos.map(promo => ({ id: `m:${promo.id}`, title: promo.title.en ?? "", copy: promo.copy?.en ?? "", image: promo.image, off: !!promo.hidden, selected: chosen === `m:${promo.id}` })),
    title: editingItem ? draft.en || item.name.en : item.name.en,
    titleOff: editingItem ? !draft.navVisible : !item.navVisible,
    titleSelected: selection.kind === "item",
  };
}
