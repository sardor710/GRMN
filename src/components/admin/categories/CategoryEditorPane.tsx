"use client";

import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2, Waypoints } from "lucide-react";
import { Button, StatusBadge } from "@/components/admin/ui";
import type { AdminNode, CategoryTree } from "./category-api";
import { Breadcrumb, type Crumb } from "./Breadcrumb";
import { TypeChip, type Chip } from "./CategoryTree";
import { MAX_PROMOS, type Draft, type HeadingDraft, type LinkDraft, type NodeDraft, type PromoDraft } from "./drafts";
import { HeadingFields, LinkFields, NodeFields, PromoFields, type Update } from "./EditorFields";
import { buildPreview } from "./menu-preview";
import { ListPreview, MenuPreview } from "./MenuPreview";
import { headingName, nodesByKey, placementLabel, type Resolved, type Selection } from "./selection";
import { deleteGroup, deleteLink, deletePromo, moveGroup, moveLink, movePlacement, movePromo, removeNode, reorder, restoreMenu, saveLayout, type Write } from "./writes";

// Owner 2026-12-06 (M6): the right pane of Admin ▸ Categories. Always says where you are (breadcrumb) and what the
// row is ("Link in menu column 1 · 14 products"); plain fields with one line of help; Save / Cancel; the live
// preview below shows unsaved values at once. Moving and deleting act immediately, as before, and wait while
// there are unsaved changes.

export interface RunOptions { name?: string; confirm?: string }

interface Described { crumbs: Crumb[]; chip: Chip; title: string; typeLine: string; hidden: boolean }

const products = (count: number) => `${count} ${count === 1 ? "product" : "products"}`;
const draftName = (draft: Draft | null, fallback: string) => (draft?.type === "node" && draft.en.trim() ? draft.en.trim() : fallback);
const draftText = (value: string | undefined, fallback: string) => (value?.trim() ? value.trim() : fallback);

