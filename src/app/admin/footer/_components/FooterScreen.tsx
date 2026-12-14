"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { removePageItems, removePageLegal } from "@/lib/footer/schema";
import { footerApi, type FooterBuiltin, type FooterColumn, type FooterConfig, type FooterDraft, type InfoPage, type InfoPageListItem } from "./footer-api";
import { InfoPageEditor, type PageDraft } from "./InfoPageEditor";
import { EntryDrawer } from "./EntryDrawer";
import { FooterList } from "./FooterList";
import { PagesTable } from "./PagesTable";
import { emptyColumn, findEntry, firstProblem, move, newItem, refKey, removeEntry, updateEntry, type EntryRef } from "./footer-helpers";

// Admin ▸ Footer: one compact list (columns + bottom row), a drawer for the one entry being edited, and a Pages tab.
type Editing = { id: string | null; preset?: { title: string; slug: string }; draft?: PageDraft; target?: EntryRef } | null;
type Message = { tone: "ok" | "error"; text: string } | null;

const stateOf = (config: FooterConfig, builtin: FooterBuiltin): FooterDraft => ({
  columns: config.columns ?? builtin.columns, legal: config.legal ?? builtin.legal,
  copyright: config.copyright ?? builtin.copyright, showPayments: config.showPayments !== false,
});

