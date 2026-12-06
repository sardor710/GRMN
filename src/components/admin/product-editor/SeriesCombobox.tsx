"use client";

// Owner 2026-12-06 (plan M4): one series per model, typed. Typing filters the series from Categories ▸ Series
// ("marq" → MARQ); a name that does not exist yet can be created from here (it then appears in Categories ▸ Series).
import { useId, useMemo, useRef, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { matchSeries, type SeriesOption } from "@/lib/series-match";
import { categoryApi } from "@/components/admin/categories/category-api";
import { invalidateTaxonomy } from "@/components/admin/catalog/useTaxonomy";
import { cn } from "@/lib/utils";

type Row = { kind: "option"; option: SeriesOption } | { kind: "create"; name: string };

/** `onCreated` reloads the shared category tree so the new series joins `series`. */
export function SeriesCombobox({ id, series: given, value, onChange, onCreated, className }: { id: string; series: readonly SeriesOption[]; value: string; onChange: (key: string | null) => void; onCreated?: () => void; className?: string }) {
  // A series created here shows at once, before the reloaded tree arrives.
  const [created, setCreated] = useState<SeriesOption | null>(null);
  const series = useMemo(() => created && !given.some(option => option.key === created.key) ? [...given, created] : given, [given, created]);
  const selected = series.find(option => option.key === value) ?? null;
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const t = useTranslations("products");
  const [error, setError] = useState<string | null>(null);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const shown = text ?? selected?.name ?? "";
  const { matches, exact } = useMemo(() => matchSeries(text ?? "", series), [text, series]);
  const rows: Row[] = useMemo(() => [
    ...matches.slice(0, 12).map(option => ({ kind: "option" as const, option })),
    ...(text && text.trim() && !exact ? [{ kind: "create" as const, name: text.trim().replace(/\s+/g, " ") }] : []),
  ], [matches, exact, text]);

  const close = () => { setOpen(false); setText(null); setActive(0); };
  const choose = async (row: Row) => {
    setError(null);
    if (row.kind === "option") { onChange(row.option.key); close(); return; }
    setCreating(true);
    try {
      const tree = await categoryApi.load();
      const before = new Set(tree.series.map(node => node.key));
      const next = await categoryApi.create(tree.epoch, { section: "series", name: { en: row.name } });
      const created = next.series.find(node => !before.has(node.key)) ?? next.series.find(node => node.name.en.trim().toLowerCase() === row.name.toLowerCase());
      if (!created) throw new Error(t("series.notFoundAfterSave"));
      invalidateTaxonomy();
      setCreated({ key: created.key, name: created.name.en });
      onChange(created.key);
      onCreated?.();
      close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("series.createFailed"));
    } finally { setCreating(false); }
  };

  return (
    <div className={cn("relative", className)}>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && rows[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={shown}
          placeholder={t("series.placeholder")}
          disabled={creating}
          onFocus={() => setOpen(true)}
          onChange={event => { setText(event.target.value); setOpen(true); setActive(0); setError(null); }}
          onBlur={() => window.setTimeout(close, 150)}
          onKeyDown={event => {
            if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive(index => Math.min(index + 1, Math.max(rows.length - 1, 0))); }
            else if (event.key === "ArrowUp") { event.preventDefault(); setActive(index => Math.max(index - 1, 0)); }
            else if (event.key === "Enter") { event.preventDefault(); const row = exact && text ? { kind: "option" as const, option: exact } : rows[active]; if (row) void choose(row); }
            else if (event.key === "Escape") { close(); }
          }}
          className="h-10 w-full border border-[#bfbfbf] bg-white pl-3 pr-9 text-[14px] text-black placeholder:text-[#8c8c8c] focus:border-black focus:outline-none disabled:opacity-60"
        />
        {creating ? <Loader2 aria-hidden="true" className="absolute right-3 top-3 h-4 w-4 animate-spin text-[#595959]" />
          : selected && text === null && (
            <button type="button" aria-label={t("series.remove")} title={t("series.none")} onClick={() => { onChange(null); inputRef.current?.focus(); }} className="absolute right-2 top-2 grid h-6 w-6 place-items-center text-[#595959] hover:text-black">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
      </div>
      {open && rows.length > 0 && (
        <ul id={listId} role="listbox" aria-label={t("series.list")} className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto border border-black bg-white py-1 shadow-[0_4px_12px_rgba(0,0,0,0.12)]">
          {rows.map((row, index) => (
            <li
              key={row.kind === "option" ? row.option.key : `create:${row.name}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={event => { event.preventDefault(); void choose(row); }}
              onMouseEnter={() => setActive(index)}
              className={cn("flex cursor-pointer items-center gap-2 px-3 py-2 text-[14px]", index === active && "bg-[#f2f2f2]", row.kind === "create" && "border-t border-[#e5e5e5] font-medium")}
            >
              {row.kind === "option" ? <>{row.option.name}{row.option.key === value && <span className="ml-auto text-[12px] text-[#595959]">{t("series.current")}</span>}</>
                : <><Plus className="h-4 w-4" aria-hidden="true" />{t("series.create", { name: row.name })}</>}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-1 text-[12px] text-[#a30d28]">{error}</p>}
    </div>
  );
}
