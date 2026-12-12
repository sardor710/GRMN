"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, Search } from "lucide-react";
import type { PickerRow } from "@/contracts/admin-catalog";
import { Button, StatusBadge } from "@/components/admin/ui";
import { useDebouncedValue } from "@/components/admin/catalog/useDebouncedValue";
import { cn } from "@/lib/utils";
import { EditorDialog } from "./EditorDialog";
import { variantDisplayName } from "./VariantSwitcher";
import { inputClass, newId } from "./shared";
import { formFromPayload, type EditorForm, type RawPayload } from "./editor-state";
import {
  BLOCK_LABELS,
  applyImport,
  findVariant,
  importOverwrites,
  importSourceFromForm,
  linkBlocker,
  type ContentBlock,
  type ImportMode,
} from "./variant-content-state";
import type { ProductEditorState } from "./useProductEditorState";

const BLOCKS: ContentBlock[] = ["overview", "specs", "box"];
type Picked = { kind: "current" } | { kind: "product"; row: PickerRow };
type Loaded = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ready"; key: string; name: string; form: EditorForm };

/**
 * "Import from…": step 1 picks a source (this product or any other product; its main model or one of its variants),
 * step 2 picks the blocks (the current tab's is preselected) and Copy (becomes Custom) or Link (follows the source).
 */
export function ImportContentDialog(props: { open: boolean; onClose: () => void; editor: ProductEditorState; block: ContentBlock; targetId: string | null }) {
  // Mounted only while open, so every opening starts fresh at step 1.
  return props.open ? <ImportBody {...props} /> : null;
}

