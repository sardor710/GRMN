"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, StatusBadge } from "@/components/admin/ui";
import { ShareLinkButton } from "@/components/admin/preview/ShareLinkButton";
import type { InfoPageListItem } from "./footer-api";

export const PRESETS: { title: string; slug: string }[] = [
  { title: "NDA / Соглашение о неразглашении", slug: "nda" },
  { title: "Terms of use", slug: "terms-of-use" },
  { title: "Public offer (Публичная оферта)", slug: "public-offer" },
  { title: "Warranty", slug: "warranty" },
  { title: "About company", slug: "about-company" },
  { title: "Delivery", slug: "delivery" },
  { title: "Privacy policy", slug: "privacy-policy" },
];

interface PagesTableProps {
  pages: InfoPageListItem[];
  onNew: (preset?: { title: string; slug: string }) => void;
  onEdit: (id: string) => void;
  onDelete: (page: InfoPageListItem) => void;
}

export function PagesTable({ pages, onNew, onEdit, onDelete }: PagesTableProps) {
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [menu]);
  const presets = PRESETS.filter((p) => !pages.some((x) => x.slug === p.slug));
  const th = "px-3 py-2 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-[#4d4d4d]";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => onNew()}><Plus className="h-4 w-4" aria-hidden="true" /> New page</Button>
        {presets.length > 0 && (
          <div ref={box} className="relative">
            <Button variant="outline" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>Create from template <ChevronDown className="h-4 w-4" aria-hidden="true" /></Button>
            {menu && (
              <ul role="menu" className="absolute left-0 top-full z-30 mt-1 min-w-[18rem] border-2 border-black bg-white">
                {presets.map((p) => (
                  <li key={p.slug} role="none">
                    <button type="button" role="menuitem" onClick={() => { setMenu(false); onNew(p); }} className="block min-h-11 w-full px-3 text-left text-[14px] hover:bg-[#f2f2f2] focus-visible:bg-[#f2f2f2]">{p.title}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {pages.length === 0 ? <p className="text-[14px] text-[#595959]">No pages yet.</p> : (
        <div className="overflow-x-auto border-2 border-black bg-white">
          <table className="w-full min-w-[640px] border-collapse text-[14px]">
            <thead><tr className="border-b border-[#d9d9d9]"><th scope="col" className={th}>Title</th><th scope="col" className={th}>URL</th><th scope="col" className={th}>Status</th><th scope="col" className={`${th} text-right`}>Actions</th></tr></thead>
            <tbody>
              {pages.map((p) => (
                <tr key={p.id} className="border-t border-[#e5e5e5]">
                  <td className="px-3 py-2 font-medium">{p.title}{p.inFooter ? <span className="ml-2 text-[12px] font-normal text-[#6b6b6b]">in footer ({p.inFooter})</span> : null}</td>
                  <td className="px-3 py-2 text-[#595959]">{p.system ? <>/{p.slug} <span className="ml-1 border border-[#8c8c8c] px-1.5 py-0.5 text-[10px] uppercase tracking-[0.06em]" title="A page of the store itself. Draft shows the original text; publish your version to replace it.">Built-in</span></> : <>/info/{p.slug}</>}</td>
                  <td className="px-3 py-2"><StatusBadge status={p.status} />{p.system && <span className="ml-2 text-[12px] text-[#6b6b6b]">{p.status === "published" && p.version > 1 ? "your text is live" : "original text is live"}</span>}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => onEdit(p.id)}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit</Button>
                      <ShareLinkButton kind="page" id={p.id} status={p.status} />
                      {!p.system && <Button size="sm" variant="outline" aria-label={`Delete ${p.title}`} onClick={() => onDelete(p)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete</Button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
