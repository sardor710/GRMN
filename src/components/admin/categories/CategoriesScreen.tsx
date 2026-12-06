"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button, buttonClass } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import { invalidateTaxonomy } from "@/components/admin/catalog/useTaxonomy";
import { categoryApi, CategoryRequestError, type AdminNode, type CategoryTree as Tree, type CategoryUsage } from "./category-api";
import { DeleteBlockedDialog, PlacementDialog } from "./CategoryDialogs";
import { CategoryEditorPane, type RunOptions } from "./CategoryEditorPane";
import { CategoryTree } from "./CategoryTree";
import { draftError, initialDraft, sameDraft, type Draft } from "./drafts";
import { HowItWorks } from "./HowItWorks";
import { saveDraft } from "./save-draft";
import { ancestorIds, parentOf, resolveOrParent, selectionId, tabOf, type Selection, type Tab } from "./selection";
import { savePlacements, type Write } from "./writes";

// Owner 2026-11-22: Admin ▸ Categories. "Menu categories" is the storefront top menu (top items and the
// subcategories in their Products column); "Accessories" holds accessory categories and their types (band sizes,
// charger types) used for compatibility; "Series" feeds the Series filter. Square Garmin controls throughout.
// Owner 2026-11-24: each top item shows every heading of its menu (Products, Maps, Accessories & Plans, Discover…)
// with every link under it, as the storefront shows them. Headings and links can be added, edited (text and what
// they open), moved, hidden and deleted; the first change stores the item's whole layout, "Restore original menu"
// drops it again.
// Owner 2026-12-06 (M6): two panes so it is always clear what is being edited — a foldable tree on the left, the
// editor on the right with a breadcrumb, the row's type, plain fields, Save / Cancel and a live preview of the
// dropdown that shows unsaved changes at once. Stacked (tree, then editor) below 1024 px.

type Dialog = { type: "blocked"; name: string; counts: CategoryUsage } | { type: "placements"; node: AdminNode };

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "menu", label: "Menu categories", hint: "The storefront top menu exactly as visitors see it: each top item with every heading (Products, Maps, Accessories…) and every link under it." },
  { id: "accessories", label: "Accessories", hint: "Accessory categories and their types (band sizes, charger types). Watches link to a type in the product editor's Accessories & compatibility tab." },
  { id: "series", label: "Series (filters)", hint: "Watch series for the Series filter on category pages (fēnix, Forerunner, MARQ…). Not shown in the menu." },
];

/** Admin header (64 px) plus a 16 px gap: where the two panes line up when something is selected. */
const HEADER_OFFSET = 80;

/** Rows that unfold when selected, so their contents show at once. */
const UNFOLDS: Selection["kind"][] = ["item", "group", "promos", "others", "accessory"];

