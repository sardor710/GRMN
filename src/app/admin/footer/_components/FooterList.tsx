"use client";

import { useState, type Ref } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { translateName } from "@/components/admin/categories/category-api";
import type { FooterColumn, FooterDraft, FooterItem, FooterText, InfoPageListItem } from "./footer-api";
import { FOOTER_MAX_COLUMNS, FOOTER_MAX_ITEMS, FOOTER_MAX_LEGAL, entryTag, refKey, type EntryRef, type Tr } from "./footer-helpers";

const iconBtn = "inline-flex h-8 w-8 items-center justify-center text-[#4d4d4d] hover:text-black disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-black";

function Arrows({ label, index, count, onMove }: { label: string; index: number; count: number; onMove: (to: number) => void }) {
  const t = useTranslations("footer.list");
  return (
    <div className="flex shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
      <button type="button" className={iconBtn} aria-label={t("moveUp", { name: label })} disabled={index === 0} onClick={() => onMove(index - 1)}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
      <button type="button" className={iconBtn} aria-label={t("moveDown", { name: label })} disabled={index === count - 1} onClick={() => onMove(index + 1)}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button>
    </div>
  );
}

interface RowsProps {
  items: FooterItem[];
  pages: ReadonlyMap<string, InfoPageListItem>;
  refFor: (item: FooterItem) => EntryRef;
  openKey: string | null;
  rowRefs: Map<string, HTMLButtonElement>;
  onOpen: (ref: EntryRef) => void;
  onMove: (from: number, to: number) => void;
}

function Rows({ items, pages, refFor, openKey, rowRefs, onOpen, onMove }: RowsProps) {
  const t = useTranslations("footer.list");
  const tf = useTranslations("footer") as unknown as Tr;
  if (items.length === 0) return <p className="px-3 py-2 text-[13px] text-[#595959]">{t("noItems")}</p>;
  return (
    <ul>
      {items.map((item, index) => {
        const ref = refFor(item), key = refKey(ref);
        const name = item.label.en.trim() || t("untitled");
        return (
          <li key={item.id} className={`group flex items-center border-t border-[#e5e5e5] ${openKey === key ? "bg-[#f2f2f2]" : "hover:bg-[#fafafa]"}`}>
            <button type="button" aria-label={t("edit", { name })} aria-haspopup="dialog"
              ref={((node: HTMLButtonElement | null) => { if (node) rowRefs.set(key, node); else rowRefs.delete(key); }) as Ref<HTMLButtonElement>}
              onClick={() => onOpen(ref)}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-black">
              <span className={`truncate text-[14px] ${item.label.en.trim() ? "" : "italic text-[#a30d28]"}`}>{item.label.en.trim() ? item.label.en : t("noLabel")}</span>
              <span className="ml-auto max-w-[45%] truncate text-[12px] text-[#6b6b6b]">{entryTag(item, pages, tf)}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#8c8c8c]" aria-hidden="true" />
            </button>
            <Arrows label={name} index={index} count={items.length} onMove={(to) => onMove(index, to)} />
          </li>
        );
      })}
    </ul>
  );
}

