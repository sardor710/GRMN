import type { CategoryTree } from "./category-api";
import type { Draft } from "./drafts";
import { locateCreated, type Resolved, type Selection } from "./selection";
import { createNode, draftLink, headingChange, linkChange, newId, promoChange, saveLayout, updateNode, type Write } from "./writes";

/** What Save sends for the selected row, and which row to select afterwards (the new one after a create). */
export interface SavePlan { write: Write; next: (after: CategoryTree) => Selection | null }

export function saveDraft(before: CategoryTree, selection: Selection, resolved: Resolved, draft: Draft): SavePlan | null {
  const same = () => selection;
  if (draft.type === "node") {
    switch (resolved.kind) {
      case "item": return { write: updateNode(resolved.item, draft, true), next: same };
      // The own-page row is the top item itself: it is hidden from the top item's row, not from here.
      case "placement": return { write: updateNode(resolved.placement, draft, !resolved.ownPage), next: same };
      case "other": return { write: updateNode(resolved.node, draft, true), next: same };
      case "accessory": return { write: updateNode(resolved.accessory, draft, false), next: same };
      case "type": case "series": return { write: updateNode(resolved.node, draft, false), next: same };
      case "new-item": return { write: createNode("menu", undefined, draft, true), next: after => locateCreated(before, after, selection) };
      case "new-placement": return { write: createNode("menu-child", resolved.item.key, draft, true), next: after => locateCreated(before, after, selection) };
      case "new-accessory": return { write: createNode("accessory", undefined, draft, false), next: after => locateCreated(before, after, selection) };
      case "new-type": return { write: createNode("accessory-type", resolved.accessory.key, draft, false), next: after => locateCreated(before, after, selection) };
      case "new-series": return { write: createNode("series", undefined, draft, false), next: after => locateCreated(before, after, selection) };
      default: return null;
    }
  }
  if (draft.type === "heading") {
    if (resolved.kind === "group") return { write: saveLayout(resolved.item, headingChange(resolved.group.id, "", draft)), next: same };
    if (resolved.kind === "new-group") {
      const id = newId("h");
      return { write: saveLayout(resolved.item, headingChange(null, id, draft)), next: () => ({ kind: "group", item: resolved.item.key, group: id }) };
    }
    return null;
  }
  if (draft.type === "link") {
    if (resolved.kind === "link") {
      return { write: saveLayout(resolved.item, linkChange(true, draftLink(resolved.link.id, draft), draft.groupId)), next: () => ({ kind: "link", item: resolved.item.key, group: draft.groupId, link: resolved.link.id }) };
    }
    if (resolved.kind === "new-link") {
      const id = newId("l");
      return { write: saveLayout(resolved.item, linkChange(false, draftLink(id, draft), draft.groupId)), next: () => ({ kind: "link", item: resolved.item.key, group: draft.groupId, link: id }) };
    }
    return null;
  }
  if (resolved.kind === "promo") return { write: saveLayout(resolved.item, promoChange(resolved.promo.id, "", draft)), next: same };
  if (resolved.kind === "new-promo") {
    const id = newId("p");
    return { write: saveLayout(resolved.item, promoChange(null, id, draft)), next: () => ({ kind: "promo", item: resolved.item.key, promo: id }) };
  }
  return null;
}