export function FooterScreen() {
  const [config, setConfig] = useState<FooterConfig | null>(null);
  const [builtin, setBuiltin] = useState<FooterBuiltin | null>(null);
  const [draft, setDraft] = useState<FooterDraft | null>(null);
  const [pages, setPages] = useState<InfoPageListItem[]>([]);
  const [view, setView] = useState<"footer" | "pages">("footer");
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [open, setOpen] = useState<EntryRef | null>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());

  const reload = useCallback(async () => {
    setLoadError("");
    try {
      const [{ config: c, builtin: seed }, p] = await Promise.all([footerApi.load(), footerApi.pages()]);
      setConfig(c); setBuiltin(seed); setDraft(stateOf(c, seed)); setPages(p);
    } catch (e) { setLoadError(e instanceof Error ? e.message : "The footer could not be loaded."); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const dirty = config !== null && builtin !== null && draft !== null && JSON.stringify(draft) !== JSON.stringify(stateOf(config, builtin));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const problem = useMemo(() => (draft && config ? firstProblem(draft, config.version) : null), [draft, config]);
  const openItem = open && draft ? findEntry(draft, open) : undefined;

  const closeDrawer = () => {
    const key = open ? refKey(open) : null;
    setOpen(null);
    if (key) requestAnimationFrame(() => rowRefs.current.get(key)?.focus());
  };

  const save = async (body: { columns: FooterColumn[] | null; legal: FooterDraft["legal"] | null; copyright: FooterDraft["copyright"] | null; showPayments: boolean }, okText: string) => {
    if (!config || !builtin) return;
    setSaving(true); setMessage(null);
    try {
      const next = await footerApi.save(config.version, body);
      setConfig(next); setDraft(stateOf(next, builtin)); setOpen(null);
      setMessage({ tone: "ok", text: okText });
      setPages(await footerApi.pages());
    } catch (e) { setMessage({ tone: "error", text: e instanceof Error ? e.message : "The footer could not be saved." }); }
    finally { setSaving(false); }
  };

  const patch = (next: FooterDraft) => setDraft(next);
  const addItem = (target: { scope: "column"; columnId: string } | { scope: "legal" }) => {
    if (!draft) return;
    const item = newItem();
    if (target.scope === "legal") { setDraft({ ...draft, legal: [...draft.legal, item] }); setOpen({ scope: "legal", itemId: item.id }); }
    else { setDraft({ ...draft, columns: draft.columns.map((c) => (c.id === target.columnId ? { ...c, items: [...c.items, item] } : c)) }); setOpen({ scope: "column", columnId: target.columnId, itemId: item.id }); }
  };

  const onPageSaved = async (page: InfoPage) => {
    setPages(await footerApi.pages());
    const target = editing?.target;
    if (target) {
      setDraft((d) => d && updateEntry(d, target, (i) => ({
        id: i.id, type: "page" as const, pageId: page.id,
        label: i.label.en.trim() ? i.label : { en: page.title.slice(0, 120), ru: page.translations.ru?.title?.slice(0, 120), kk: page.translations.kk?.title?.slice(0, 120) },
      })));
    }
    setEditing({ id: page.id });
  };

  const makeEditable = async (slug: string) => {
    if (!open) return;
    const legal = await footerApi.legalDraft(slug);
    setEditing({
      id: null, target: open,
      draft: { title: legal.title, slug: legal.slug, body: legal.body, ru: legal.translations.ru, kk: legal.translations.kk },
    });
  };

  const removePage = async (page: InfoPageListItem) => {
    const extra = page.inFooter ? ` ${page.inFooter} footer link(s) to it will be removed.` : "";
    if (!window.confirm(`Delete the page "${page.title}"? Its URL stops working.${extra}`)) return;
    try {
      const result = await footerApi.removePage(page.id, page.version);
      if (result.footer) {
        setConfig(result.footer);
        setDraft((d) => d && { ...d, columns: removePageItems(d.columns, page.id).columns, legal: removePageLegal(d.legal, page.id).legal });
      }
      setPages(await footerApi.pages());
      setMessage({ tone: "ok", text: `Deleted "${page.title}".` });
    } catch (e) { setMessage({ tone: "error", text: e instanceof Error ? e.message : "The page could not be deleted." }); }
  };

  if (loadError) return <div role="alert" className="max-w-xl border-2 border-black bg-white p-5 text-[14px]"><p>{loadError}</p><Button className="mt-3" onClick={() => void reload()}>Try again</Button></div>;
  if (!config || !draft || !builtin) return <p className="flex items-center gap-2 text-[14px]" aria-busy="true"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the footer…</p>;

  const isBuiltIn = config.columns === null && config.legal === undefined && config.copyright === undefined && config.showPayments === undefined;
  return (
    <div className="mx-auto max-w-[900px] font-sans text-black">
      <div className="sticky top-0 z-20 -mx-1 border-b-2 border-black bg-[#f7f7f7] px-1 pb-3 pt-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="g-heading text-[24px] uppercase tracking-[0.02em]">Footer</h1>
          <div role="tablist" aria-label="Footer sections" className="inline-flex border-2 border-black">
            {([["footer", "Footer"], ["pages", `Pages (${pages.length})`]] as const).map(([id, text]) => (
              <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
                className={`min-h-9 px-4 text-[12px] font-medium uppercase tracking-[0.06em] ${view === id ? "bg-black text-white" : "bg-white hover:bg-[#f2f2f2]"}`}>{text}</button>
            ))}
          </div>
          {view === "footer" && (
            <div className="ml-auto flex flex-wrap items-center gap-3">
              {dirty && <span className="text-[12px] font-medium uppercase text-[#a36b00]">Unsaved changes</span>}
              <Button variant="ghost" disabled={isBuiltIn || saving} onClick={() => { if (window.confirm("Remove your custom footer and go back to the built-in one?")) void save({ columns: null, legal: null, copyright: null, showPayments: true }, "Back to the built-in footer."); }}>Reset to built-in</Button>
              <Button variant="primary" loading={saving} disabled={!dirty || problem !== null} onClick={() => void save({ columns: draft.columns, legal: draft.legal, copyright: draft.copyright, showPayments: draft.showPayments }, "Footer saved. The storefront shows it on the next page load.")}>Save footer</Button>
            </div>
          )}
        </div>
        {view === "footer" && problem && dirty && <p role="alert" className="mt-2 text-[12px] text-[#a30d28]">{problem}</p>}
      </div>

      {message && <p role={message.tone === "error" ? "alert" : "status"} className={`mt-4 border-2 bg-white px-3 py-2 text-[13px] ${message.tone === "error" ? "border-[#c20f2f] text-[#a30d28]" : "border-black"}`}>{message.text}</p>}

      <div className="mt-4">
        {view === "footer" ? (
          <>
            {isBuiltIn && <p className="mb-4 text-[13px] text-[#595959]">This is the footer your store shows now. Click any row to change it, then press Save footer.</p>}
            <FooterList draft={draft} pages={pages} openKey={open ? refKey(open) : null} rowRefs={rowRefs.current}
              onChange={patch} onOpen={setOpen} onAddItem={addItem}
              onAddColumn={() => patch({ ...draft, columns: [...draft.columns, emptyColumn()] })}
              onDeleteColumn={(column) => { if (!column.items.length || window.confirm(`Delete "${column.title.en || "this column"}" and its ${column.items.length} item(s)?`)) patch({ ...draft, columns: draft.columns.filter((c) => c.id !== column.id) }); }}
              onMoveColumn={(from, to) => patch({ ...draft, columns: move(draft.columns, from, to) })}
              onMoveItem={(columnId, from, to) => patch({ ...draft, columns: draft.columns.map((c) => (c.id === columnId ? { ...c, items: move(c.items, from, to) } : c)) })}
              onMoveLegal={(from, to) => patch({ ...draft, legal: move(draft.legal, from, to) })} />
          </>
        ) : (
          <PagesTable pages={pages} onNew={(preset) => setEditing({ id: null, preset })} onEdit={(id) => setEditing({ id })} onDelete={(page) => void removePage(page)} />
        )}
      </div>

      {view === "footer" && open && openItem && (
        <EntryDrawer key={refKey(open)} item={openItem} pages={pages}
          onChange={(next) => setDraft((d) => d && updateEntry(d, open, () => next))}
          onDelete={() => { setDraft(removeEntry(draft, open)); setOpen(null); }}
          onClose={closeDrawer}
          onNewPage={() => setEditing({ id: null, target: open })}
          onEditPage={(id) => setEditing({ id })}
          onMakeEditable={makeEditable} />
      )}

      {editing && <InfoPageEditor key={editing.id ?? "new"} pageId={editing.id} preset={editing.preset} draft={editing.draft}
        onClose={() => { setEditing(null); void footerApi.pages().then(setPages, () => undefined); }} onSaved={(page) => void onPageSaved(page)} />}
    </div>
  );
}
