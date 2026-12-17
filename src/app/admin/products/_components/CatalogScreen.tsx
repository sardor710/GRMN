"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Archive, ChevronRight, Package, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { CatalogStockState, ProductListRow, SkuRow } from "@/contracts/admin-catalog";
import { useCatalogList } from "@/hooks/useCatalogList";
import { AdminDeleteError, archiveAdminRecord, deleteCatalogVariant, deleteProductPermanently } from "@/lib/admin-collection";
import { Button, Select, StatusBadge, useStatusLabel } from "@/components/admin/ui";
import { controlRadius } from "@/components/admin/ui/shape";
import { CategoryFilter } from "@/components/admin/catalog/CategoryFilter";
import { QuickEditDrawer } from "@/components/admin/catalog/QuickEditDrawer";
import { Thumb } from "@/components/admin/catalog/Thumb";
import { useDebouncedValue } from "@/components/admin/catalog/useDebouncedValue";
import { usePersistentChoice } from "@/components/admin/catalog/usePersistentChoice";
import { ProductEditor, type EditorTab } from "@/components/admin/product-editor";
import { useAdminFormat, type AdminFormat } from "@/lib/admin/format";
import { cn } from "@/lib/utils";
import { StockFileDialog } from "./StockFileDialog";
import { StockFileButtons } from "./StockFileButtons";
import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";

// Products admin (plan M3.4): Grouped (one row per product, variants on demand) or All SKUs (one row per
// variant) over the slim, keyset-paged admin catalog API; filters; SKU quick-edit drawer; full editor sheet.
type View = "products" | "skus";
type StatusFilter = "" | "published" | "draft" | "archived" | "all";
const LOW_STOCK = 5;
const PAGE_SIZE = 50;

const stockState = (available: number): CatalogStockState => (available <= 0 ? "out" : available <= LOW_STOCK ? "low" : "in");
const priceText = (fmt: AdminFormat, min: number | null, max: number | null) => (min === null ? "—" : max !== null && max !== min ? `${fmt.kzt(min)} – ${fmt.kzt(max)}` : fmt.kzt(min));

/** Translator, formatters and status labels the table helpers (plain render functions) need. */
type CatalogT = ReturnType<typeof useTranslations>;
interface Ui { t: CatalogT; fmt: AdminFormat; statusLabel: (status: string) => string }

type EditorTarget = { key: string | null; tab?: EditorTab; focusSku?: string };

