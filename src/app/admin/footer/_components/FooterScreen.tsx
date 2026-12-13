"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Link2, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, StatusBadge } from "@/components/admin/ui";
import { ShareLinkButton } from "@/components/admin/preview/ShareLinkButton";
import { translateName } from "@/components/admin/categories/category-api";
import { FOOTER_MAX_COLUMNS, FOOTER_MAX_ITEMS, footerSaveSchema, removePageItems } from "@/lib/footer/schema";
import { footerApi, type FooterColumn, type FooterConfig, type FooterItem, type InfoPage, type InfoPageListItem } from "./footer-api";
import { InfoPageEditor } from "./InfoPageEditor";

// Admin ▸ Footer (plan M2): left = columns and links, right = live preview; second tab = the info pages.
const PRESETS: { title: string; slug: string }[] = [
  { title: "Public offer (Публичная оферта)", slug: "public-offer" },
  { title: "Warranty", slug: "warranty" },
  { title: "About company", slug: "about-company" },
  { title: "Delivery", slug: "delivery" },
  { title: "Privacy policy", slug: "privacy-policy" },
];
const inputClass = "h-9 w-full border-2 border-[#d9d9d9] bg-white px-2 text-[13px] text-black focus:border-black focus:outline-none";
const smallLabel = "text-[11px] font-medium uppercase tracking-[0.06em] text-[#4d4d4d]";
const uid = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const move = <T,>(list: T[], from: number, to: number): T[] => { if (to < 0 || to >= list.length) return list; const next = [...list]; const [item] = next.splice(from, 1); next.splice(to, 0, item); return next; };
type Editing = { id: string | null; preset?: { title: string; slug: string }; forItem?: { columnId: string; itemId: string } } | null;

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="p-1.5 text-[#4d4d4d] hover:text-black disabled:opacity-30">{children}</button>;
}

function TextTriple({ value, onChange, idPrefix, name, onTranslate }: { value: { en: string; ru?: string; kk?: string }; onChange: (v: { en: string; ru?: string; kk?: string }) => void; idPrefix: string; name: string; onTranslate?: () => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {([["en", "EN"], ["ru", "RU"], ["kk", "KZ"]] as const).map(([l, code]) => (
        <div key={l}>
          <label htmlFor={`${idPrefix}-${l}`} className={smallLabel}>{name} {code}</label>
          <input id={`${idPrefix}-${l}`} className={inputClass} maxLength={120} value={value[l] ?? ""} onChange={(e) => onChange({ ...value, [l]: e.target.value })} />
        </div>
      ))}
      {onTranslate && <button type="button" onClick={onTranslate} className="justify-self-start text-[12px] text-[#106fad] underline sm:col-span-3">Fill RU and KZ from English</button>}
    </div>
  );
}