function describe(tree: CategoryTree, resolved: Resolved, draft: Draft | null): Described {
  const nodes = nodesByKey(tree);
  const itemCrumb = (item: { key: string; name: { en: string } }): Crumb => ({ label: item.name.en, selection: { kind: "item", item: item.key } });
  const productsCrumb = (item: CategoryTree["menu"][number]): Crumb => {
    const group = item.groups.find(entry => entry.products);
    return { label: headingName(group?.heading, true), selection: group ? { kind: "group", item: item.key, group: group.id } : undefined };
  };
  switch (resolved.kind) {
    case "item": {
      const { item } = resolved, title = draftName(draft, item.name.en);
      return { crumbs: [{ label: title }], chip: "Top item", title, hidden: draft?.type === "node" ? !draft.navVisible : !item.navVisible,
        typeLine: [`Top item in the menu bar`, `${item.groups.length} headings`, products(item.productCount), item.menuHref ? `opens ${item.menuHref}` : ""].filter(Boolean).join(" · ") };
    }
    case "new-item": {
      const title = draftName(draft, "New top item");
      return { crumbs: [{ label: title }], chip: "Top item", title, hidden: false, typeLine: "New top item — added at the end of the menu bar" };
    }
    case "group": case "new-group": {
      const { item } = resolved;
      const column = draft?.type === "heading" ? draft.column : resolved.kind === "group" ? resolved.group.column : 0;
      const productsGroup = resolved.kind === "group" && resolved.group.products;
      const title = draft?.type === "heading" ? draftText(draft.texts.en, resolved.kind === "group" ? headingName(null, productsGroup) : "New heading") : "New heading";
      const typeLine = resolved.kind === "new-group" ? `New heading in menu column ${column + 1} of ${item.name.en}`
        : productsGroup ? `Products heading in menu column ${column + 1} · lists ${item.placements.length} subcategories`
          : `Heading in menu column ${column + 1} · ${resolved.group.links.length} ${resolved.group.links.length === 1 ? "link" : "links"}`;
      return { crumbs: [itemCrumb(item), { label: title }], chip: "Heading", title, hidden: draft?.type === "heading" && draft.hidden, typeLine };
    }
    case "placement": case "new-placement": {
      const { item } = resolved;
      if (resolved.kind === "new-placement") {
        const title = draftName(draft, "New subcategory");
        return { crumbs: [itemCrumb(item), productsCrumb(item), { label: title }], chip: "Category", title, hidden: draft?.type === "node" && !draft.navVisible, typeLine: `New subcategory — listed at the end of the Products column of ${item.name.en}` };
      }
      const { placement, ownPage } = resolved;
      const title = draftName(draft, placement.name.en), shownAs = placementLabel(placement);
      const typeLine = [ownPage ? `This top item’s own page, listed in its Products column` : `Category in the Products column of ${item.name.en}`, products(placement.productCount),
        shownAs !== placement.name.en ? `shown as “${shownAs}”` : "", placement.href ? `opens ${placement.href}` : ""].filter(Boolean).join(" · ");
      return { crumbs: [itemCrumb(item), productsCrumb(item), { label: title }], chip: "Category", title, hidden: draft?.type === "node" ? !draft.navVisible : !placement.navVisible, typeLine };
    }
    case "link": case "new-link": {
      const { item } = resolved;
      const groupId = draft?.type === "link" ? draft.groupId : resolved.group.id;
      const group = item.groups.find(entry => entry.id === groupId) ?? resolved.group;
      const category = draft?.type === "link" && draft.mode === "category" ? tree.targets.find(target => target.key === draft.category) : undefined;
      const fallback = resolved.kind === "link" ? resolved.link.label.en : category?.name ?? "New link";
      const title = draft?.type === "link" ? draftText(draft.texts.en, draft.mode === "category" ? category?.name ?? fallback : fallback) : fallback;
      const count = category ? nodes.get(category.key)?.productCount : undefined;
      const opens = draft?.type === "link" ? (draft.mode === "category" ? (category ? `opens category ${category.name}` : "choose what it opens") : draft.href.trim() ? `opens ${draft.href.trim()}` : "") : "";
      const typeLine = [`${resolved.kind === "new-link" ? "New link" : "Link"} in menu column ${group.column + 1}, under “${headingName(group.heading, group.products)}”`, opens,
        count !== undefined ? products(count) : "", resolved.kind === "link" && resolved.link.category && resolved.link.customLabel ? "own text" : ""].filter(Boolean).join(" · ");
      return { crumbs: [itemCrumb(item), { label: headingName(group.heading, group.products), selection: { kind: "group", item: item.key, group: group.id } }, { label: title }], chip: "Link", title, hidden: draft?.type === "link" && draft.hidden, typeLine };
    }
    case "promos": case "promo": case "new-promo": {
      const { item } = resolved;
      const folder: Crumb = { label: "Promo pictures", selection: { kind: "promos", item: item.key } };
      if (resolved.kind === "promos") return { crumbs: [itemCrumb(item), { label: "Promo pictures" }], chip: "Group", title: "Promo pictures", hidden: false, typeLine: `Right of the open menu · 600 × 525 px · ${(item.layout.promos ?? []).length} of up to ${MAX_PROMOS}` };
      const title = draft?.type === "promo" ? draftText(draft.title.en, resolved.kind === "promo" ? resolved.promo.title.en ?? "Promo picture" : "New promo picture") : "Promo picture";
      return { crumbs: [itemCrumb(item), folder, { label: title }], chip: "Promo", title, hidden: draft?.type === "promo" && draft.hidden, typeLine: `${resolved.kind === "new-promo" ? "New promo picture" : "Promo picture"} right of the open ${item.name.en} menu · 600 × 525 px` };
    }
    case "others": case "other": {
      const { item } = resolved;
      if (resolved.kind === "others") return { crumbs: [itemCrumb(item), { label: "More categories" }], chip: "Group", title: `More categories under ${item.name.en}`, hidden: false, typeLine: `${item.others.length} categories not in its Products list` };
      const title = draftName(draft, resolved.node.name.en);
      return { crumbs: [itemCrumb(item), { label: "More categories", selection: { kind: "others", item: item.key } }, { label: title }], chip: "Category", title, hidden: draft?.type === "node" ? !draft.navVisible : !resolved.node.navVisible,
        typeLine: [`Category under ${item.name.en}, not in its Products list`, resolved.linked ? "linked from a heading" : "", products(resolved.node.productCount)].filter(Boolean).join(" · ") };
    }
    case "accessory": case "new-accessory": {
      const title = draftName(draft, resolved.kind === "accessory" ? resolved.accessory.name.en : "New accessory category");
      const typeLine = resolved.kind === "accessory" ? `Accessory category · ${resolved.accessory.children.length} types · ${products(resolved.accessory.productCount)}` : "New accessory category — added at the end";
      return { crumbs: [{ label: title }], chip: "Category", title, hidden: false, typeLine };
    }
    case "type": case "new-type": {
      const { accessory } = resolved;
      const title = draftName(draft, resolved.kind === "type" ? resolved.node.name.en : "New type");
      const typeLine = resolved.kind === "type" ? [`Accessory type in ${accessory.name.en}`, resolved.typeIndex < 0 ? "nested type" : "", products(resolved.node.productCount)].filter(Boolean).join(" · ") : `New type in ${accessory.name.en} — added at the end`;
      return { crumbs: [{ label: accessory.name.en, selection: { kind: "accessory", key: accessory.key } }, { label: title }], chip: "Type", title, hidden: false, typeLine };
    }
    case "series": case "new-series": {
      const title = draftName(draft, resolved.kind === "series" ? resolved.node.name.en : "New series");
      return { crumbs: [{ label: "Series filter" }, { label: title }], chip: "Series", title, hidden: false, typeLine: resolved.kind === "series" ? `Option of the Series filter on category pages · ${products(resolved.node.productCount)}` : "New series — added at the end of the filter" };
    }
  }
}