export default function CatalogScreen() {
  const t = useTranslations("products.catalog");
  const errorText = useAdminErrorText();
  const tf = useTranslations("products.fields");
  const tStatus = useTranslations("common.status");
  const fmt = useAdminFormat();
  const statusLabel = useStatusLabel();
  const ui: Ui = { t, fmt, statusLabel };
  const [view, setView] = usePersistentChoice<View>("garmin-admin.products.view", ["products", "skus"], "products");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim(), 250);
  const [status, setStatus] = useState<StatusFilter>("");
  const [category, setCategory] = useState("");
  const [family, setFamily] = useState("");
  const [stock, setStock] = useState<"" | CatalogStockState>("");
  const filters = useMemo(
    () => ({ limit: PAGE_SIZE, search: debouncedSearch || undefined, status: status || undefined, category: category || undefined, family: family || undefined, stock: stock || undefined }),
    [debouncedSearch, status, category, family, stock],
  );
  // Only the visible view fetches; the other starts when it is switched to.
  const grouped = useCatalogList("products", filters, { enabled: view === "products" });
  const skus = useCatalogList("skus", filters, { enabled: view === "skus" });
  const list = view === "products" ? grouped : skus;

  // There is no families endpoint: the family filter offers every family seen in loaded product rows.
  const [families, setFamilies] = useState<string[]>([]);
  const unseen = [...new Set(grouped.items.map((row) => row.family).filter((name): name is string => Boolean(name) && !families.includes(name as string)))];
  if (unseen.length) setFamilies([...families, ...unseen].sort((a, b) => a.localeCompare(b)));
  const familyOptions = family && !families.includes(family) ? [family, ...families] : families;

  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [drawer, setDrawer] = useState<SkuRow | null>(null);
  const [expanded, setExpanded] = useState<Record<string, { status: "loading" } | { status: "error"; message: string } | { status: "ready"; rows: SkuRow[] }>>({});
  const [actionError, setActionError] = useState("");
  // F1 stock file dialog; `id` remounts it so every opening starts clean.
  const [stockFile, setStockFile] = useState<{ id: number } | null>(null);
  const openStockFile = () => setStockFile((previous) => ({ id: (previous?.id ?? 0) + 1 }));

  const filtersActive = Boolean(debouncedSearch || status || category || family || stock);
  const clearFilters = () => { setSearch(""); setStatus(""); setCategory(""); setFamily(""); setStock(""); };

  const reloadAll = () => { setExpanded({}); grouped.reload(); skus.reload(); };

  const loadVariants = async (productId: string) => {
    try {
      const response = await fetch(`/api/admin/catalog/products/${encodeURIComponent(productId)}/variants`, { cache: "no-store" });
      if (!response.ok) throw new Error(t("variantsHttp", { status: response.status }));
      const body = (await response.json()) as { variants?: SkuRow[] };
      setExpanded((previous) => ({ ...previous, [productId]: { status: "ready", rows: body.variants ?? [] } }));
    } catch (error) {
      setExpanded((previous) => ({ ...previous, [productId]: { status: "error", message: errorText(error, t("variantsFailed")) } }));
    }
  };
  const toggleExpand = async (row: ProductListRow) => {
    if (expanded[row.id]) {
      setExpanded((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== row.id)));
      return;
    }
    setExpanded((previous) => ({ ...previous, [row.id]: { status: "loading" } }));
    await loadVariants(row.id);
  };
  // After a SKU changes or goes, its product stays expanded and every sibling row gets the new product version.
  const refreshProductRows = async (productId: string) => {
    grouped.reload();
    skus.reload();
    if (expanded[productId]) await loadVariants(productId);
  };

  const archiveRow = async (row: ProductListRow) => {
    setActionError("");
    try { await archiveAdminRecord(fetch, "products", { id: row.id, version: row.version }); reloadAll(); }
    catch (error) { setActionError(errorText(error, t("archiveFailed"))); }
  };
  const archive = async (row: ProductListRow) => {
    if (!window.confirm(t("confirmArchive", { name: row.name }))) return;
    await archiveRow(row);
  };

  // Owner 2026-11-22 (admin bin): permanent delete of a never-ordered product or SKU. A stale list reloads; a product
  // the server refuses (orders or checkout history) can be archived instead.
  const staleDelete = (error: unknown) => {
    if (!(error instanceof AdminDeleteError) || error.code !== "VERSION_CONFLICT") return false;
    setActionError(t("stale"));
    reloadAll();
    return true;
  };
  // A refusal without a server message (code UNKNOWN) carries the client's English default: show the translated line.
  const deleteErrorText = (error: unknown) => error instanceof AdminDeleteError && error.code === "UNKNOWN" ? t("deleteFailed") : errorText(error, t("deleteFailed"));
  const deleteProduct = async (row: ProductListRow) => {
    if (!window.confirm(t("confirmDelete", { name: row.name }))) return;
    setActionError("");
    try { await deleteProductPermanently(fetch, { id: row.id, version: row.version }); reloadAll(); }
    catch (error) {
      if (staleDelete(error)) return;
      if (error instanceof AdminDeleteError && error.code === "CONFLICT" && error.message.includes("archive it instead") && row.status !== "archived") {
        if (window.confirm(t("confirmArchiveInstead", { message: error.message, name: row.name }))) await archiveRow(row);
        return;
      }
      setActionError(deleteErrorText(error));
    }
  };
  const deleteSku = async (row: SkuRow) => {
    if (!window.confirm(t("confirmDeleteSku", { sku: row.sku }))) return;
    setActionError("");
    try { await deleteCatalogVariant(fetch, { variantId: row.variantId, productVersion: row.productVersion }); await refreshProductRows(row.productId); }
    catch (error) { if (!staleDelete(error)) setActionError(deleteErrorText(error)); }
  };

  const onDrawerSaved = (variant: SkuRow) => {
    setDrawer(null);
    void refreshProductRows(variant.productId);
  };

  const filtered = filtersActive ? "Filtered" : "";
  const countLabel = list.loading ? t("loading") : t(view === "products" ? `countProducts${filtered}` : `countSkus${filtered}`, { count: list.total });

  return (
    <div className="space-y-5 font-sans text-black">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="g-heading text-[32px] uppercase leading-none tracking-[0.02em]">{t("title")}</h1>
          <p className="mt-1.5 text-[14px] text-[#666]" aria-live="polite">{countLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t("viewGroup")} className="inline-flex">
            {(["products", "skus"] as const).map((option, index) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => setView(option)}
                className={cn(
                  "h-10 border px-4 text-[13px] font-medium uppercase tracking-[0.04em] transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black",
                  controlRadius,
                  index > 0 && "-ml-px",
                  view === option ? "z-[1] border-black bg-black text-white" : "border-[#d9d9d9] bg-white text-black hover:border-black",
                )}
              >
                {option === "products" ? t("viewGrouped") : t("viewSkus")}
              </button>
            ))}
          </div>
          {/* Stock file (owner 2026-12-05): download menu + guided upload, icons only. */}
          <StockFileButtons onUpload={() => openStockFile()} />
          <Button variant="primary" onClick={() => setEditor({ key: null })}>
            <Plus className="h-4 w-4" aria-hidden="true" /> {t("addProduct")}
          </Button>
        </div>
      </header>

      {/* Filters */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.6fr)_repeat(4,minmax(140px,1fr))_auto]">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#808080]" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={view === "products" ? t("searchProductsPlaceholder") : t("searchSkusPlaceholder")}
            aria-label={t("searchLabel")}
            className={cn("h-10 w-full border border-[#d9d9d9] bg-white pl-9 pr-3 text-[13px] placeholder:text-[#8c8c8c] hover:border-[#737373] focus:border-black focus:outline-none", controlRadius)}
          />
        </div>
        <Select aria-label={tf("status")} value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
          <option value="">{t("notArchived")}</option>
          <option value="published">{tStatus("published")}</option>
          <option value="draft">{tStatus("draft")}</option>
          <option value="archived">{tStatus("archived")}</option>
          <option value="all">{t("allStatuses")}</option>
        </Select>
        <CategoryFilter value={category} onChange={setCategory} />
        <Select aria-label={t("family")} value={family} onChange={(event) => setFamily(event.target.value)}>
          <option value="">{t("allFamilies")}</option>
          {familyOptions.map((name) => <option key={name} value={name}>{name}</option>)}
        </Select>
        <Select aria-label={tf("stock")} value={stock} onChange={(event) => setStock(event.target.value as "" | CatalogStockState)}>
          <option value="">{t("anyStock")}</option>
          <option value="in">{tStatus("in")}</option>
          <option value="low">{t("lowStockRange", { max: LOW_STOCK })}</option>
          <option value="out">{tStatus("out")}</option>
        </Select>
        {filtersActive ? (
          <Button variant="ghost" onClick={clearFilters} className="justify-self-start"><X className="h-3.5 w-3.5" aria-hidden="true" /> {t("clear")}</Button>
        ) : <span className="hidden lg:block" />}
      </div>

      {actionError && <p role="alert" className="border border-[#c20f2f] bg-[#fdf2f4] px-3 py-2 text-[13px] text-[#8a0b21]">{actionError}</p>}

      <div className="overflow-hidden border border-[#d9d9d9] bg-white">
        {list.error ? (
          <div role="alert" className="flex flex-col items-start gap-3 px-5 py-10 sm:items-center sm:text-center">
            <p className="flex items-center gap-2 font-bold text-[#a30d28]"><AlertTriangle className="h-4 w-4" aria-hidden="true" /> {list.error}</p>
            <Button variant="secondary" size="sm" onClick={list.reload}>{t("tryAgain")}</Button>
          </div>
        ) : !list.loading && list.items.length === 0 ? (
          <div className="flex flex-col items-start gap-3 px-5 py-14 sm:items-center sm:text-center">
            <Package className="h-8 w-8 text-[#bfbfbf]" aria-hidden="true" />
            <p className="text-[15px] font-medium">{filtersActive ? t("noMatches") : t("empty")}</p>
            {filtersActive ? <Button variant="secondary" size="sm" onClick={clearFilters}>{t("clearFilters")}</Button> : <Button variant="primary" size="sm" onClick={() => setEditor({ key: null })}>{t("addFirst")}</Button>}
          </div>
        ) : view === "products" ? (
          <GroupedTable
            ui={ui}
            rows={grouped.items}
            loading={grouped.loading}
            expanded={expanded}
            onToggle={toggleExpand}
            onEdit={(row) => setEditor({ key: row.id })}
            onArchive={archive}
            onDelete={deleteProduct}
            onSku={setDrawer}
            onDeleteSku={deleteSku}
          />
        ) : (
          <SkuTable ui={ui} rows={skus.items} loading={skus.loading} onSku={setDrawer} onDeleteSku={deleteSku} />
        )}
      </div>

      {(list.hasPrevious || list.hasNext) && (
        <nav aria-label={t("pages")} className="flex items-center justify-between gap-3 text-[13px]">
          <Button variant="outline" size="sm" disabled={list.loading || !list.hasPrevious} onClick={list.previous}>{t("previous")}</Button>
          <span className="text-[#666]">{list.total ? t("pageOf", { page: list.pageNumber, pages: Math.max(1, Math.ceil(list.total / PAGE_SIZE)) }) : t("page", { page: list.pageNumber })}</span>
          <Button variant="outline" size="sm" disabled={list.loading || !list.hasNext} onClick={list.next}>{t("next")}</Button>
        </nav>
      )}

      {drawer && (
        <QuickEditDrawer
          key={drawer.variantId}
          row={drawer}
          onClose={() => setDrawer(null)}
          onSaved={onDrawerSaved}
          onOpenEditor={(row) => { setDrawer(null); setEditor({ key: row.productId, tab: "variants", focusSku: row.sku }); }}
        />
      )}
      {editor && (
        <ProductEditor
          key={editor.key ?? "new"}
          productKey={editor.key}
          initialTab={editor.tab}
          focusSku={editor.focusSku}
          onClose={() => setEditor(null)}
          onSaved={reloadAll}
          onOpenProduct={(key, tab) => setEditor({ key, tab })}
        />
      )}
      {stockFile && <StockFileDialog key={stockFile.id} onClose={() => setStockFile(null)} onApplied={reloadAll} />}
    </div>
  );
}