function ImportBody({ onClose, editor, block, targetId }: { open: boolean; onClose: () => void; editor: ProductEditorState; block: ContentBlock; targetId: string | null }) {
  const open = true;
  const { form, update, productKey } = editor;
  const [step, setStep] = useState<1 | 2>(1);
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query.trim(), 250);
  // The last answer and the search it answers; a different search than the typed one means "loading".
  const [answer, setAnswer] = useState<{ search: string; items: PickerRow[] } | { search: string; message: string } | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [loaded, setLoaded] = useState<Loaded>({ status: "idle" });
  const [sourceVariant, setSourceVariant] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<ContentBlock[]>([block]);
  const [mode, setMode] = useState<ImportMode>("copy");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ limit: "20", status: "all" });
    if (search) params.set("search", search);
    if (productKey) params.set("exclude", productKey);
    fetch(`/api/admin/catalog/picker?${params}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Products could not be loaded (HTTP ${response.status}).`);
        const body = (await response.json()) as { items?: PickerRow[] };
        if (active) setAnswer({ search, items: Array.isArray(body.items) ? body.items : [] });
      })
      .catch((error: unknown) => { if (active) setAnswer({ search, message: error instanceof Error ? error.message : "Products could not be loaded." }); });
    return () => { active = false; };
  }, [search, productKey]);
  const rows = !answer || answer.search !== search ? ({ status: "loading" } as const) : "message" in answer ? ({ status: "error", message: answer.message } as const) : ({ status: "ready", items: answer.items } as const);

  const pick = (next: Picked) => {
    setPicked(next);
    setSourceVariant(null);
    if (next.kind === "current") { setLoaded({ status: "ready", key: productKey ?? "", name: form.name || "This product", form }); return; }
    setLoaded({ status: "loading" });
    fetch(`/api/admin/catalog/products/${encodeURIComponent(next.row.id)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { product?: RawPayload } | null;
        if (!response.ok || !body?.product) throw new Error(`The product could not be loaded (HTTP ${response.status}).`);
        setLoaded({ status: "ready", key: next.row.id, name: next.row.name, form: formFromPayload(body.product, newId) });
      })
      .catch((error: unknown) => setLoaded({ status: "error", message: error instanceof Error ? error.message : "The product could not be loaded." }));
  };

  const source = useMemo(() => (loaded.status === "ready" ? importSourceFromForm(loaded.form, loaded.key, loaded.name, sourceVariant) : null), [loaded, sourceVariant]);
  const sameVariant = picked?.kind === "current" && sourceVariant !== null && sourceVariant === targetId;
  const blocker = source ? (targetId === null ? "The main model can only be copied into, not linked." : linkBlocker(form, targetId, source)) : null;
  const effectiveMode: ImportMode = mode === "link" && blocker ? "copy" : mode;
  const canApply = Boolean(source) && blocks.length > 0 && !sameVariant;
  const overwrites = importOverwrites(form, targetId, blocks);
  const targetName = findVariant(form, targetId) ? variantDisplayName(form.options, findVariant(form, targetId)!) : "the main model";

  const apply = () => {
    if (!source || !canApply) return;
    update((previous) => applyImport(previous, targetId, source, blocks, effectiveMode));
    onClose();
  };
  const toggle = (item: ContentBlock) => setBlocks((previous) => (previous.includes(item) ? previous.filter((value) => value !== item) : [...previous, item]));

  return (
    <EditorDialog
      open={open}
      onClose={onClose}
      wide
      title="Import from…"
      subtitle={`Into ${targetName}. Copy makes the text custom; Link makes it follow the source.`}
      footer={step === 1 ? (
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!source || sameVariant} onClick={() => setStep(2)}>Next</Button>
        </>
      ) : (
        <>
          <Button variant="ghost" className="mr-auto" onClick={() => setStep(1)}><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back</Button>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!canApply} onClick={apply}>{overwrites.length ? "Replace and import" : "Import"}</Button>
        </>
      )}
    >
      {step === 1 ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <h4 className="mb-2 text-[12px] font-bold text-black">1. Product</h4>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#808080]" aria-hidden="true" />
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, SKU or family" aria-label="Search products" className={cn(inputClass, "pl-9")} />
            </div>
            <ul className="max-h-[380px] divide-y divide-[#f0f0f0] overflow-y-auto border border-[#d9d9d9] bg-white" aria-busy={rows.status === "loading"}>
              <li>
                <button type="button" onClick={() => pick({ kind: "current" })} aria-pressed={picked?.kind === "current"} className={cn("flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-[#f7f7f7]", picked?.kind === "current" && "bg-[#f0f0f0]")}>
                  <span className="min-w-0 flex-1 truncate font-medium">This product{form.name ? ` · ${form.name}` : ""}</span>
                </button>
              </li>
              {rows.status === "loading" && <li className="px-3 py-3 text-[13px] text-[#666]">Loading products…</li>}
              {rows.status === "error" && <li role="alert" className="px-3 py-3 text-[13px] text-[#c20f2f]">{rows.message}</li>}
              {rows.status === "ready" && rows.items.length === 0 && <li className="px-3 py-3 text-[13px] text-[#666]">{search ? `No product matches “${search}”.` : "No other products."}</li>}
              {rows.status === "ready" && rows.items.map((row) => (
                <li key={row.id}>
                  <button type="button" onClick={() => pick({ kind: "product", row })} aria-pressed={picked?.kind === "product" && picked.row.id === row.id} className={cn("flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-[#f7f7f7]", picked?.kind === "product" && picked.row.id === row.id && "bg-[#f0f0f0]")}>
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{row.name}</span><span className="block truncate text-[12px] text-[#666]">{[row.family, `${row.variantCount} variant${row.variantCount === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</span></span>
                    {row.status !== "published" && <StatusBadge status={row.status} />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-2 text-[12px] font-bold text-black">2. Main model or variant</h4>
            {loaded.status === "idle" && <p className="border border-dashed border-[#bfbfbf] px-4 py-6 text-[13px] text-[#666]">Pick a product first.</p>}
            {loaded.status === "loading" && <p className="px-1 py-3 text-[13px] text-[#666]" role="status">Loading the product…</p>}
            {loaded.status === "error" && <p role="alert" className="text-[13px] text-[#c20f2f]">{loaded.message}</p>}
            {loaded.status === "ready" && (
              <ul className="max-h-[380px] divide-y divide-[#f0f0f0] overflow-y-auto border border-[#d9d9d9] bg-white">
                <li>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-[13px] hover:bg-[#f7f7f7]">
                    <input type="radio" name="import-source" checked={sourceVariant === null} onChange={() => setSourceVariant(null)} className="accent-black" />
                    <span className="font-medium">Main model (default)</span>
                  </label>
                </li>
                {loaded.form.variants.map((variant) => (
                  <li key={variant.id}>
                    <label className={cn("flex cursor-pointer items-center gap-3 px-3 py-2 text-[13px] hover:bg-[#f7f7f7]", picked?.kind === "current" && variant.id === targetId && "opacity-50")}>
                      <input type="radio" name="import-source" checked={sourceVariant === variant.id} disabled={picked?.kind === "current" && variant.id === targetId} onChange={() => setSourceVariant(variant.id)} className="accent-black" />
                      <span className="min-w-0 flex-1 truncate"><span className="font-medium">{variantDisplayName(loaded.form.options, variant)}</span> <span className="text-[#666]">· {variant.sku}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {sameVariant && <p className="mt-2 text-[12px] text-[#a30d28]">A variant cannot import from itself.</p>}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-[12px] font-bold text-black">What to import</legend>
            <div className="flex flex-wrap gap-4">
              {BLOCKS.map((item) => (
                <label key={item} className="flex items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={blocks.includes(item)} onChange={() => toggle(item)} className="h-4 w-4 accent-black" />
                  {BLOCK_LABELS[item]}{item === block ? " (this tab)" : ""}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-[12px] font-bold text-black">How</legend>
            <div className="space-y-2 text-[13px]">
              <label className="flex items-start gap-2"><input type="radio" name="import-mode" checked={effectiveMode === "copy"} onChange={() => setMode("copy")} className="mt-1 accent-black" /><span><strong>Copy</strong> — a separate, editable copy. It becomes Custom text of {targetName} and stays as it is if the source changes later.</span></label>
              <label className={cn("flex items-start gap-2", blocker && "opacity-60")}><input type="radio" name="import-mode" checked={effectiveMode === "link"} disabled={Boolean(blocker)} onChange={() => setMode("link")} className="mt-1 accent-black" /><span><strong>Link</strong> — follows the source: when its text changes, this one changes too. Read only here until you choose Edit as custom.{blocker && <span className="mt-0.5 block text-[12px] text-[#a30d28]">{blocker}</span>}</span></label>
            </div>
          </fieldset>
          {overwrites.length > 0 && (
            <p role="alert" className="flex items-start gap-2 bg-[#fff8db] px-3 py-2 text-[13px] text-[#5c4300]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>This replaces the existing text of {targetName}: {overwrites.map((item) => BLOCK_LABELS[item]).join(", ")}.</span>
            </p>
          )}
        </div>
      )}
    </EditorDialog>
  );
}
