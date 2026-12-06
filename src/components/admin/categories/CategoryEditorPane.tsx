"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2, Waypoints } from "lucide-react";
import { Button, StatusBadge } from "@/components/admin/ui";
import type { AdminNode, CategoryTree, Translate } from "./category-api";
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

const draftName = (draft: Draft | null, fallback: string) => (draft?.type === "node" && draft.en.trim() ? draft.en.trim() : fallback);
const draftText = (value: string | undefined, fallback: string) => (value?.trim() ? value.trim() : fallback);

// `t` reads the "categories" catalog. Names of categories, headings and links are data and stay as typed (EN).
function describe(tree: CategoryTree, resolved: Resolved, draft: Draft | null, t: Translate): Described {
  const nodes = nodesByKey(tree);
  const names = { products: t("headingName.products"), none: t("headingName.none") };
  const products = (count: number) => t("products", { count });
  const line = (parts: string[]) => parts.filter(Boolean).join(" · ");
  const itemCrumb = (item: { key: string; name: { en: string } }): Crumb => ({ label: item.name.en, selection: { kind: "item", item: item.key } });
  const productsCrumb = (item: CategoryTree["menu"][number]): Crumb => {
    const group = item.groups.find(entry => entry.products);
    return { label: headingName(group?.heading, true, names), selection: group ? { kind: "group", item: item.key, group: group.id } : undefined };
  };
  switch (resolved.kind) {
    case "item": {
      const { item } = resolved, title = draftName(draft, item.name.en);
      return { crumbs: [{ label: title }], chip: "item", title, hidden: draft?.type === "node" ? !draft.navVisible : !item.navVisible,
        typeLine: line([t("editor.typeLine.item"), t("editor.typeLine.headings", { count: item.groups.length }), products(item.productCount), item.menuHref ? t("editor.typeLine.opens", { href: item.menuHref }) : ""]) };
    }
    case "new-item": {
      const title = draftName(draft, t("editor.titles.newItem"));
      return { crumbs: [{ label: title }], chip: "item", title, hidden: false, typeLine: t("editor.typeLine.newItem") };
    }
    case "group": case "new-group": {
      const { item } = resolved;
      const column = draft?.type === "heading" ? draft.column : resolved.kind === "group" ? resolved.group.column : 0;
      const productsGroup = resolved.kind === "group" && resolved.group.products;
      const title = draft?.type === "heading" ? draftText(draft.texts.en, resolved.kind === "group" ? headingName(null, productsGroup, names) : t("editor.titles.newHeading")) : t("editor.titles.newHeading");
      const typeLine = resolved.kind === "new-group" ? t("editor.typeLine.newHeading", { column: column + 1, item: item.name.en })
        : productsGroup ? t("editor.typeLine.productsHeading", { column: column + 1, count: item.placements.length })
          : t("editor.typeLine.heading", { column: column + 1, count: resolved.group.links.length });
      return { crumbs: [itemCrumb(item), { label: title }], chip: "heading", title, hidden: draft?.type === "heading" && draft.hidden, typeLine };
    }
    case "placement": case "new-placement": {
      const { item } = resolved;
      if (resolved.kind === "new-placement") {
        const title = draftName(draft, t("editor.titles.newSubcategory"));
        return { crumbs: [itemCrumb(item), productsCrumb(item), { label: title }], chip: "category", title, hidden: draft?.type === "node" && !draft.navVisible, typeLine: t("editor.typeLine.newSubcategory", { item: item.name.en }) };
      }
      const { placement, ownPage } = resolved;
      const title = draftName(draft, placement.name.en), shownAs = placementLabel(placement);
      const typeLine = line([ownPage ? t("editor.typeLine.ownPage") : t("editor.typeLine.placement", { item: item.name.en }), products(placement.productCount),
        shownAs !== placement.name.en ? t("editor.typeLine.shownAs", { label: shownAs }) : "", placement.href ? t("editor.typeLine.opens", { href: placement.href }) : ""]);
      return { crumbs: [itemCrumb(item), productsCrumb(item), { label: title }], chip: "category", title, hidden: draft?.type === "node" ? !draft.navVisible : !placement.navVisible, typeLine };
    }
    case "link": case "new-link": {
      const { item } = resolved;
      const groupId = draft?.type === "link" ? draft.groupId : resolved.group.id;
      const group = item.groups.find(entry => entry.id === groupId) ?? resolved.group;
      const category = draft?.type === "link" && draft.mode === "category" ? tree.targets.find(target => target.key === draft.category) : undefined;
      const fallback = resolved.kind === "link" ? resolved.link.label.en : category?.name ?? t("editor.titles.newLink");
      const title = draft?.type === "link" ? draftText(draft.texts.en, draft.mode === "category" ? category?.name ?? fallback : fallback) : fallback;
      const count = category ? nodes.get(category.key)?.productCount : undefined;
      const opens = draft?.type === "link" ? (draft.mode === "category" ? (category ? t("editor.typeLine.opensCategory", { name: category.name }) : t("editor.typeLine.chooseTarget")) : draft.href.trim() ? t("editor.typeLine.opens", { href: draft.href.trim() }) : "") : "";
      const heading = headingName(group.heading, group.products, names);
      const typeLine = line([t(resolved.kind === "new-link" ? "editor.typeLine.newLink" : "editor.typeLine.link", { column: group.column + 1, heading }), opens,
        count !== undefined ? products(count) : "", resolved.kind === "link" && resolved.link.category && resolved.link.customLabel ? t("editor.typeLine.ownText") : ""]);
      return { crumbs: [itemCrumb(item), { label: heading, selection: { kind: "group", item: item.key, group: group.id } }, { label: title }], chip: "link", title, hidden: draft?.type === "link" && draft.hidden, typeLine };
    }
    case "promos": case "promo": case "new-promo": {
      const { item } = resolved;
      const folderLabel = t("editor.titles.promoPictures");
      const folder: Crumb = { label: folderLabel, selection: { kind: "promos", item: item.key } };
      if (resolved.kind === "promos") return { crumbs: [itemCrumb(item), { label: folderLabel }], chip: "group", title: folderLabel, hidden: false, typeLine: t("editor.typeLine.promos", { count: (item.layout.promos ?? []).length, max: MAX_PROMOS }) };
      const title = draft?.type === "promo" ? draftText(draft.title.en, resolved.kind === "promo" ? resolved.promo.title.en ?? t("editor.titles.promoPicture") : t("editor.titles.newPromo")) : t("editor.titles.promoPicture");
      return { crumbs: [itemCrumb(item), folder, { label: title }], chip: "promo", title, hidden: draft?.type === "promo" && draft.hidden, typeLine: t(resolved.kind === "new-promo" ? "editor.typeLine.newPromo" : "editor.typeLine.promo", { item: item.name.en }) };
    }
    case "others": case "other": {
      const { item } = resolved;
      const folderLabel = t("editor.titles.moreCategories");
      if (resolved.kind === "others") return { crumbs: [itemCrumb(item), { label: folderLabel }], chip: "group", title: t("editor.titles.moreCategoriesUnder", { item: item.name.en }), hidden: false, typeLine: t("editor.typeLine.others", { count: item.others.length }) };
      const title = draftName(draft, resolved.node.name.en);
      return { crumbs: [itemCrumb(item), { label: folderLabel, selection: { kind: "others", item: item.key } }, { label: title }], chip: "category", title, hidden: draft?.type === "node" ? !draft.navVisible : !resolved.node.navVisible,
        typeLine: line([t("editor.typeLine.other", { item: item.name.en }), resolved.linked ? t("tree.linkedFromHeading") : "", products(resolved.node.productCount)]) };
    }
    case "accessory": case "new-accessory": {
      const title = draftName(draft, resolved.kind === "accessory" ? resolved.accessory.name.en : t("editor.titles.newAccessory"));
      const typeLine = resolved.kind === "accessory" ? line([t("editor.typeLine.accessory"), t("editor.typeLine.types", { count: resolved.accessory.children.length }), products(resolved.accessory.productCount)]) : t("editor.typeLine.newAccessory");
      return { crumbs: [{ label: title }], chip: "category", title, hidden: false, typeLine };
    }
    case "type": case "new-type": {
      const { accessory } = resolved;
      const title = draftName(draft, resolved.kind === "type" ? resolved.node.name.en : t("editor.titles.newType"));
      const typeLine = resolved.kind === "type" ? line([t("editor.typeLine.type", { accessory: accessory.name.en }), resolved.typeIndex < 0 ? t("tree.nestedType") : "", products(resolved.node.productCount)]) : t("editor.typeLine.newType", { accessory: accessory.name.en });
      return { crumbs: [{ label: accessory.name.en, selection: { kind: "accessory", key: accessory.key } }, { label: title }], chip: "type", title, hidden: false, typeLine };
    }
    case "series": case "new-series": {
      const title = draftName(draft, resolved.kind === "series" ? resolved.node.name.en : t("editor.titles.newSeries"));
      return { crumbs: [{ label: t("editor.titles.seriesFilter") }, { label: title }], chip: "series", title, hidden: false, typeLine: resolved.kind === "series" ? line([t("editor.typeLine.series"), products(resolved.node.productCount)]) : t("editor.typeLine.newSeries") };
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
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  const names = { products: t("headingName.products"), none: t("headingName.none") };
  const info = describe(tree, resolved, draft, t);
  const isNew = selection.kind.startsWith("new-");
  const locked = busy || dirty;

  // ── Immediate actions: position, "Show under…", restore, delete (same calls and confirmations as before). ──
  let move: { up?: Write; down?: Write } = {};
  let remove: { write: Write; label: string; options: RunOptions } | null = null;
  let showUnder: AdminNode | null = null;
  let restore: Write | null = null;
  const nodeDelete = (node: AdminNode, label: string) => ({ write: removeNode(node.key), label, options: { name: node.name.en, confirm: t("editor.confirm.deleteNode", { name: node.name.en }) } });
  switch (resolved.kind) {
    case "item": {
      const keys = tree.menu.map(entry => entry.key), { index, item } = resolved;
      move = { up: index > 0 ? reorder(null, keys, index, -1) : undefined, down: index < keys.length - 1 ? reorder(null, keys, index, 1) : undefined };
      remove = nodeDelete(item, t("editor.actions.deleteItem"));
      if (item.customized) restore = restoreMenu(item);
      break;
    }
    case "placement": {
      const { item, index, placement, ownPage } = resolved;
      move = { up: index > 0 ? movePlacement(item, index, -1) : undefined, down: index < item.placements.length - 1 ? movePlacement(item, index, 1) : undefined };
      if (!ownPage) { remove = nodeDelete(placement, t("editor.actions.deleteCategory")); showUnder = placement; }
      break;
    }
    case "group": {
      const { item, group, place, columnSize } = resolved;
      move = { up: place > 0 ? saveLayout(item, moveGroup(group.id, -1)) : undefined, down: place < columnSize - 1 ? saveLayout(item, moveGroup(group.id, 1)) : undefined };
      if (!group.products) remove = { write: saveLayout(item, deleteGroup(group.id)), label: t("editor.actions.deleteHeading"), options: { confirm: t("editor.confirm.deleteHeading", { heading: group.heading?.en ?? "", count: group.links.length, item: item.name.en }) } };
      break;
    }
    case "link": {
      const { item, group, link, index } = resolved;
      move = { up: index > 0 ? saveLayout(item, moveLink(group.id, link.id, -1)) : undefined, down: index < group.links.length - 1 ? saveLayout(item, moveLink(group.id, link.id, 1)) : undefined };
      remove = { write: saveLayout(item, deleteLink(group.id, link.id)), label: t("editor.actions.deleteLink"), options: { confirm: t("editor.confirm.deleteLink", { label: link.label.en, item: item.name.en }) } };
      break;
    }
    case "promo": {
      const { item, promo, index, count } = resolved;
      move = { up: index > 0 ? saveLayout(item, movePromo(index, -1)) : undefined, down: index < count - 1 ? saveLayout(item, movePromo(index, 1)) : undefined };
      remove = { write: saveLayout(item, deletePromo(index)), label: t("editor.actions.deletePromo"), options: { confirm: t("editor.confirm.deletePromo", { title: promo.title.en ?? "", item: item.name.en }) } };
      break;
    }
    case "other": remove = nodeDelete(resolved.node, t("editor.actions.deleteCategory")); showUnder = resolved.node; break;
    case "accessory": {
      const keys = tree.accessories.map(entry => entry.key), { index } = resolved;
      move = { up: index > 0 ? reorder(null, keys, index, -1) : undefined, down: index < keys.length - 1 ? reorder(null, keys, index, 1) : undefined };
      remove = nodeDelete(resolved.accessory, t("editor.actions.deleteAccessory"));
      break;
    }
    case "type": {
      const { accessory, typeKeys, typeIndex } = resolved;
      move = { up: typeIndex > 0 ? reorder(accessory.key, typeKeys, typeIndex, -1) : undefined, down: typeIndex >= 0 && typeIndex < typeKeys.length - 1 ? reorder(accessory.key, typeKeys, typeIndex, 1) : undefined };
      remove = nodeDelete(resolved.node, t("editor.actions.deleteType"));
      break;
    }
    case "series": {
      const keys = tree.series.map(entry => entry.key), { index } = resolved;
      move = { up: index > 0 ? reorder("watch-series", keys, index, -1) : undefined, down: index < keys.length - 1 ? reorder("watch-series", keys, index, 1) : undefined };
      remove = nodeDelete(resolved.node, t("editor.actions.deleteSeries"));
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
    const nameHelp = t(resolved.kind === "item" || resolved.kind === "new-item" ? "editor.nameHelp.item"
      : resolved.kind === "series" || resolved.kind === "new-series" ? "editor.nameHelp.series"
        : resolved.kind === "type" || resolved.kind === "new-type" ? "editor.nameHelp.type"
          : "editor.nameHelp.category");
    fields = <NodeFields draft={draft} onChange={onNode} showVisibility={showVisibility} showPolicies={!isNew} nameHelp={nameHelp}
      fixedLink={resolved.kind === "item" ? resolved.item.menuHref : resolved.kind === "placement" ? resolved.placement.href : null} />;
  } else if (draft?.type === "heading" && (resolved.kind === "group" || resolved.kind === "new-group")) {
    fields = <HeadingFields draft={draft} onChange={onHeading} products={resolved.kind === "group" && resolved.group.products} />;
  } else if (draft?.type === "link" && (resolved.kind === "link" || resolved.kind === "new-link")) {
    const item = resolved.item;
    const headings = item.layout.groups.filter(entry => !entry.products).map(entry => ({ id: entry.id, name: t("editor.headingOption", { name: headingName(entry.heading, false, names), column: entry.column + 1 }) }));
    const stored = resolved.kind === "link" ? resolved.layout.category : undefined;
    fields = <LinkFields draft={draft} onChange={onLink} targets={tree.targets} headings={headings} missingCategory={stored !== undefined && !tree.targets.some(target => target.key === stored) ? stored : undefined} />;
  } else if (draft?.type === "promo") {
    fields = <PromoFields draft={draft} onChange={onPromo} />;
  }

  // ── Preview ──
  const menuItem = "item" in resolved ? resolved.item : null;
  let preview: ReactNode = null;
  if (menuItem) {
    preview = <MenuPreview items={tree.menu.map(entry => ({ key: entry.key, name: entry.name.en, hidden: !entry.navVisible }))} activeKey={menuItem.key} model={buildPreview(menuItem, tree.targets, selection, draft, { newSubcategory: t("menuPreview.newSubcategory"), chooseCategory: t("menuPreview.chooseCategory") })} />;
  } else if (resolved.kind === "series" || resolved.kind === "new-series") {
    const editing = resolved.kind === "series" ? resolved.node.key : null;
    preview = <ListPreview caption={t("editor.preview.series")} entries={[
      ...tree.series.map(node => ({ id: node.key, label: node.key === editing ? info.title : node.name.en, selected: node.key === editing })),
      ...(editing ? [] : [{ id: "__new", label: info.title, selected: true }]),
    ]} />;
  } else if (resolved.kind === "accessory" || resolved.kind === "new-accessory") {
    const editing = resolved.kind === "accessory" ? resolved.accessory.key : null;
    preview = <ListPreview caption={t("editor.preview.accessories")} entries={[
      ...tree.accessories.map(node => ({ id: node.key, label: node.key === editing ? info.title : node.name.en, selected: node.key === editing })),
      ...(editing ? [] : [{ id: "__new", label: info.title, selected: true }]),
    ]} />;
  } else if (resolved.kind === "type" || resolved.kind === "new-type") {
    const editing = resolved.kind === "type" ? resolved.node.key : null;
    preview = <ListPreview caption={t("editor.preview.types", { accessory: resolved.accessory.name.en })} entries={[
      ...resolved.accessory.children.map(node => ({ id: node.key, label: node.key === editing ? info.title : node.name.en, selected: node.key === editing })),
      ...(editing ? [] : [{ id: "__new", label: info.title, selected: true }]),
    ]} />;
  }

  const hasForm = draft !== null;
  const saveButtons = (
    <>
      <Button variant="secondary" onClick={onCancel} disabled={busy || (!dirty && !isNew)}>{tc("actions.cancel")}</Button>
      <Button type="submit" form="category-editor-form" variant="primary" loading={busy} disabled={busy || (!dirty && !isNew)}>{tc("actions.save")}</Button>
    </>
  );
  const saveStatus = error ? <p role="alert" className="text-[13px] text-[#c20f2f]">{error}</p>
    : dirty ? <p role="status" className="text-[13px] font-medium text-black">{t("editor.unsaved")}</p> : null;
  const lockedHint = dirty ? t("editor.actions.lockedDirty") : busy ? tc("actions.saving") : undefined;
  const moveHint = lockedHint ?? t(resolved.kind === "group" ? "editor.actions.moveHeadingHint" : "editor.actions.moveHint");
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
                {info.hidden && <StatusBadge tone="muted">{tc("status.hidden")}</StatusBadge>}
              </div>
            </div>
            {/* Two panes: Save / Cancel stay at the top so they never scroll away with long forms. */}
            {hasForm && <div className="hidden shrink-0 gap-2 lg:flex">{saveButtons}</div>}
          </div>
          <p data-type-line className="text-[13px] text-[#595959]">{info.typeLine}</p>
          {hasForm && <div className="hidden lg:block">{saveStatus}</div>}
          {hasActions && (
            <div className="flex flex-wrap items-center gap-2 pt-1" role="group" aria-label={t("editor.actions.label")}>
              {hasPosition && <ActionButton label={t("editor.actions.moveUp")} title={moveHint} icon={<ArrowUp className="h-4 w-4" aria-hidden />} disabled={locked || !move.up} onClick={() => move.up && onRun(move.up)} />}
              {hasPosition && <ActionButton label={t("editor.actions.moveDown")} title={moveHint} icon={<ArrowDown className="h-4 w-4" aria-hidden />} disabled={locked || !move.down} onClick={() => move.down && onRun(move.down)} />}
              {showUnder && <ActionButton label={t("editor.actions.showUnder")} title={lockedHint} icon={<Waypoints className="h-4 w-4" aria-hidden />} disabled={locked} onClick={() => showUnder && onShowUnder(showUnder)} />}
              {restore && <ActionButton label={t("editor.actions.restore")} title={lockedHint} icon={<RotateCcw className="h-4 w-4" aria-hidden />} disabled={locked} onClick={() => restore && onRun(restore, { confirm: t("editor.confirm.restore", { item: resolved.kind === "item" ? resolved.item.name.en : "" }) })} />}
              {remove && <ActionButton tone="danger" label={remove.label} title={lockedHint} icon={<Trash2 className="h-4 w-4" aria-hidden />} disabled={locked} onClick={() => remove && onRun(remove.write, remove.options)} />}
              {dirty && <span className="text-[12px] text-[#595959]">{t("editor.actions.dirtyNote")}</span>}
            </div>
          )}
        </header>

        <div className="min-w-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {resolved.kind === "promos" && (
            <div className="space-y-3 p-4 text-[14px] text-black">
              <p>{t("editor.promosIntro", { item: resolved.item.name.en, max: MAX_PROMOS })}</p>
              {(resolved.item.layout.promos ?? []).length < MAX_PROMOS && <Button variant="secondary" size="sm" onClick={() => onSelect({ kind: "new-promo", item: resolved.item.key })}><Plus className="h-4 w-4" />{t("editor.addPromo")}</Button>}
            </div>
          )}
          {resolved.kind === "others" && (
            <p className="p-4 text-[14px] text-black">{t("editor.othersIntro", { item: resolved.item.name.en })}</p>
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
            <h2 id="category-preview-title" className="text-[12px] font-medium uppercase tracking-[0.06em] text-black">{t("editor.preview.title")}</h2>
            <p className="text-[12px] text-[#595959]">{t(menuItem ? "editor.preview.menuHint" : "editor.preview.listHint")}</p>
          </div>
          {preview}
        </section>
      )}
    </div>
  );
}