function ActionButton({ label, title, onClick, disabled, icon, tone }: { label: string; title?: string; onClick: () => void; disabled: boolean; icon: ReactNode; tone?: "danger" }) {
  return <Button variant="outline" size="sm" title={title} onClick={onClick} disabled={disabled} className={tone === "danger" ? "text-[#c20f2f] hover:border-[#c20f2f]" : undefined}>{icon}{label}</Button>;
}

export function CategoryEditorPane({ tree, selection, resolved, draft, dirty, busy, error, onDraft, onSave, onCancel, onSelect, onRun, onShowUnder }: {
  tree: CategoryTree; selection: Selection; resolved: Resolved; draft: Draft | null; dirty: boolean; busy: boolean; error: string;
  onDraft: Update<Draft>; onSave: () => void; onCancel: () => void; onSelect: (selection: Selection) => void;
  onRun: (write: Write, options?: RunOptions) => void; onShowUnder: (node: AdminNode) => void;
}) {
  const info = describe(tree, resolved, draft);
  const isNew = selection.kind.startsWith("new-");
  const locked = busy || dirty;

  // ── Immediate actions: position, "Show under…", restore, delete (same calls and confirmations as before). ──
  let move: { up?: Write; down?: Write } = {};
  let remove: { write: Write; label: string; options: RunOptions } | null = null;
  let showUnder: AdminNode | null = null;
  let restore: Write | null = null;
  const nodeDelete = (node: AdminNode, label: string) => ({ write: removeNode(node.key), label, options: { name: node.name.en, confirm: `Delete “${node.name.en}”? This cannot be undone.` } });
  switch (resolved.kind) {
    case "item": {
      const keys = tree.menu.map(entry => entry.key), { index, item } = resolved;
      move = { up: index > 0 ? reorder(null, keys, index, -1) : undefined, down: index < keys.length - 1 ? reorder(null, keys, index, 1) : undefined };
      remove = nodeDelete(item, "Delete top item");
      if (item.customized) restore = restoreMenu(item);
      break;
    }
    case "placement": {
      const { item, index, placement, ownPage } = resolved;
      move = { up: index > 0 ? movePlacement(item, index, -1) : undefined, down: index < item.placements.length - 1 ? movePlacement(item, index, 1) : undefined };
      if (!ownPage) { remove = nodeDelete(placement, "Delete category"); showUnder = placement; }
      break;
    }
    case "group": {
      const { item, group, place, columnSize } = resolved;
      move = { up: place > 0 ? saveLayout(item, moveGroup(group.id, -1)) : undefined, down: place < columnSize - 1 ? saveLayout(item, moveGroup(group.id, 1)) : undefined };
      if (!group.products) remove = { write: saveLayout(item, deleteGroup(group.id)), label: "Delete heading", options: { confirm: `Delete the heading “${group.heading?.en ?? ""}” and its ${group.links.length} links from the ${item.name.en} menu? Categories are not deleted.` } };
      break;
    }
    case "link": {
      const { item, group, link, index } = resolved;
      move = { up: index > 0 ? saveLayout(item, moveLink(group.id, link.id, -1)) : undefined, down: index < group.links.length - 1 ? saveLayout(item, moveLink(group.id, link.id, 1)) : undefined };
      remove = { write: saveLayout(item, deleteLink(group.id, link.id)), label: "Delete link", options: { confirm: `Delete the link “${link.label.en}” from the ${item.name.en} menu? The page or category itself is not deleted.` } };
      break;
    }
    case "promo": {
      const { item, promo, index, count } = resolved;
      move = { up: index > 0 ? saveLayout(item, movePromo(index, -1)) : undefined, down: index < count - 1 ? saveLayout(item, movePromo(index, 1)) : undefined };
      remove = { write: saveLayout(item, deletePromo(index)), label: "Delete promo picture", options: { confirm: `Delete the promo picture “${promo.title.en ?? ""}” from the ${item.name.en} menu?` } };
      break;
    }
    case "other": remove = nodeDelete(resolved.node, "Delete category"); showUnder = resolved.node; break;
    case "accessory": {
      const keys = tree.accessories.map(entry => entry.key), { index } = resolved;
      move = { up: index > 0 ? reorder(null, keys, index, -1) : undefined, down: index < keys.length - 1 ? reorder(null, keys, index, 1) : undefined };
      remove = nodeDelete(resolved.accessory, "Delete accessory category");
      break;
    }
    case "type": {
      const { accessory, typeKeys, typeIndex } = resolved;
      move = { up: typeIndex > 0 ? reorder(accessory.key, typeKeys, typeIndex, -1) : undefined, down: typeIndex >= 0 && typeIndex < typeKeys.length - 1 ? reorder(accessory.key, typeKeys, typeIndex, 1) : undefined };
      remove = nodeDelete(resolved.node, "Delete type");
      break;
    }
    case "series": {
      const keys = tree.series.map(entry => entry.key), { index } = resolved;
      move = { up: index > 0 ? reorder("watch-series", keys, index, -1) : undefined, down: index < keys.length - 1 ? reorder("watch-series", keys, index, 1) : undefined };
      remove = nodeDelete(resolved.node, "Delete series");
      break;
    }
    default: break;
  }
  const hasPosition = !!(move.up || move.down) || ["item", "placement", "group", "link", "promo", "accessory", "series"].includes(resolved.kind) || (resolved.kind === "type" && resolved.typeIndex >= 0);
  const hasActions = !isNew && (hasPosition || remove || showUnder || restore);

  // ── Fields ── (each form changes only its own kind of draft)
  const onNode: Update<NodeDraft> = (update) => onDraft(current => (current.type === "node" ? update(current) : current));
  const onHeading: Update<HeadingDraft> = (update) => onDraft(current => (current.type === "heading" ? update(current) : current));
  const onLink: Update<LinkDraft> = (update) => onDraft(current => (current.type === "link" ? update(current) : current));
  const onPromo: Update<PromoDraft> = (update) => onDraft(current => (current.type === "promo" ? update(current) : current));
  let fields: ReactNode = null;
  if (draft?.type === "node") {
    const showVisibility = resolved.kind === "item" || resolved.kind === "other" || resolved.kind === "new-item" || resolved.kind === "new-placement" || (resolved.kind === "placement" && !resolved.ownPage);
    const nameHelp = resolved.kind === "item" || resolved.kind === "new-item" ? "The word in the black menu bar and the title of its page."
      : resolved.kind === "series" || resolved.kind === "new-series" ? "The option in the Series filter."
        : resolved.kind === "type" || resolved.kind === "new-type" ? "The type name staff pick in the product editor (e.g. QuickFit 22 mm)."
          : "The category’s name in the menu and on its page.";
    fields = <NodeFields draft={draft} onChange={onNode} showVisibility={showVisibility} showPolicies={!isNew} nameHelp={nameHelp}
      fixedLink={resolved.kind === "item" ? resolved.item.menuHref : resolved.kind === "placement" ? resolved.placement.href : null} />;
  } else if (draft?.type === "heading" && (resolved.kind === "group" || resolved.kind === "new-group")) {
    fields = <HeadingFields draft={draft} onChange={onHeading} products={resolved.kind === "group" && resolved.group.products} />;
  } else if (draft?.type === "link" && (resolved.kind === "link" || resolved.kind === "new-link")) {
    const item = resolved.item;
    const headings = item.layout.groups.filter(entry => !entry.products).map(entry => ({ id: entry.id, name: `${headingName(entry.heading)} (column ${entry.column + 1})` }));
    const stored = resolved.kind === "link" ? resolved.layout.category : undefined;
    fields = <LinkFields draft={draft} onChange={onLink} targets={tree.targets} headings={headings} missingCategory={stored !== undefined && !tree.targets.some(target => target.key === stored) ? stored : undefined} />;
  } else if (draft?.type === "promo") {
    fields = <PromoFields draft={draft} onChange={onPromo} />;
  }

  // ── Preview ──
  const menuItem = "item" in resolved ? resolved.item : null;
  let preview: ReactNode = null;
  if (menuItem) {
    preview = <MenuPreview items={tree.menu.map(entry => ({ key: entry.key, name: entry.name.en, hidden: !entry.navVisible }))} activeKey={menuItem.key} model={buildPreview(menuItem, tree.targets, selection, draft)} />;
  } else if (resolved.kind === "series" || resolved.kind === "new-series") {
    const editing = resolved.kind === "series" ? resolved.node.key : null;
    preview = <ListPreview caption="Series filter on category pages" entries={[
      ...tree.series.map(node => ({ id: node.key, label: node.key === editing ? info.title : node.name.en, selected: node.key === editing })),
      ...(editing ? [] : [{ id: "__new", label: info.title, selected: true }]),
    ]} />;
  } else if (resolved.kind === "accessory" || resolved.kind === "new-accessory") {
    const editing = resolved.kind === "accessory" ? resolved.accessory.key : null;
    preview = <ListPreview caption="Accessory categories" entries={[
      ...tree.accessories.map(node => ({ id: node.key, label: node.key === editing ? info.title : node.name.en, selected: node.key === editing })),
      ...(editing ? [] : [{ id: "__new", label: info.title, selected: true }]),
    ]} />;
  } else if (resolved.kind === "type" || resolved.kind === "new-type") {
    const editing = resolved.kind === "type" ? resolved.node.key : null;
    preview = <ListPreview caption={`Types in ${resolved.accessory.name.en} (product editor)`} entries={[
      ...resolved.accessory.children.map(node => ({ id: node.key, label: node.key === editing ? info.title : node.name.en, selected: node.key === editing })),
      ...(editing ? [] : [{ id: "__new", label: info.title, selected: true }]),
    ]} />;
  }

  const hasForm = draft !== null;
  const saveButtons = (
    <>
      <Button variant="secondary" onClick={onCancel} disabled={busy || (!dirty && !isNew)}>Cancel</Button>
      <Button type="submit" form="category-editor-form" variant="primary" loading={busy} disabled={busy || (!dirty && !isNew)}>Save</Button>
    </>
  );
  const saveStatus = error ? <p role="alert" className="text-[13px] text-[#c20f2f]">{error}</p>
    : dirty ? <p role="status" className="text-[13px] font-medium text-black">Unsaved changes — already shown in the preview. Save to apply, Cancel to undo.</p> : null;
  const lockedHint = dirty ? "Save or cancel your changes first." : busy ? "Saving…" : undefined;
  return (
    // ≥1024 px the pane has the screen's height: the editor keeps its content height (its fields scroll when long)
    // and the live preview always keeps at least a third below it, so the field you type in and the outlined preview
    // entry are visible together.
    <div className="@container flex min-w-0 flex-col gap-4 lg:h-full lg:min-h-0">
      <section aria-labelledby="category-editor-title" data-category-editor className="flex min-w-0 flex-col border border-[#d9d9d9] bg-white lg:min-h-0 lg:shrink">
        <header className="shrink-0 space-y-2 border-b border-[#d9d9d9] p-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <Breadcrumb crumbs={info.crumbs} onSelect={onSelect} />
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <TypeChip chip={info.chip} />
                <h2 id="category-editor-title" className="min-w-0 break-words text-[20px] font-medium text-black">{info.title}</h2>
                {info.hidden && <StatusBadge tone="muted">Hidden</StatusBadge>}
              </div>
            </div>
            {/* Two panes: Save / Cancel stay at the top so they never scroll away with long forms. */}
            {hasForm && <div className="hidden shrink-0 gap-2 lg:flex">{saveButtons}</div>}
          </div>
          <p data-type-line className="text-[13px] text-[#595959]">{info.typeLine}</p>
          {hasForm && <div className="hidden lg:block">{saveStatus}</div>}
          {hasActions && (
            <div className="flex flex-wrap items-center gap-2 pt-1" role="group" aria-label="Actions that apply at once">
              {hasPosition && <ActionButton label="Move up" title={lockedHint ?? (resolved.kind === "group" ? "Headings move within their column" : "Changes the order customers see")} icon={<ArrowUp className="h-4 w-4" aria-hidden />} disabled={locked || !move.up} onClick={() => move.up && onRun(move.up)} />}
              {hasPosition && <ActionButton label="Move down" title={lockedHint ?? (resolved.kind === "group" ? "Headings move within their column" : "Changes the order customers see")} icon={<ArrowDown className="h-4 w-4" aria-hidden />} disabled={locked || !move.down} onClick={() => move.down && onRun(move.down)} />}
              {showUnder && <ActionButton label="Show under other menus…" title={lockedHint} icon={<Waypoints className="h-4 w-4" aria-hidden />} disabled={locked} onClick={() => showUnder && onShowUnder(showUnder)} />}
              {restore && <ActionButton label="Restore original menu" title={lockedHint} icon={<RotateCcw className="h-4 w-4" aria-hidden />} disabled={locked} onClick={() => restore && onRun(restore, { confirm: `Restore the original columns of “${resolved.kind === "item" ? resolved.item.name.en : ""}”? Every heading and link you added, edited or deleted there goes back to how it was. Products subcategories are not affected.` })} />}
              {remove && <ActionButton tone="danger" label={remove.label} title={lockedHint} icon={<Trash2 className="h-4 w-4" aria-hidden />} disabled={locked} onClick={() => remove && onRun(remove.write, remove.options)} />}
              {dirty && <span className="text-[12px] text-[#595959]">Save or cancel your changes to move or delete.</span>}
            </div>
          )}
        </header>

        <div className="min-w-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {resolved.kind === "promos" && (
            <div className="space-y-3 p-4 text-[14px] text-black">
              <p>Pictures shown to the right of the open {resolved.item.name.en} menu, up to {MAX_PROMOS}. Pick one on the left to edit it.</p>
              {(resolved.item.layout.promos ?? []).length < MAX_PROMOS && <Button variant="secondary" size="sm" onClick={() => onSelect({ kind: "new-promo", item: resolved.item.key })}><Plus className="h-4 w-4" />Add promo picture</Button>}
            </div>
          )}
          {resolved.kind === "others" && (
            <p className="p-4 text-[14px] text-black">Categories under {resolved.item.name.en} that are not in its Products list (some are linked from a heading). Rename, hide or delete them here; “Show under other menus…” adds one to a Products list.</p>
          )}
          {hasForm && (
            <form id="category-editor-form" className="p-4" onSubmit={(event) => { event.preventDefault(); onSave(); }}>
              {fields}
            </form>
          )}
        </div>

        {hasForm && (
          // Stacked layout: Save / Cancel under the fields.
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#d9d9d9] bg-white p-3 lg:hidden">
            <div className="mr-auto">{saveStatus}</div>
            {saveButtons}
          </div>
        )}
      </section>

      {preview && (
        <section aria-labelledby="category-preview-title" data-preview-scroll className="min-w-0 lg:min-h-[34%] lg:flex-1 lg:overflow-y-auto">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id="category-preview-title" className="text-[12px] font-medium uppercase tracking-[0.06em] text-black">Live preview</h2>
            <p className="text-[12px] text-[#595959]">{menuItem ? "What customers see when this menu opens. Outlined = what you are editing; faded = not shown to customers." : "The order customers and staff see. Outlined = what you are editing."}</p>
          </div>
          {preview}
        </section>
      )}
    </div>
  );
}