/** Column heading as plain text; click renames it in place. */
function ColumnTitle({ title, onRename }: { title: FooterText; onRename: (next: FooterText) => void }) {
  const t = useTranslations("footer.list");
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title.en);
  const commit = () => {
    setEditing(false);
    const en = value.trim();
    if (!en || en === title.en) { setValue(title.en); return; }
    onRename({ ...title, en });
    void translateName(en).then((tr) => onRename({ en, ru: tr.ru ?? title.ru, kk: tr.kk ?? title.kk }), () => undefined);
  };
  if (editing) {
    return <input autoFocus aria-label={t("columnTitle")} maxLength={120} value={value} onChange={(e) => setValue(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") { setValue(title.en); setEditing(false); } }}
      className="h-8 min-w-0 flex-1 border-2 border-black bg-white px-2 text-[13px] font-medium uppercase tracking-[0.06em] focus:outline-none" />;
  }
  return (
    <button type="button" title={t("rename")} aria-label={t("renameColumn", { name: title.en || t("untitledName") })} onClick={() => { setValue(title.en); setEditing(true); }}
      className="min-h-8 min-w-0 flex-1 truncate text-left text-[13px] font-medium uppercase tracking-[0.06em] hover:underline">
      {title.en || <span className="italic normal-case text-[#a30d28]">{t("untitledColumn")}</span>}
    </button>
  );
}

export interface FooterListProps {
  draft: FooterDraft;
  pages: InfoPageListItem[];
  openKey: string | null;
  rowRefs: Map<string, HTMLButtonElement>;
  onChange: (next: FooterDraft) => void;
  onOpen: (ref: EntryRef) => void;
  onAddItem: (target: { scope: "column"; columnId: string } | { scope: "legal" }) => void;
  onAddColumn: () => void;
  onDeleteColumn: (column: FooterColumn) => void;
  onMoveColumn: (from: number, to: number) => void;
  onMoveItem: (columnId: string, from: number, to: number) => void;
  onMoveLegal: (from: number, to: number) => void;
}

export function FooterList({ draft, pages, openKey, rowRefs, onChange, onOpen, onAddItem, onAddColumn, onDeleteColumn, onMoveColumn, onMoveItem, onMoveLegal }: FooterListProps) {
  const t = useTranslations("footer.list");
  const pageMap = new Map(pages.map((p) => [p.id, p]));
  const section = "border-2 border-black bg-white";
  const head = "flex items-center gap-1 px-3 py-1";
  return (
    <div className="space-y-4">
      {draft.columns.map((column, ci) => (
        <section key={column.id} aria-label={t("columnSection", { name: column.title.en || ci + 1 })} className={section}>
          <div className={head}>
            <ColumnTitle title={column.title} onRename={(title) => onChange({ ...draft, columns: draft.columns.map((c) => (c.id === column.id ? { ...c, title } : c)) })} />
            <button type="button" className={iconBtn} aria-label={t("moveColumnUp", { name: column.title.en || ci + 1 })} disabled={ci === 0} onClick={() => onMoveColumn(ci, ci - 1)}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" className={iconBtn} aria-label={t("moveColumnDown", { name: column.title.en || ci + 1 })} disabled={ci === draft.columns.length - 1} onClick={() => onMoveColumn(ci, ci + 1)}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" className={iconBtn} aria-label={t("deleteColumn", { name: column.title.en || ci + 1 })} onClick={() => onDeleteColumn(column)}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            <Button size="sm" variant="outline" disabled={column.items.length >= FOOTER_MAX_ITEMS} onClick={() => onAddItem({ scope: "column", columnId: column.id })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> {t("addItem")}</Button>
          </div>
          <Rows items={column.items} pages={pageMap} openKey={openKey} rowRefs={rowRefs} onOpen={onOpen}
            refFor={(item) => ({ scope: "column", columnId: column.id, itemId: item.id })} onMove={(from, to) => onMoveItem(column.id, from, to)} />
        </section>
      ))}
      <div>
        <Button variant="secondary" disabled={draft.columns.length >= FOOTER_MAX_COLUMNS} onClick={onAddColumn}><Plus className="h-4 w-4" aria-hidden="true" /> {t("addColumn")}</Button>
      </div>

      <section aria-label={t("bottomRow")} className={section}>
        <div className={head}>
          <h2 className="min-h-8 flex-1 py-1.5 text-[13px] font-medium uppercase tracking-[0.06em]">{t("bottomRow")}</h2>
          <Button size="sm" variant="outline" disabled={draft.legal.length >= FOOTER_MAX_LEGAL} onClick={() => onAddItem({ scope: "legal" })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> {t("addItem")}</Button>
        </div>
        <Rows items={draft.legal} pages={pageMap} openKey={openKey} rowRefs={rowRefs} onOpen={onOpen}
          refFor={(item) => ({ scope: "legal", itemId: item.id })} onMove={onMoveLegal} />
        <div className="flex items-center gap-3 border-t border-[#e5e5e5] px-3 py-1.5">
          <label htmlFor="footer-copyright" className="shrink-0 text-[11px] font-medium uppercase tracking-[0.06em] text-[#4d4d4d]">{t("copyright")}</label>
          <input id="footer-copyright" maxLength={200} className="h-9 min-w-0 flex-1 border-2 border-[#d9d9d9] px-2 text-[13px] focus:border-black focus:outline-none"
            value={draft.copyright.en} onChange={(e) => onChange({ ...draft, copyright: { ...draft.copyright, en: e.target.value } })} />
        </div>
        <details className="border-t border-[#e5e5e5] px-3 py-1.5">
          <summary className="cursor-pointer text-[12px] text-[#106fad]">{t("copyrightTranslations")}</summary>
          <div className="mt-2 space-y-2">
            {([["ru", "RU"], ["kk", "KZ"]] as const).map(([l, code]) => (
              <div key={l} className="flex items-center gap-2">
                <label htmlFor={`footer-copyright-${l}`} className="w-8 text-[11px] font-medium uppercase text-[#4d4d4d]">{code}</label>
                <input id={`footer-copyright-${l}`} maxLength={200} className="h-9 min-w-0 flex-1 border-2 border-[#d9d9d9] px-2 text-[13px] focus:border-black focus:outline-none"
                  value={draft.copyright[l] ?? ""} onChange={(e) => onChange({ ...draft, copyright: { ...draft.copyright, [l]: e.target.value } })} />
              </div>
            ))}
          </div>
        </details>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-[#e5e5e5] px-3 text-[14px]">
          <input type="checkbox" className="h-4 w-4 accent-black" checked={draft.showPayments} onChange={(e) => onChange({ ...draft, showPayments: e.target.checked })} />
          {t("showPayments")}
        </label>
      </section>
    </div>
  );
}
