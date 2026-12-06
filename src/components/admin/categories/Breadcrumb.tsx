"use client";

import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Selection } from "./selection";

export interface Crumb { label: string; selection?: Selection }

/** Where the editor is: "Smartwatches ▸ Products ▸ Running". Earlier steps select that row. */
export function Breadcrumb({ crumbs, onSelect }: { crumbs: Crumb[]; onSelect: (selection: Selection) => void }) {
  const t = useTranslations("categories");
  return (
    <nav aria-label={t("breadcrumb")} className="min-w-0">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[13px] text-[#595959]">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <li key={`${index}-${crumb.label}`} className="flex min-w-0 items-center gap-x-1">
              {index > 0 && <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-[#8c8c8c]" />}
              {last || !crumb.selection
                ? <span aria-current={last ? "location" : undefined} className={last ? "font-medium text-black" : ""}>{crumb.label}</span>
                : <button type="button" onClick={() => crumb.selection && onSelect(crumb.selection)} className="underline-offset-2 hover:text-black hover:underline focus-visible:outline-2 focus-visible:outline-black">{crumb.label}</button>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
