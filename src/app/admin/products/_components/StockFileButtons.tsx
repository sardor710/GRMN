"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { controlRadius } from "@/components/admin/ui/shape";
import { cn } from "@/lib/utils";

// Owner 2026-12-05: the stock file controls in the Products header are two icons. Download opens a small menu
// (current stock or an empty template, Excel or CSV); Upload opens the guided stock file window.
export const STOCK_FILE_ENDPOINT = "/api/admin/inventory/stock-file";

export const STOCK_DOWNLOADS = [
  { label: "Current stock", hint: "every SKU with its qty now", template: false },
  { label: "Empty template", hint: "sku and qty columns only", template: true },
] as const;
export const stockDownloadHref = (format: "xlsx" | "csv", template: boolean) => `${STOCK_FILE_ENDPOINT}?format=${format}${template ? "&template=1" : ""}`;

export function StockFileButtons({ onUpload }: { onUpload: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  return (
    <div className="flex items-center gap-2">
      <div ref={box} className="relative">
        <Button ref={trigger} variant="outline" size="icon" aria-label="Download stock file" title="Download stock file (Excel or CSV)" aria-expanded={open} aria-controls="stock-download-options" onClick={() => setOpen(value => !value)}>
          <Download className="h-4 w-4" aria-hidden="true" />
        </Button>
        {open && (
          <div id="stock-download-options" role="group" aria-label="Download stock file" className={cn("absolute right-0 top-full z-30 mt-1 w-72 border border-black bg-white p-1 shadow-lg", controlRadius)}>
            {STOCK_DOWNLOADS.map(item => (
              <div key={item.label} className="flex items-center gap-2 px-2 py-2">
                <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-black">{item.label}</p>
                  <p className="text-[12px] text-[#666]">{item.hint}</p>
                </div>
                {(["xlsx", "csv"] as const).map(format => (
                  <a key={format} aria-label={`${item.label}, ${format === "xlsx" ? "Excel" : "CSV"}`} href={stockDownloadHref(format, item.template)} download onClick={() => setOpen(false)}
                    className="border border-[#d9d9d9] px-2 py-1 text-[12px] font-medium uppercase hover:border-black">
                    {format === "xlsx" ? "Excel" : "CSV"}
                  </a>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <Button variant="outline" size="icon" aria-label="Upload stock file" title="Upload stock file: change qty for many SKUs" onClick={onUpload}>
        <Upload className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