function StockCell({ ui, available, onHand, compact = false }: { ui: Ui; available: number; onHand?: number; compact?: boolean }) {
  const state = stockState(available);
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className="tabular-nums">{ui.fmt.number(available)}</span>
      {!compact && onHand !== undefined && onHand !== available && <span className="text-[12px] text-[#8c8c8c]">{ui.t("stockOf", { onHand })}</span>}
      {state !== "in" && <StatusBadge status={state} />}
    </span>
  );
}

const th = "px-3 py-2.5 text-left text-[12px] font-bold uppercase tracking-[0.04em] text-[#333]";
const td = "px-3 py-3 align-middle";

// Owner 2026-12-06 (A5): Grouped and All SKUs show the same columns, defined once here. `show` is the responsive
// visibility shared by the header cell and every body cell of that column, so the two views can never drift apart.
type ColumnKey = "expand" | "product" | "category" | "variants" | "stock" | "price" | "status" | "updated" | "actions";
// Header labels: products.catalog.columns.<key>.
const COLUMNS: readonly { key: ColumnKey; srOnly?: boolean; show: string; head?: string; cell?: string }[] = [
  { key: "expand", srOnly: true, show: "", head: "w-10", cell: "pr-0" },
  { key: "product", show: "", cell: "min-w-[220px]" },
  { key: "category", show: "hidden xl:table-cell" },
  { key: "variants", show: "hidden md:table-cell" },
  { key: "stock", show: "" },
  { key: "price", show: "hidden md:table-cell", cell: "whitespace-nowrap tabular-nums" },
  { key: "status", show: "hidden sm:table-cell" },
  { key: "updated", show: "hidden lg:table-cell", cell: "whitespace-nowrap text-[#666]" },
  { key: "actions", srOnly: true, show: "", head: "text-right", cell: "whitespace-nowrap text-right" },
];
const COLUMN_COUNT = COLUMNS.length;
const column = (key: ColumnKey) => COLUMNS.find((entry) => entry.key === key)!;
const cellClass = (key: ColumnKey, extra?: string) => cn(td, column(key).show, column(key).cell, extra);
const none = <span className="text-[#a6a6a6]">—</span>;

