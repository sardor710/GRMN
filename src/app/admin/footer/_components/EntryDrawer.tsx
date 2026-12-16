"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Pencil, Trash2, X } from "lucide-react";
import { Button, useStatusLabel } from "@/components/admin/ui";
import { translateName } from "@/components/admin/categories/category-api";
import type { FooterItem, FooterText, InfoPageListItem } from "./footer-api";
import { builtinSlugOf } from "./footer-helpers";

const field = "h-10 w-full border-2 border-[#d9d9d9] bg-white px-3 text-[14px] text-black focus:border-black focus:outline-none";
const caption = "mb-1 block text-[11px] font-medium uppercase tracking-[0.06em] text-[#4d4d4d]";
const KINDS = ["link", "page", "text"] as const;

export interface EntryDrawerProps {
  item: FooterItem;
  pages: InfoPageListItem[];
  onChange: (next: FooterItem) => void;
  onDelete: () => void;
  /** Called by Done and Escape. */
  onClose: () => void;
  onNewPage: () => void;
  onEditPage: (pageId: string) => void;
}

/** Right-hand drawer (bottom sheet on phones) for ONE footer entry. Edits apply to the draft immediately. */
export function EntryDrawer({ item, pages, onChange, onDelete, onClose, onNewPage, onEditPage }: EntryDrawerProps) {
  const t = useTranslations("footer.drawer");
  const statusLabel = useStatusLabel();
  const labelRef = useRef<HTMLInputElement>(null);
  const [showError, setShowError] = useState(false);
  const [note, setNote] = useState("");
  const [translating, setTranslating] = useState(false);
  useEffect(() => { labelRef.current?.focus(); }, []);

  const label = item.label;
  const setLabel = (next: FooterText) => onChange({ ...item, label: next });
  const missing = !label.en.trim();
  const slug = builtinSlugOf(item);
  const builtinPage = slug ? pages.find((p) => p.slug === slug) : undefined;
  const linked = item.type === "page" ? pages.find((p) => p.id === item.pageId) : undefined;

  const done = () => { if (missing) { setShowError(true); labelRef.current?.focus(); return; } onClose(); };
  const setKind = (type: FooterItem["type"]) => {
    if (item.type === type) return;
    onChange(type === "link" ? { id: item.id, type, label, href: "/" } : type === "page" ? { id: item.id, type, label, pageId: "" } : { id: item.id, type, label });
  };
  const fill = async () => {
    if (missing) return;
    setTranslating(true); setNote("");
    try { const t = await translateName(label.en); setLabel({ ...label, ru: label.ru || t.ru, kk: label.kk || t.kk }); }
    catch { setNote(t("translateUnavailable")); }
    finally { setTranslating(false); }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog" aria-modal="true" aria-label={t("ariaLabel")}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[88vh] flex-col border-t-2 border-black bg-white sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[420px] sm:border-l-2 sm:border-t-0"
      >
        <div className="flex items-center justify-between border-b border-[#d9d9d9] px-4 py-3">
          <h2 className="text-[13px] font-medium uppercase tracking-[0.06em]">{t("title")}</h2>
          <button type="button" aria-label={t("close")} onClick={onClose} className="p-2 text-[#4d4d4d] hover:text-black"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>

        <div className="space-y-5 overflow-y-auto p-4">
          <div>
            <label htmlFor="entry-label" className={caption}>{t("label")}</label>
            <input id="entry-label" ref={labelRef} className={field} maxLength={120} value={label.en} aria-invalid={showError && missing} aria-describedby={showError && missing ? "entry-label-err" : undefined}
              onChange={(e) => setLabel({ ...label, en: e.target.value })} />
            {showError && missing && <p id="entry-label-err" role="alert" className="mt-1 text-[12px] text-[#a30d28]">{t("labelRequired")}</p>}
            <details className="mt-2">
              <summary className="cursor-pointer text-[12px] text-[#106fad]">{t("translations")}</summary>
              <div className="mt-2 space-y-2">
                {([["ru", "RU"], ["kk", "KZ"]] as const).map(([l, code]) => (
                  <div key={l} className="flex items-center gap-2">
                    <label htmlFor={`entry-${l}`} className="w-8 text-[11px] font-medium uppercase text-[#4d4d4d]">{code}</label>
                    <input id={`entry-${l}`} className="h-9 w-full border-2 border-[#d9d9d9] px-2 text-[13px] focus:border-black focus:outline-none" maxLength={120} value={label[l] ?? ""} onChange={(e) => setLabel({ ...label, [l]: e.target.value })} />
                  </div>
                ))}
                <Button size="sm" variant="outline" disabled={missing || translating} onClick={() => void fill()}>
                  {translating && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} {t("fill")}
                </Button>
              </div>
            </details>
          </div>

          <fieldset>
            <legend className={caption}>{t("opens")}</legend>
            <div className="grid grid-cols-3 border-2 border-black">
              {KINDS.map((type) => (
                <button key={type} type="button" aria-pressed={item.type === type} onClick={() => setKind(type)}
                  className={`h-11 text-[12px] font-medium uppercase tracking-[0.06em] ${item.type === type ? "bg-black text-white" : "bg-white hover:bg-[#f2f2f2]"}`}>{t(`kind.${type}`)}</button>
              ))}
            </div>
          </fieldset>

          {item.type === "link" && (
            <div>
              <label htmlFor="entry-href" className={caption}>{t("address")}</label>
              <input id="entry-href" className={field} placeholder={t("addressPlaceholder")} value={item.href} onChange={(e) => onChange({ ...item, href: e.target.value })} />
              <p className="mt-1 text-[12px] text-[#595959]">{t("addressHint")}</p>
            </div>
          )}
          {item.type === "text" && <p className="text-[13px] text-[#595959]">{t("textHint")}</p>}
          {item.type === "page" && (
            <div className="space-y-2">
              <label htmlFor="entry-page" className={caption}>{t("page")}</label>
              <select id="entry-page" className={field} value={item.pageId} onChange={(e) => { if (e.target.value === "__new") onNewPage(); else onChange({ ...item, pageId: e.target.value }); }}>
                <option value="">{t("choosePage")}</option>
                {pages.map((p) => <option key={p.id} value={p.id}>{p.title}{p.status !== "published" ? ` (${statusLabel(p.status)})` : ""}</option>)}
                <option value="__new">{t("createPage")}</option>
              </select>
              {item.pageId && <Button size="sm" variant="outline" onClick={() => onEditPage(item.pageId)}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> {t("editPageContent")}</Button>}
              {linked && linked.status !== "published" && <p role="status" className="text-[12px] text-[#a36b00]">{t("pageNotPublished", { status: statusLabel(linked.status).toLowerCase() })}</p>}
            </div>
          )}

          {slug && (
            <div className="border border-[#d9d9d9] bg-[#f7f7f7] p-3">
              <Button size="sm" variant="secondary" disabled={!builtinPage} onClick={() => builtinPage && onEditPage(builtinPage.id)}>{t("editPageText")}</Button>
              <p className="mt-2 text-[12px] text-[#595959]">{builtinPage ? t("editPageTextHint") : t("pageListLoading")}</p>
            </div>
          )}
          {note && <p role="alert" className="text-[12px] text-[#a30d28]">{note}</p>}
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#d9d9d9] px-4 py-3">
          <Button variant="outline" onClick={onDelete}><Trash2 className="h-4 w-4" aria-hidden="true" /> {t("delete")}</Button>
          <Button variant="primary" onClick={done}>{t("done")}</Button>
        </div>
      </div>
    </>
  );
}
