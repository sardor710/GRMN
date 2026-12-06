"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { PreviewModel } from "./menu-preview";

// Owner 2026-12-06 (M6): what customers see when they open this top item — the menu bar, then the dropdown with
// its headings as columns, the links under them and the promo pictures on the right. The entry being edited is
// outlined; faded entries are not shown to customers (hidden, or a heading with no visible links).

const outline = "outline-2 outline-offset-2 outline-black";

/** Keeps the outlined entry visible inside the preview's scroll box (≥1024 px the preview scrolls on its own). */
function useKeepInView(selectedId: string | null) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = selectedId ? root.current?.querySelector<HTMLElement>(`[data-preview="${CSS.escape(selectedId)}"]`) : null;
    const box = root.current?.closest<HTMLElement>("[data-preview-scroll]");
    if (!element || !box || box.scrollHeight <= box.clientHeight) return;
    const area = box.getBoundingClientRect(), spot = element.getBoundingClientRect();
    if (spot.top < area.top || spot.bottom > area.bottom) box.scrollTop += spot.top - area.top - area.height / 3;
  }, [selectedId]);
  return root;
}

export function MenuPreview({ items, activeKey, model }: { items: { key: string; name: string; hidden: boolean }[]; activeKey: string; model: PreviewModel }) {
  const selectedId = model.columns.flat().flatMap(group => [group, ...group.links]).find(entry => entry.selected)?.id ?? model.promos.find(promo => promo.selected)?.id ?? null;
  const root = useKeepInView(selectedId);
  const t = useTranslations("categories.menuPreview");
  return (
    <div ref={root} data-menu-preview className="min-w-0">
      <div className="flex min-w-0 overflow-x-auto bg-black px-2 text-white" aria-hidden>
        {items.map(entry => {
          const active = entry.key === activeKey;
          const name = active ? model.title : entry.name;
          const off = active ? model.titleOff : entry.hidden;
          return (
            <span key={entry.key} className={cn("shrink-0 whitespace-nowrap px-3 py-2.5 text-[12px] font-medium uppercase tracking-[0.04em]", active && "bg-white text-black", off && "line-through opacity-50", active && model.titleSelected && "outline-2 -outline-offset-2 outline-[#106fad]")}>
              {name}{active ? " ▾" : ""}
            </span>
          );
        })}
      </div>
      <div className="flex min-w-0 flex-col gap-6 border border-t-0 border-[#d9d9d9] bg-white p-4 @md:p-5 @2xl:flex-row">
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-x-6 gap-y-5 @md:grid-cols-3">
          {model.columns.length === 0 && <p className="text-[13px] text-[#595959] @md:col-span-3">{t("noColumns")}</p>}
          {model.columns.map((column, index) => (
            <div key={index} className="min-w-0 space-y-4">
              {column.map(group => (
                <div key={group.id} data-preview={group.id} className={cn("min-w-0", group.off && "opacity-40")}>
                  <p className={cn("mb-1.5 min-h-[18px] text-[12px] font-medium uppercase tracking-[0.06em] text-black", group.selected && outline)}>
                    {group.heading || (group.selected ? <span className="font-normal normal-case tracking-normal text-[#8c8c8c]">{t("noHeading")}</span> : "")}
                  </p>
                  <ul className="space-y-1">
                    {group.links.map(link => (
                      <li key={link.id} data-preview={link.id} className={cn("break-words text-[14px] leading-[18px] text-black", link.off && "text-[#8c8c8c] line-through", link.selected && outline)}>{link.label}</li>
                    ))}
                    {group.links.length === 0 && <li className="text-[12px] text-[#8c8c8c]">{t("noLinks")}</li>}
                  </ul>
                </div>
              ))}
            </div>
          ))}
        </div>
        {model.promos.length > 0 && (
          <div className="grid min-w-0 grid-cols-2 gap-3 @2xl:w-56 @2xl:grid-cols-1">
            {model.promos.map(promo => (
              <div key={promo.id} data-preview={promo.id} className={cn("min-w-0", promo.off && "opacity-40", promo.selected && outline)}>
                {promo.image
                  // eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded or linked picture
                  ? <img src={promo.image} alt="" className="aspect-8/7 w-full border border-[#e5e5e5] object-cover" />
                  : <div className="flex aspect-8/7 w-full items-center justify-center border border-dashed border-[#d9d9d9] text-[12px] text-[#8c8c8c]">{t("noPicture")}</div>}
                <p className="mt-1 truncate text-[13px] font-medium text-black">{promo.title || t("untitled")}</p>
                {promo.copy && <p className="truncate text-[12px] text-[#595959]">{promo.copy}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Accessories and Series: the list in the order customers and the product editor see it, the edited row outlined. */
export function ListPreview({ caption, entries }: { caption: string; entries: { id: string; label: string; off?: boolean; selected: boolean }[] }) {
  const t = useTranslations("categories.menuPreview");
  return (
    <div data-list-preview className="border border-[#d9d9d9] bg-white p-4">
      <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-[#595959]">{caption}</p>
      {entries.length === 0 ? <p className="mt-2 text-[13px] text-[#8c8c8c]">{t("nothing")}</p> : (
        <ul className="mt-3 flex flex-wrap gap-2">
          {entries.map(entry => (
            <li key={entry.id} className={cn("border border-[#d9d9d9] px-2.5 py-1 text-[13px] text-black", entry.off && "text-[#8c8c8c] line-through", entry.selected && "border-black outline-2 outline-offset-1 outline-black")}>{entry.label}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