export function FooterScreen() {
  const [config, setConfig] = useState<FooterConfig | null>(null);
  const [builtin, setBuiltin] = useState<FooterColumn[]>([]);
  const [draft, setDraft] = useState<FooterColumn[]>([]);
  const [pages, setPages] = useState<InfoPageListItem[]>([]);
  const [view, setView] = useState<"footer" | "pages">("footer");
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [editing, setEditing] = useState<Editing>(null);

  const reload = useCallback(async () => {
    setLoadError("");
    try {
      const [{ config: c, builtin: seed }, p] = await Promise.all([footerApi.load(), footerApi.pages()]);
      setConfig(c); setBuiltin(seed); setDraft(c.columns ?? seed); setPages(p);
    } catch (e) { setLoadError(e instanceof Error ? e.message : "The footer could not be loaded."); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const dirty = config !== null && JSON.stringify(draft) !== JSON.stringify(config.columns ?? builtin);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const problem = useMemo(() => {
    const parsed = footerSaveSchema.safeParse({ version: config?.version ?? 0, columns: draft });
    return parsed.success ? null : (() => { const issue = parsed.error.issues[0]; return `${issue.message}${issue.path.length > 3 ? ` (column ${Number(issue.path[1]) + 1}, item ${Number(issue.path[3]) + 1})` : ""}`; })();
  }, [draft, config]);
  const pageById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);

  const updateColumn = (id: string, patch: Partial<FooterColumn>) => setDraft((cols) => cols.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const updateItem = (columnId: string, itemId: string, next: FooterItem) => setDraft((cols) => cols.map((c) => (c.id === columnId ? { ...c, items: c.items.map((i) => (i.id === itemId ? next : i)) } : c)));
  const translate = async (text: { en: string; ru?: string; kk?: string }, apply: (v: { en: string; ru?: string; kk?: string }) => void) => {
    if (!text.en.trim()) return;
    try { const t = await translateName(text.en); apply({ ...text, ru: text.ru || t.ru, kk: text.kk || t.kk }); }
    catch { setMessage({ tone: "error", text: "Automatic translation is unavailable right now." }); }
  };

  const save = async (columns: FooterColumn[] | null) => {
    if (!config) return;
    setSaving(true); setMessage(null);
    try {
      const next = await footerApi.save(config.version, columns);
      setConfig(next); setDraft(next.columns ?? builtin);
      setMessage({ tone: "ok", text: columns === null ? "Back to the built-in footer." : "Footer saved. The storefront shows it on the next page load." });
      setPages(await footerApi.pages());
    } catch (e) { setMessage({ tone: "error", text: e instanceof Error ? e.message : "The footer could not be saved." }); }
    finally { setSaving(false); }
  };

  const onPageSaved = async (page: InfoPage) => {
    setPages(await footerApi.pages());
    const target = editing?.forItem;
    if (target) {
      setDraft((cols) => cols.map((c) => c.id !== target.columnId ? c : { ...c, items: c.items.map((i) => i.id !== target.itemId ? i : { id: i.id, type: "page" as const, pageId: page.id, label: i.label.en.trim() ? i.label : { ...i.label, en: page.title.slice(0, 120), ru: page.translations.ru?.title?.slice(0, 120), kk: page.translations.kk?.title?.slice(0, 120) } }) }));
      setEditing({ id: page.id, forItem: undefined });
    } else setEditing({ id: page.id });
  };
  const removePage = async (page: InfoPageListItem) => {
    const extra = page.inFooter ? ` ${page.inFooter} footer link(s) to it will be removed.` : "";
    if (!window.confirm(`Delete the page "${page.title}"? Its URL stops working.${extra}`)) return;
    try {
      const result = await footerApi.removePage(page.id, page.version);
      if (result.footer) { setConfig(result.footer); setDraft((cols) => removePageItems(cols, page.id).columns); }
      setPages(await footerApi.pages());
      setMessage({ tone: "ok", text: `Deleted "${page.title}".` });
    } catch (e) { setMessage({ tone: "error", text: e instanceof Error ? e.message : "The page could not be deleted." }); }
  };

  if (loadError) return <div role="alert" className="max-w-xl border-2 border-black bg-white p-5 text-[14px]"><p>{loadError}</p><Button className="mt-3" onClick={() => void reload()}>Try again</Button></div>;
  if (!config) return <p className="flex items-center gap-2 text-[14px]" aria-busy="true"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the footer…</p>;

  const builtIn = config.columns === null;
  return (
    <div className="font-sans text-black">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="g-heading text-[28px] uppercase tracking-[0.02em]">Footer</h1>
          <p className="text-[13px] text-[#595959]">Columns and links at the bottom of every storefront page. {config.columns === null ? "Showing the built-in footer until you save changes here." : "A custom footer is live."}</p>
        </div>
        <div role="tablist" aria-label="Footer sections" className="inline-flex border-2 border-black">
          {([["footer", "Footer columns"], ["pages", `Pages (${pages.length})`]] as const).map(([id, text]) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={`px-4 py-2 text-[12px] font-medium uppercase tracking-[0.06em] ${view === id ? "bg-black text-white" : "bg-white text-black hover:bg-[#f2f2f2]"}`}>{text}</button>
          ))}
        </div>
      </div>
      {message && <p role={message.tone === "error" ? "alert" : "status"} className={`mb-4 border-2 px-3 py-2 text-[13px] ${message.tone === "error" ? "border-[#c20f2f] text-[#a30d28]" : "border-black"}`}>{message.text}</p>}

      {view === "footer" && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-4">
            {builtIn && <p className="border-2 border-dashed border-[#8c8c8c] bg-white p-4 text-[13px]">This is the footer your store shows right now. Change anything, add columns or links, point an entry at a page, then press Save footer to make it your own.</p>}
            {draft.map((column, ci) => (
              <section key={column.id} aria-label={`Column ${ci + 1}`} className="border-2 border-black bg-white p-4">
                <div className="mb-3 flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <TextTriple idPrefix={`col-${column.id}`} name="Column title" value={column.title} onChange={(title) => updateColumn(column.id, { title })} onTranslate={() => void translate(column.title, (title) => updateColumn(column.id, { title }))} />
                  </div>
                  <IconButton label={`Move column ${ci + 1} up`} disabled={ci === 0} onClick={() => setDraft(move(draft, ci, ci - 1))}><ArrowUp className="h-4 w-4" /></IconButton>
                  <IconButton label={`Move column ${ci + 1} down`} disabled={ci === draft.length - 1} onClick={() => setDraft(move(draft, ci, ci + 1))}><ArrowDown className="h-4 w-4" /></IconButton>
                  <IconButton label={`Delete column ${ci + 1}`} onClick={() => { if (!column.items.length || window.confirm(`Delete this column and its ${column.items.length} link(s)?`)) setDraft(draft.filter((c) => c.id !== column.id)); }}><Trash2 className="h-4 w-4" /></IconButton>
                </div>
                <ul className="space-y-3">
                  {column.items.map((item, ii) => {
                    const linked = item.type === "page" ? pageById.get(item.pageId) : undefined;
                    return (
                      <li key={item.id} className="border border-[#d9d9d9] bg-[#f7f7f7] p-3">
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1 space-y-2">
                            <TextTriple idPrefix={`item-${item.id}`} name="Label" value={item.label} onChange={(label) => updateItem(column.id, item.id, { ...item, label })} onTranslate={() => void translate(item.label, (label) => updateItem(column.id, item.id, { ...item, label }))} />
                            <div className="flex flex-wrap items-center gap-2">
                              <div role="group" aria-label="Link type" className="inline-flex border-2 border-black">
                                {(["link", "page", "text"] as const).map((type) => (
                                  <button key={type} type="button" aria-pressed={item.type === type}
                                    onClick={() => { if (item.type !== type) updateItem(column.id, item.id, type === "link" ? { id: item.id, type: "link", label: item.label, href: "/" } : type === "page" ? { id: item.id, type: "page", label: item.label, pageId: "" } : { id: item.id, type: "text", label: item.label }); }}
                                    className={`px-3 py-1 text-[11px] font-medium uppercase tracking-[0.06em] ${item.type === type ? "bg-black text-white" : "bg-white hover:bg-[#f2f2f2]"}`}>{type === "link" ? "Link" : type === "page" ? "Page" : "Text only"}</button>
                                ))}
                              </div>
                              {item.type === "link" ? (
                                <input aria-label="Link address" className={`${inputClass} max-w-[22rem] flex-1`} placeholder="/blog or https://…" value={item.href} onChange={(e) => updateItem(column.id, item.id, { ...item, href: e.target.value })} />
                              ) : item.type === "text" ? (
                                <span className="text-[12px] text-[#595959]">Shown as plain text, no link. Choose Link or Page to make it clickable.</span>
                              ) : (
                                <>
                                  <select aria-label="Page" className={`${inputClass} max-w-[18rem] flex-1`} value={item.pageId} onChange={(e) => {
                                    if (e.target.value === "__new") setEditing({ id: null, forItem: { columnId: column.id, itemId: item.id } });
                                    else updateItem(column.id, item.id, { ...item, pageId: e.target.value });
                                  }}>
                                    <option value="">Choose a page…</option>
                                    {pages.map((p) => <option key={p.id} value={p.id}>{p.title}{p.status !== "published" ? ` (${p.status})` : ""}</option>)}
                                    <option value="__new">New blank page…</option>
                                  </select>
                                  {item.pageId && <Button size="sm" variant="outline" onClick={() => setEditing({ id: item.pageId })}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit page</Button>}
                                  {linked && linked.status !== "published" && <span className="text-[12px] text-[#a36b00]">Hidden on the storefront until published</span>}
                                </>
                              )}
                            </div>
                          </div>
                          <IconButton label={`Move link ${ii + 1} up`} disabled={ii === 0} onClick={() => updateColumn(column.id, { items: move(column.items, ii, ii - 1) })}><ArrowUp className="h-4 w-4" /></IconButton>
                          <IconButton label={`Move link ${ii + 1} down`} disabled={ii === column.items.length - 1} onClick={() => updateColumn(column.id, { items: move(column.items, ii, ii + 1) })}><ArrowDown className="h-4 w-4" /></IconButton>
                          <IconButton label={`Delete link ${ii + 1}`} onClick={() => updateColumn(column.id, { items: column.items.filter((i) => i.id !== item.id) })}><Trash2 className="h-4 w-4" /></IconButton>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <Button size="sm" variant="outline" className="mt-3" disabled={column.items.length >= FOOTER_MAX_ITEMS}
                  onClick={() => updateColumn(column.id, { items: [...column.items, { id: uid("i"), type: "link", label: { en: "" }, href: "/" }] })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add link</Button>
              </section>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" disabled={draft.length >= FOOTER_MAX_COLUMNS} onClick={() => setDraft([...draft, { id: uid("c"), title: { en: "" }, items: [] }])}><Plus className="h-4 w-4" aria-hidden="true" /> Add column</Button>
              <span className="text-[12px] text-[#595959]">Up to {FOOTER_MAX_COLUMNS} columns, {FOOTER_MAX_ITEMS} links each.</span>
            </div>
            <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t-2 border-black bg-[#f7f7f7] py-3">
              <Button variant="primary" onClick={() => void save(draft)} loading={saving} disabled={!dirty || problem !== null || draft.length === 0}>Save footer</Button>
              {dirty && <span className="text-[12px] font-medium uppercase text-[#a36b00]">Unsaved changes</span>}
              {problem && dirty && <span role="alert" className="text-[12px] text-[#a30d28]">{problem}</span>}
              <Button variant="ghost" className="ml-auto" disabled={config.columns === null || saving} onClick={() => { if (window.confirm("Remove the custom footer and go back to the built-in one?")) void save(null); }}>Reset to built-in</Button>
            </div>
          </div>

          <aside aria-label="Footer preview" className="xl:sticky xl:top-4 xl:self-start">
            <p className={`${smallLabel} mb-2`}>Preview (English)</p>
            <div className="space-y-4 bg-[#1a1a1a] p-5 text-white">
              {draft.length === 0 ? <p className="text-[13px] text-[#bfbfbf]">No columns</p> : draft.map((c) => (
                <div key={c.id}>
                  <p className="border-b border-[#4d4d4d] pb-1 text-[14px] font-bold">{c.title.en || "Untitled column"}</p>
                  <ul className="mt-2 space-y-1">
                    {c.items.map((i) => {
                      const hidden = i.type === "page" && pageById.get(i.pageId)?.status !== "published";
                      return <li key={i.id} className={`text-[13px] ${hidden ? "text-[#8c8c8c] line-through" : "text-[#e6e6e6]"}`}>{i.label.en || "Untitled link"}</li>;
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}

      {view === "pages" && (
        <div className="space-y-5">
          <div className="border-2 border-black bg-white p-4">
            <p className={`${smallLabel} mb-2`}>Create a page</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setEditing({ id: null })}><Plus className="h-4 w-4" aria-hidden="true" /> Blank page</Button>
              {PRESETS.filter((p) => !pages.some((x) => x.slug === p.slug)).map((p) => <Button key={p.slug} variant="outline" onClick={() => setEditing({ id: null, preset: p })}>{p.title}</Button>)}
            </div>
          </div>
          {pages.length === 0 ? <p className="text-[14px] text-[#595959]">No pages yet.</p> : (
            <ul className="border-2 border-black bg-white">
              {pages.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#e5e5e5] px-4 py-3 last:border-b-0">
                  <div className="min-w-[14rem] flex-1">
                    <p className="flex items-center gap-2 text-[14px] font-medium">{p.title} <StatusBadge status={p.status} /></p>
                    <p className="text-[12px] text-[#595959]">/info/{p.slug}{p.inFooter ? ` · in the footer (${p.inFooter})` : ""} · updated {new Date(p.updatedAt).toLocaleDateString("en-GB")}</p>
                  </div>
                  <ShareLinkButton kind="page" id={p.id} status={p.status} />
                  <Button size="sm" variant="outline" onClick={() => setEditing({ id: p.id })}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit</Button>
                  <Button size="sm" variant="outline" onClick={() => void removePage(p)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete</Button>
                  {p.status === "published" && <a href={`/info/${p.slug}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12px] text-[#106fad] underline"><Link2 className="h-3 w-3" aria-hidden="true" /> View</a>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {editing && <InfoPageEditor key={editing.id ?? "new"} pageId={editing.id} preset={editing.preset} onClose={() => { setEditing(null); void footerApi.pages().then(setPages, () => undefined); }} onSaved={(page) => void onPageSaved(page)} />}
    </div>
  );
}
