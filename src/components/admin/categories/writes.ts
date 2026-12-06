import { categoryApi, moved, type AdminMenuItem, type AdminNode, type CategoryTree, type ItemLayout, type LayoutGroup, type LayoutLink, type LayoutPromo } from "./category-api";
import { clean, type HeadingDraft, type LinkDraft, type NodeDraft, type PromoDraft } from "./drafts";

// Every write of Admin ▸ Categories, taken unchanged from the pre-M6 screen (CategoriesScreen.tsx before
// 2026-12-06): same API calls, same payloads. A write gets the epoch the tree was read with.
export type Write = (epoch: string) => Promise<CategoryTree>;
export type CreateSection = "menu" | "menu-child" | "accessory" | "accessory-type" | "series";

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const hiddenFlag = (hidden: boolean) => (hidden ? true : undefined);

/** Name, visibility (only where it can be changed), serial policy and warranty (only when changed). */
export function updateNode(node: AdminNode, draft: NodeDraft, showVisibility: boolean): Write {
  const values = { ...draft, en: draft.en.trim(), ru: draft.ru.trim(), kk: draft.kk.trim() };
  return epoch => categoryApi.update(epoch, node.key, {
    name: { en: values.en, ru: values.ru, kk: values.kk }, ...(showVisibility ? { navVisible: values.navVisible } : {}),
    ...(values.serialPolicy !== node.serialPolicy ? { serialPolicy: values.serialPolicy } : {}),
    ...((values.warrantyMonths ? Number(values.warrantyMonths) : null) !== (node.warrantyMonths ?? null) ? { warrantyMonths: values.warrantyMonths ? Math.min(120, Math.max(1, Number(values.warrantyMonths))) : null } : {}),
  });
}

export function createNode(section: CreateSection, parentKey: string | undefined, draft: NodeDraft, showVisibility: boolean): Write {
  const values = { en: draft.en.trim(), ru: draft.ru.trim(), kk: draft.kk.trim() };
  return epoch => categoryApi.create(epoch, { section, ...(parentKey ? { parentKey } : {}), name: { en: values.en, ...(values.ru ? { ru: values.ru } : {}), ...(values.kk ? { kk: values.kk } : {}) }, ...(showVisibility ? { navVisible: draft.navVisible } : {}) });
}

export const removeNode = (key: string): Write => epoch => categoryApi.remove(epoch, key);
export const reorder = (parentKey: string | null, keys: string[], index: number, delta: -1 | 1): Write => epoch => categoryApi.order(epoch, parentKey, moved(keys, index, delta));
export const movePlacement = (item: AdminMenuItem, index: number, delta: -1 | 1): Write => epoch => categoryApi.placements(epoch, item.key, moved(item.placements.map(p => p.key), index, delta));
export const restoreMenu = (item: AdminMenuItem): Write => epoch => categoryApi.menu(epoch, item.key, null);

/** Menu columns: every change sends the item's whole layout. A change returns the parts it edits (groups or promos); the rest is kept. */
export const saveLayout = (item: AdminMenuItem, change: (layout: ItemLayout) => Partial<ItemLayout>): Write =>
  epoch => { const base = structuredClone(item.layout); return categoryApi.menu(epoch, item.key, { ...base, ...change(base) }); };

export const headingChange = (groupId: string | null, newGroupId: string, draft: HeadingDraft) => (layout: ItemLayout): Partial<ItemLayout> => {
  const heading = clean(draft.texts);
  return {
    groups: groupId
      ? layout.groups.map(entry => entry.id === groupId ? { ...entry, heading: Object.keys(heading).length ? heading : undefined, column: draft.column, hidden: hiddenFlag(draft.hidden) } : entry)
      : [...layout.groups, { id: newGroupId, column: draft.column, heading, links: [], ...(draft.hidden ? { hidden: true } : {}) }],
  };
};

/** The stored link a draft describes. */
export const draftLink = (id: string, draft: LinkDraft): LayoutLink => {
  const label = clean(draft.texts);
  return { id, ...(draft.mode === "category" ? { category: draft.category } : { href: draft.href.trim() }), ...(Object.keys(label).length ? { label } : {}), ...(draft.hidden ? { hidden: true } : {}) };
};