export function CategoriesScreen() {
  const [tree, setTree] = useState<Tree | null>(null);
  const [tab, setTab] = useState<Tab>("menu");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [edit, setEdit] = useState<{ id: string; draft: Draft } | null>(null);
  const [paneError, setPaneError] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const paneRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    try { setTree(await categoryApi.load()); } catch (error) { setNotice({ tone: "error", text: error instanceof Error ? error.message : "Categories could not be loaded." }); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  /** Runs one write; a stale tree reloads, an in-use delete opens the explanation. `fromDialog` re-throws other errors so the editor shows them. */
  const act = async (write: Write, options: { name?: string; fromDialog?: boolean } = {}): Promise<Tree | null> => {
    if (!tree) return null;
    setBusy(true); setNotice(null);
    try { const next = await write(tree.epoch); setTree(next); invalidateTaxonomy(); setDialog(null); return next; }
    catch (error) {
      if (error instanceof CategoryRequestError && error.code === "VERSION_CONFLICT") { await reload(); setDialog(null); setEdit(null); setNotice({ tone: "info", text: "Someone else changed categories — the list was reloaded. Try again." }); return null; }
      if (error instanceof CategoryRequestError && error.code === "IN_USE" && error.counts) { setDialog({ type: "blocked", name: options.name ?? "This category", counts: error.counts }); return null; }
      if (options.fromDialog) throw error;
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "Could not save." });
      return null;
    } finally { setBusy(false); }
  };

  // What is selected, resolved against the current tree (a deleted row falls back to its parent).
  const current = tree && selection && tabOf(selection) === tab ? resolveOrParent(tree, selection) : null;
  const currentId = current ? selectionId(current.selection) : null;
  const initial = current ? initialDraft(current.resolved) : null;
  const draft = edit && edit.id === currentId ? edit.draft : initial;
  const dirty = !!edit && edit.id === currentId && !sameDraft(edit.draft, initial);

  const unfold = (next: Selection) => setExpanded(previous => new Set([...previous, ...ancestorIds(next), ...(UNFOLDS.includes(next.kind) ? [selectionId(next)] : [])]));
  const select = (next: Selection | null, force = false) => {
    // A save in flight would reset the editor when it lands: wait for it.
    if (busy || (next && currentId === selectionId(next))) return;
    if (dirty && !force && !window.confirm("Discard your unsaved changes?")) return;
    setEdit(null); setPaneError(""); setSelection(next);
    if (!next) return;
    setTab(tabOf(next)); unfold(next);
    requestAnimationFrame(() => {
      if (window.matchMedia("(min-width: 1024px)").matches) {
        // Two panes: line them up under the admin header so the tree, the editor and the preview fill the screen.
        const top = (gridRef.current?.getBoundingClientRect().top ?? HEADER_OFFSET) - HEADER_OFFSET;
        if (Math.abs(top) > 4) window.scrollBy({ top, behavior: "smooth" });
      } else {
        // Stacked: bring the editor into view, or a tap on the tree looks like it did nothing.
        paneRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      }
    });
  };
  const switchTab = (next: Tab) => {
    if (busy || next === tab) return;
    if (dirty && !window.confirm("Discard your unsaved changes?")) return;
    setEdit(null); setPaneError(""); setSelection(null); setTab(next);
  };
  const toggle = (id: string) => setExpanded(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const save = async () => {
    if (!tree || !current || !draft) return;
    const problem = draftError(draft, { products: current.resolved.kind === "group" && current.resolved.group.products });
    if (problem) { setPaneError(problem); return; }
    const plan = saveDraft(tree, current.selection, current.resolved, draft);
    if (!plan) return;
    setPaneError("");
    try {
      const after = await act(plan.write, { fromDialog: true });
      if (!after) return;
      setEdit(null);
      const next = plan.next(after) ?? parentOf(current.selection);
      setSelection(next);
      if (next) unfold(next);
    } catch (error) { setPaneError(error instanceof Error ? error.message : "Could not save."); }
  };
  const cancel = () => {
    setEdit(null); setPaneError("");
    if (current?.selection.kind.startsWith("new-")) setSelection(parentOf(current.selection));
  };
  const updateDraft = (update: (current: Draft) => Draft) => {
    if (!currentId || !initial) return;
    const id = currentId, base = initial;
    setEdit(previous => ({ id, draft: update(previous && previous.id === id ? previous.draft : base) }));
  };
  const run = (write: Write, options: RunOptions = {}) => {
    if (options.confirm && !window.confirm(options.confirm)) return;
    void act(write, { name: options.name });
  };

  if (!tree) {
    return (
      <div className="font-sans">
        <h1 className="g-heading text-[28px] uppercase text-black">Categories</h1>
        {notice ? <p role="alert" className="mt-4 text-[14px] text-[#c20f2f]">{notice.text} <Button variant="link" onClick={() => { setNotice(null); void reload(); }}>Retry</Button></p> : <p className="mt-4 text-[14px] text-[#595959]">Loading…</p>}
      </div>
    );
  }

  const hint = TABS.find(entry => entry.id === tab)?.hint ?? "";
  return (
    <div className="font-sans text-black">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="g-heading text-[28px] uppercase">Categories</h1>
          <p className="mt-1 max-w-2xl text-[14px] text-[#595959]">{hint}</p>
        </div>
        <a href="/" target="_blank" rel="noopener noreferrer" title="Opens the store in a new tab. It shows saved changes only." className={buttonClass({ variant: "secondary", size: "md" })}>
          Preview as customer<ExternalLink className="h-4 w-4" aria-hidden />
        </a>
      </div>

      <div role="tablist" aria-label="Category sections" className="mt-5 flex flex-wrap border-b border-[#d9d9d9]">
        {TABS.map(entry => (
          <button key={entry.id} role="tab" type="button" aria-selected={tab === entry.id} onClick={() => switchTab(entry.id)}
            className={cn("-mb-px border-b-4 px-4 py-2.5 text-[14px] font-medium uppercase tracking-[0.04em]", tab === entry.id ? "border-black text-black" : "border-transparent text-[#595959] hover:border-[#d9d9d9]")}>
            {entry.label}
          </button>
        ))}
      </div>

      {notice && <p role={notice.tone === "error" ? "alert" : "status"} className={cn("mt-4 border p-3 text-[14px]", notice.tone === "error" ? "border-[#c20f2f] text-[#c20f2f]" : "border-[#d9d9d9] text-black")}>{notice.text}</p>}

      {/* ≥1024 px: two panes as tall as the screen under the admin header, each scrolling on its own. */}
      <div ref={gridRef} className="mt-4 grid min-w-0 items-start gap-5 lg:h-[calc(100dvh-96px)] lg:min-h-[560px] lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] lg:items-stretch">
        <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto">
          <CategoryTree tree={tree} tab={tab} selectedId={currentId} expanded={expanded} onSelect={(next) => select(next)} onToggle={toggle} />
        </div>
        <div ref={paneRef} className="min-w-0 scroll-mt-20 lg:min-h-0">
          {current
            ? <CategoryEditorPane key={currentId} tree={tree} selection={current.selection} resolved={current.resolved} draft={draft} dirty={dirty} busy={busy} error={paneError}
              onDraft={updateDraft} onSave={() => { void save(); }} onCancel={cancel} onSelect={(next) => select(next)}
              onRun={run} onShowUnder={(node) => setDialog({ type: "placements", node })} />
            : <HowItWorks tab={tab} />}
        </div>
      </div>

      {dialog?.type === "blocked" && <DeleteBlockedDialog name={dialog.name} counts={dialog.counts} onClose={() => setDialog(null)} />}
      {dialog?.type === "placements" && <PlacementDialog name={dialog.node.name.en} categoryKey={dialog.node.key} menu={tree.menu}
        onSave={async (keys) => { await act(savePlacements(tree, dialog.node, keys), { fromDialog: true }); }} onClose={() => setDialog(null)} />}
    </div>
  );
}