function SkeletonRows({ rows = 8 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <tr key={i} className="border-t border-[#f0f0f0]">
          <td className={td} colSpan={COLUMN_COUNT}>
            <div className="flex items-center gap-3"><span className="h-12 w-12 animate-pulse bg-[#efefef]" /><span className="h-3 w-1/3 animate-pulse bg-[#efefef]" /><span className="ml-auto h-3 w-20 animate-pulse bg-[#efefef]" /></div>
          </td>
        </tr>
      ))}
    </>
  );
}

/** One table frame for both views: same header cells, same responsive classes. */
function CatalogTable({ ui, children }: { ui: Ui; children: ReactNode }) {
  return (
    // `relative` keeps the sr-only (absolute) header labels inside the scroll box, so they cannot widen the page.
    <div className="relative overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead className="bg-[#f7f7f7]">
          <tr>
            {COLUMNS.map((entry) => (
              <th key={entry.key} className={cn(th, entry.show, entry.head)}>
                {entry.srOnly ? <span className="sr-only">{ui.t(`columns.${entry.key}`)}</span> : ui.t(`columns.${entry.key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Icon-only row action; it never lets the click reach a clickable row behind it. */
function IconAction({ label, onClick, icon: Icon, className }: { label: string; onClick: () => void; icon: typeof Trash2; className?: string }) {
  return (
    <Button size="sm" variant="ghost" aria-label={label} title={label} className={cn("px-2", className)}
      onClick={(event: { stopPropagation: () => void }) => { event.stopPropagation(); onClick(); }}>
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
}
function BinButton({ label, onClick }: { label: string; onClick: () => void }) {
  return IconAction({ label, onClick, icon: Trash2, className: "text-[#666] hover:text-[#a30d28]" });
}

const optionText = (row: SkuRow) => row.options.map((option) => option.value).join(" · ");

/**
 * The nine cells of one SKU, identical in All SKUs and in a grouped product's expanded rows. A plain render function
 * (not a component), so the rows sit directly in the table's tree.
 */
function skuRow({ ui, row, nested = false, onSku, onDeleteSku }: { ui: Ui; row: SkuRow; nested?: boolean; onSku: (row: SkuRow) => void; onDeleteSku: (row: SkuRow) => void }) {
  const { t, fmt } = ui;
  const variantText = optionText(row) || row.title || t("defaultVariant");
  return (
    <tr key={row.variantId} className={cn("cursor-pointer border-t border-[#f0f0f0] hover:bg-[#f5f5f5]", nested && "bg-[#fafafa]")} onClick={() => onSku(row)} data-sku-row={nested ? "nested" : "flat"}>
      <td className={cellClass("expand")} />
      <td className={cellClass("product")}>
        <button type="button" onClick={(event) => { event.stopPropagation(); onSku(row); }} className={cn("group flex items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black", nested && "pl-6")} aria-label={t("quickEditSku", { sku: row.sku })}>
          <Thumb src={row.thumbnail} size={nested ? "sm" : undefined} />
          <span className="min-w-0">
            <span className="block font-mono text-[12px] font-medium text-black group-hover:underline">{row.sku}</span>
            {!nested && <span className="block truncate text-[12px] text-[#666]">{row.productName}{row.productStatus !== "published" && <span className="text-[#8c8c8c]"> · {t("productStatus", { status: ui.statusLabel(row.productStatus) })}</span>}</span>}
            <span className="block truncate text-[12px] text-[#666] md:hidden">{variantText}</span>
          </span>
        </button>
      </td>
      <td className={cellClass("category", "text-[#333]")}>{row.primaryCategory?.name ?? none}</td>
      <td className={cellClass("variants", "text-[#333]")}>{variantText}</td>
      <td className={cellClass("stock")}><StockCell ui={ui} available={row.stock.available} onHand={row.stock.onHand} /></td>
      <td className={cellClass("price")}>
        {fmt.kzt(row.price)}
        {row.compareAt !== null && row.price !== null && row.compareAt > row.price && <span className="ml-2 text-[12px] text-[#8c8c8c] line-through">{fmt.kzt(row.compareAt)}</span>}
      </td>
      <td className={cellClass("status")}><StatusBadge status={row.status} /></td>
      <td className={cellClass("updated")}>{fmt.date(row.updatedAt)}</td>
      <td className={cellClass("actions")}><BinButton label={t("deleteSku", { sku: row.sku })} onClick={() => onDeleteSku(row)} /></td>
    </tr>
  );
}

function GroupedTable({ ui, rows, loading, expanded, onToggle, onEdit, onArchive, onDelete, onSku, onDeleteSku }: {
  ui: Ui;
  rows: ProductListRow[];
  loading: boolean;
  expanded: Record<string, { status: "loading" } | { status: "error"; message: string } | { status: "ready"; rows: SkuRow[] }>;
  onToggle: (row: ProductListRow) => void;
  onEdit: (row: ProductListRow) => void;
  onArchive: (row: ProductListRow) => void;
  onDelete: (row: ProductListRow) => void;
  onDeleteSku: (row: SkuRow) => void;
  onSku: (row: SkuRow) => void;
}) {
  const { t, fmt } = ui;
  const note = (text: string, alert = false) => (
    <tr className="bg-[#fafafa]">
      <td colSpan={COLUMN_COUNT} className={cn("px-3 py-3 pl-16 text-[13px]", alert ? "text-[#a30d28]" : "text-[#666]")} role={alert ? "alert" : undefined}>{text}</td>
    </tr>
  );
  return (
    <CatalogTable ui={ui}>
      {loading ? <SkeletonRows /> : rows.map((row) => {
        const entry = expanded[row.id];
        return (
          <Fragment key={row.id}>
            <tr className="border-t border-[#f0f0f0] hover:bg-[#fafafa]">
              <td className={cellClass("expand")}>
                <button
                  type="button"
                  onClick={() => onToggle(row)}
                  aria-expanded={Boolean(entry)}
                  aria-label={entry ? t("hideVariants", { name: row.name }) : t("showVariants", { name: row.name })}
                  className="grid h-8 w-8 place-items-center text-[#666] hover:text-black focus-visible:outline-2 focus-visible:outline-black"
                >
                  <ChevronRight className={cn("h-4 w-4 transition-transform", entry && "rotate-90")} aria-hidden="true" />
                </button>
              </td>
              <td className={cellClass("product")}>
                <button type="button" onClick={() => onEdit(row)} className="group flex items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black">
                  <Thumb src={row.thumbnail} />
                  <span className="min-w-0">
                    <span className="block font-medium text-black group-hover:underline">{row.name}</span>
                    <span className="block text-[12px] text-[#666]">{row.family || t("noFamily")}<span className="sm:hidden"> · {ui.statusLabel(row.status)}</span></span>
                  </span>
                </button>
              </td>
              <td className={cellClass("category", "text-[#333]")}>{row.primaryCategory?.name ?? none}</td>
              <td className={cellClass("variants", "tabular-nums")}>{fmt.number(row.variantCount)}</td>
              <td className={cellClass("stock")}><StockCell ui={ui} available={row.stock.available} onHand={row.stock.onHand} /></td>
              <td className={cellClass("price")}>{priceText(fmt, row.price.min, row.price.max)}</td>
              <td className={cellClass("status")}><StatusBadge status={row.status} /></td>
              <td className={cellClass("updated")}>{fmt.date(row.updatedAt)}</td>
              <td className={cellClass("actions")}>
                <IconAction label={t("editProduct", { name: row.name })} icon={Pencil} onClick={() => onEdit(row)} className="text-[#333] hover:text-black" />
                {row.status !== "archived" && <IconAction label={t("archiveProduct", { name: row.name })} icon={Archive} onClick={() => onArchive(row)} className="text-[#a30d28] hover:text-[#7a0a1e]" />}
                <BinButton label={t("deleteProduct", { name: row.name })} onClick={() => onDelete(row)} />
              </td>
            </tr>
            {entry && (entry.status === "loading" ? note(t("loadingVariants"))
              : entry.status === "error" ? note(entry.message, true)
              : entry.rows.length === 0 ? note(t("noVariants"))
              : entry.rows.map((sku) => skuRow({ ui, row: sku, nested: true, onSku, onDeleteSku })))}
          </Fragment>
        );
      })}
    </CatalogTable>
  );
}

function SkuTable({ ui, rows, loading, onSku, onDeleteSku }: { ui: Ui; rows: SkuRow[]; loading: boolean; onSku: (row: SkuRow) => void; onDeleteSku: (row: SkuRow) => void }) {
  return (
    <CatalogTable ui={ui}>
      {loading ? <SkeletonRows /> : rows.map((row) => skuRow({ ui, row, onSku, onDeleteSku }))}
    </CatalogTable>
  );
}