/** Saves a link; a changed heading moves it to the end of the new heading, otherwise it keeps its place. */
export const linkChange = (existing: boolean, next: LayoutLink, groupId: string) => (layout: ItemLayout): Partial<ItemLayout> => {
  const groups = layout.groups.map(entry => ({ ...entry, links: entry.links.filter(link => link.id !== next.id || (entry.id === groupId && existing)) }));
  return {
    groups: groups.map(entry => {
      if (entry.id !== groupId) return entry;
      const at = entry.links.findIndex(link => link.id === next.id);
      return { ...entry, links: at >= 0 ? entry.links.map(link => link.id === next.id ? next : link) : [...entry.links, next] };
    }),
  };
};

export const promoChange = (promoId: string | null, newPromoId: string, draft: PromoDraft) => (layout: ItemLayout): Partial<ItemLayout> => {
  const promos = layout.promos ?? [];
  const copy = clean(draft.copy);
  const values = { image: draft.image.trim(), title: clean(draft.title), ...(Object.keys(copy).length ? { copy } : {}), href: draft.href.trim() };
  return { ...layout, promos: promoId ? promos.map(entry => entry.id === promoId ? { ...values, id: promoId, ...(draft.hidden ? { hidden: true } : {}) } : entry) : [...promos, { ...values, id: newPromoId, ...(draft.hidden ? { hidden: true } : {}) }] };
};

export const deleteGroup = (groupId: string) => (layout: ItemLayout): Partial<ItemLayout> => ({ groups: layout.groups.filter(entry => entry.id !== groupId) });

/** Moves a heading up or down among the headings of its own column. */
export const moveGroup = (groupId: string, delta: -1 | 1) => (layout: ItemLayout): Partial<ItemLayout> => {
  const groups: LayoutGroup[] = [...layout.groups];
  const index = groups.findIndex(entry => entry.id === groupId);
  const siblings = groups.map((entry, at) => ({ entry, at })).filter(({ entry }) => entry.column === groups[index].column);
  const mine = siblings.findIndex(({ at }) => at === index), other = siblings[mine + delta];
  if (other) [groups[index], groups[other.at]] = [groups[other.at], groups[index]];
  return { groups };
};

const changeLinks = (groupId: string, linkId: string, change: (links: LayoutLink[], index: number) => LayoutLink[]) => (layout: ItemLayout): Partial<ItemLayout> =>
  ({ groups: layout.groups.map(entry => entry.id === groupId ? { ...entry, links: change(entry.links, entry.links.findIndex(link => link.id === linkId)) } : entry) });
export const moveLink = (groupId: string, linkId: string, delta: -1 | 1) => changeLinks(groupId, linkId, (links, at) => moved(links, at, delta));
export const deleteLink = (groupId: string, linkId: string) => changeLinks(groupId, linkId, (links, at) => links.filter((_, i) => i !== at));

const changePromos = (change: (promos: LayoutPromo[]) => LayoutPromo[]) => (layout: ItemLayout): Partial<ItemLayout> => ({ ...layout, promos: change(layout.promos ?? []) });
export const movePromo = (index: number, delta: -1 | 1) => changePromos(list => moved(list, index, delta));
export const deletePromo = (index: number) => changePromos(list => list.filter((_, i) => i !== index));

/** "Show under…": adds or removes the category in each top item's Products list, one call per changed item. */
export function savePlacements(tree: CategoryTree, node: AdminNode, menuKeys: string[]): Write {
  return async (epoch) => {
    let current = epoch, latest: CategoryTree = tree;
    for (const item of tree.menu) {
      const has = item.placements.some(p => p.key === node.key), wants = menuKeys.includes(item.key);
      if (has === wants) continue;
      const keys = wants ? [...item.placements.map(p => p.key), node.key] : item.placements.map(p => p.key).filter(key => key !== node.key);
      latest = await categoryApi.placements(current, item.key, keys);
      current = latest.epoch;
    }
    return latest;
  };
}
