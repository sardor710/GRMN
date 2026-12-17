"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, Download, Eye, Smartphone, X } from "lucide-react";
import type { CMSProduct } from "@/lib/cms/types";
import { Button, StatusBadge } from "@/components/admin/ui";
import { AutoTranslateButton } from "@/components/admin/AutoTranslateButton";
import { BackgroundTranslateButton } from "@/components/admin/BackgroundTranslateButton";
import { loadTaxonomy } from "@/components/admin/catalog/useTaxonomy";
import { cn } from "@/lib/utils";
import { defaultImageSrc, validateForm } from "./editor-state";
import { GarminImportDialog } from "./GarminImportDialog";
import { EditorDialog } from "./EditorDialog";
import { ProductMobilePreview } from "./ProductMobilePreview";
import { ShareLinkButton } from "@/components/admin/preview/ShareLinkButton";
import { ProductPreviewModal, type PreviewProduct } from "./ProductPreviewModal";
import { useProductEditorState, type EditorTab } from "./useProductEditorState";
import { activeTarget, contentCounts } from "./variant-content-state";
import { compatibilityCount, fineAccessoryLinks } from "./compatibility-state";
import { CompatibilityTab } from "./tabs/CompatibilityTab";
import { GeneralTab } from "./tabs/GeneralTab";
import { InTheBoxTab } from "./tabs/InTheBoxTab";
import { MediaTab } from "./tabs/MediaTab";
import { OverviewTab } from "./tabs/OverviewTab";
import { SeoTab } from "./tabs/SeoTab";
import { SearchWordsPanel } from "./SearchWordsPanel";
import { splitSearchWords } from "@/lib/catalog/search-words";
import { SpecsTab } from "./tabs/SpecsTab";
import { VariantsTab } from "./tabs/VariantsTab";
import { toTranslatableRecord, translationErrorTarget, translationsFromPayload, windowMissing, type ContentLocale, type TranslationWindow } from "./localized-field";

export interface ProductEditorProps {
  /** Public key of the product to edit; null creates a new product. */
  productKey: string | null;
  /** Open on this tab (e.g. "variants" from the SKU drawer). */
  initialTab?: EditorTab;
  /** Scroll to and highlight this variant SKU in the Variants tab. */
  focusSku?: string | null;
  onClose: () => void;
  /** Called after every successful save with the saved payload. */
  onSaved?: (product: Record<string, unknown>) => void;
  /** Opens another product's editor on a tab (e.g. "Edit on accessory" from the compatibility tab). */
  onOpenProduct?: (productKey: string, tab: EditorTab) => void;
}

// The product editor (plan M3.2): a full-viewport sheet with a sticky header (name, status, unsaved
// indicator, Preview, Import) and a sticky save bar. Tabs are separate files under ./tabs.
export function ProductEditor({ productKey, initialTab = "general", focusSku = null, onClose, onSaved, onOpenProduct }: ProductEditorProps) {
  const t = useTranslations("products");
  const editor = useProductEditorState(productKey);
  const { form, load, dirty, saving, saveError, update } = editor;
  const [tab, setTab] = useState<EditorTab>(initialTab);
  // M4: the language of the text windows (General, Overview, Specs, In the box, Variants, SEO), shared between them.
  const [contentLocale, setContentLocale] = useState<ContentLocale>("en");
  const [importOpen, setImportOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const titleId = useId();

  const requestClose = () => {
    if (dirty && !window.confirm(t("editor.confirmDiscard"))) return;
    onClose();
  };

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Escape closes the sheet (stacked dialogs capture Escape first, so they close on their own).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (dirty && !window.confirm(t("editor.confirmDiscard"))) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, onClose, t]);

  const skuConflicts = useMemo(() => (saveError?.kind === "sku" ? saveError.conflicts.map((sku) => sku.toUpperCase()) : []), [saveError]);

  const save = async () => {
    setNotice(null);
    const invalid = validateForm(form);
    if (invalid) {
      setNotice({ tone: "error", text: t(`editor.formError.${invalid.code}`, invalid.values ?? {}) });
      setContentLocale("en");
      setTab(invalid.tab);
      return;
    }
    const saved = await editor.save();
    if (saved) { setSavedCount((count) => count + 1); onSaved?.(saved); }
  };

  // After a SKU conflict, jump to where the clashing SKU is edited.
  useEffect(() => {
    if (!skuConflicts.length) return;
    setContentLocale("en");
    setTab(form.variants.some((variant) => skuConflicts.includes(variant.sku.trim().toUpperCase())) ? "variants" : "general");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new conflict arrives
  }, [skuConflicts]);

  // A translations save error ("translations.kk.name is longer than …") opens that language in the tab that holds it.
  useEffect(() => {
    const target = saveError ? translationErrorTarget(saveError.message) : null;
    if (!target) return;
    setContentLocale(target.locale);
    setTab(target.tab);
  }, [saveError]);

  const applyImport = async (draft: Partial<CMSProduct>) => {
    const taxonomy = await loadTaxonomy().catch(() => null);
    editor.importDraft(draft, taxonomy);
    setTab(draft.variants?.length ? "variants" : "general");
    setNotice({ tone: "info", text: t("editor.imported") });
  };

  const target = activeTarget(form, editor.contentTarget);
  const { rows, box } = contentCounts(form, target);
  const tabs: { id: EditorTab; label: string; count?: number; gap?: boolean }[] = [
    { id: "general", label: t("tabs.general") },
    { id: "media", label: t("tabs.media"), count: form.images.length },
    { id: "variants", label: t("tabs.variants"), count: form.variants.length },
    { id: "specs", label: t("tabs.specs"), count: rows },
    { id: "overview", label: t("tabs.overview") },
    { id: "box", label: t("tabs.box"), count: box },
    { id: "accessories", label: t("tabs.accessories"), count: compatibilityCount(form.compatibility, fineAccessoryLinks(editor.base)) + form.related.length },
    { id: "seo", label: t("tabs.seo") },
    { id: "search", label: t("tabs.search"), count: splitSearchWords(form.searchWords.en).length + splitSearchWords(form.searchWords.ru).length + splitSearchWords(form.searchWords.kk).length },
  ];

  // While RU/KZ is shown, a dot marks the text windows that still miss that language.
  const TEXT_WINDOWS: Partial<Record<EditorTab, TranslationWindow>> = { general: "general", overview: "overview", specs: "specs", box: "box", variants: "variants", seo: "seo" };
  if (contentLocale !== "en" && load.status === "ready") for (const item of tabs) { const window = TEXT_WINDOWS[item.id]; if (window) item.gap = windowMissing(form, contentLocale, window); }
  const localeProps = { locale: contentLocale, onLocale: setContentLocale };

  // The SAVED status (the stored payload), not the unsaved form value.
  const savedStatus = editor.base.status === "published" || editor.base.status === "archived" ? editor.base.status : "draft";
  const title = form.name.trim() || (editor.isNew ? t("editor.newProduct") : t("editor.untitled"));
  // M6: a known save error reads in the admin language; a server message inside it stays as sent.
  const saveErrorText = (error: NonNullable<typeof saveError>) => (error.code ? t(`editor.saveError.${error.code}`, error.values ?? {}) : error.message);
  const message = notice ?? (saveError ? { tone: "error" as const, text: saveErrorText(saveError) } : null);
  const loadErrorText = load.status === "error" ? t(`editor.loadError.${load.code}`, { status: String(load.httpStatus ?? "") }) : "";

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex flex-col bg-[#f7f7f7] font-sans text-black">
      {/* Sticky header */}
      <header className="flex shrink-0 items-center gap-3 border-b border-[#d9d9d9] bg-white px-3 py-2.5 sm:px-5">
        <Button size="icon" variant="ghost" onClick={requestClose} aria-label={t("editor.closeEditor")} className="-ml-1">
          <X className="h-5 w-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-[0.06em] text-[#666]">{editor.isNew ? t("editor.createProduct") : t("editor.editProduct")}</p>
          <div className="flex min-w-0 items-center gap-2">
            <h2 id={titleId} className="g-heading truncate text-[22px] uppercase leading-tight tracking-[0.02em] sm:text-[26px]">{title}</h2>
            {load.status === "ready" && <StatusBadge status={form.status} className="hidden sm:inline-flex" />}
            {dirty && (
              <span className="hidden items-center gap-1.5 whitespace-nowrap text-[12px] text-[#8a6100] md:inline-flex" role="status">
                <span data-status-dot className="h-2 w-2 rounded-none bg-[#f0b800]" aria-hidden="true" /> {t("editor.unsaved")}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* M4: RU + KZ for the whole product (incl. variants) into the form; staff review in the RU/KZ windows, then save. */}
          {load.status === "ready" && (
            <div className="hidden max-w-[360px] sm:block" data-auto-translate>
              {editor.isNew ? (
                <AutoTranslateButton kind="product" record={() => toTranslatableRecord(form)} onTranslated={(translations) => update((previous) => ({ ...previous, translations: translationsFromPayload(translations) }))} />
              ) : (
                <BackgroundTranslateButton productKey={editor.productKey ?? ""} dirty={dirty} onReload={editor.reload} />
              )}
            </div>
          )}
          <Button size="sm" variant="outline" onClick={() => setImportOpen(true)} disabled={load.status !== "ready"} aria-label={t("editor.importGarmin")}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{t("editor.importGarmin")}</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setPreviewOpen(true)} disabled={load.status !== "ready"} aria-label={t("editor.preview")}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{t("editor.preview")}</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setMobileOpen(true)} disabled={load.status !== "ready"} aria-label={t("mobile.preview")}>
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{t("mobile.label")}</span>
          </Button>
          <ShareLinkButton kind="product" id={editor.productKey} status={savedStatus} />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Tabs: a scrollable strip on small screens, a left rail on large ones */}
        <nav aria-label={t("editor.sections")} className="shrink-0 border-b border-[#d9d9d9] bg-white lg:w-56 lg:border-b-0 lg:border-r">
          <ul className="flex overflow-x-auto lg:flex-col lg:overflow-visible lg:py-3" role="tablist">
            {tabs.map((item) => {
              const active = tab === item.id;
              return (
                <li key={item.id} className="shrink-0">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 whitespace-nowrap px-4 py-3 text-left lg:whitespace-normal text-[13px] font-semibold uppercase tracking-[0.04em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-black lg:py-2.5",
                      "border-b-4 lg:border-b-0 lg:border-l-4",
                      active ? "border-black bg-[#f7f7f7] text-black" : "border-transparent text-[#666] hover:text-black",
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {item.label}
                      {item.gap && <><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#d97a00]" /><span className="sr-only">{t("editor.notTranslated")}</span></>}
                    </span>
                    {item.count ? <span className="text-[12px] font-normal tabular-nums text-[#8c8c8c]">{item.count}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="min-h-0 flex-1 overflow-y-auto" id="product-editor-main">
          <div className="mx-auto max-w-[1120px] px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
            {load.status === "loading" ? (
              <div className="space-y-4" aria-busy="true" aria-label={t("editor.loading")}>
                <div className="h-7 w-48 animate-pulse bg-[#e5e5e5]" />
                <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-16 animate-pulse bg-[#ececec]" />)}</div>
                <div className="h-64 animate-pulse bg-[#ececec]" />
              </div>
            ) : load.status === "error" ? (
              <div role="alert" className="mx-auto max-w-lg border border-[#c20f2f] bg-white p-6">
                <p className="flex items-center gap-2 font-bold text-[#c20f2f]"><AlertTriangle className="h-4 w-4" aria-hidden="true" /> {loadErrorText}</p>
                <div className="mt-4 flex gap-2">
                  <Button variant="primary" size="sm" onClick={editor.reload}>{t("editor.tryAgain")}</Button>
                  <Button variant="outline" size="sm" onClick={onClose}>{t("editor.close")}</Button>
                </div>
              </div>
            ) : (
              <>
                {tab === "general" && <GeneralTab editor={editor} skuConflicts={skuConflicts} onOpenTab={setTab} {...localeProps} />}
                {tab === "media" && <MediaTab editor={editor} />}
                {tab === "variants" && <VariantsTab editor={editor} skuConflicts={skuConflicts} focusSku={focusSku} onOpenTab={setTab} {...localeProps} />}
                {tab === "specs" && <SpecsTab editor={editor} {...localeProps} />}
                {tab === "overview" && <OverviewTab editor={editor} onPreview={() => setPreviewOpen(true)} {...localeProps} />}
                {tab === "box" && <InTheBoxTab editor={editor} {...localeProps} />}
                {tab === "accessories" && (
                  <CompatibilityTab
                    editor={editor}
                    onOpenProduct={onOpenProduct ? (key) => {
                      if (dirty && !window.confirm(t("editor.confirmOpenAccessory"))) return;
                      onOpenProduct(key, "accessories");
                    } : undefined}
                  />
                )}
                {tab === "seo" && <SeoTab editor={editor} {...localeProps} />}
                {tab === "search" && <SearchWordsPanel editor={editor} />}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Sticky save bar */}
      <footer className="shrink-0 border-t border-[#d9d9d9] bg-white px-3 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 text-[13px]" aria-live="polite">
            {message ? (
              <p role={message.tone === "error" ? "alert" : undefined} className={cn("flex items-start gap-2", message.tone === "error" ? "text-[#a30d28]" : "text-[#333]")}>
                {message.tone === "error" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#6b7a00]" aria-hidden="true" />}
                <span>{message.text}</span>
                {!notice && saveError?.reloadable && (
                  <Button size="sm" variant="link" className="h-auto px-0" onClick={() => { if (!dirty || window.confirm(t("editor.confirmReload"))) editor.reload(); }}>
                    {t("editor.reloadProduct")}
                  </Button>
                )}
              </p>
            ) : dirty ? (
              <p className="flex items-center gap-2 text-[#8a6100]"><span data-status-dot className="h-2 w-2 rounded-none bg-[#f0b800]" aria-hidden="true" /> {t("editor.unsaved")}</p>
            ) : editor.savedAt ? (
              <p className="flex items-center gap-2 text-[#4d5900]"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {editor.version ? t("editor.savedVersion", { version: String(editor.version) }) : t("editor.saved")}</p>
            ) : (
              <p className="text-[#666]">{editor.isNew ? t("editor.notSavedYet") : t("editor.noChanges")}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" onClick={requestClose}>{dirty ? t("editor.cancel") : t("editor.close")}</Button>
            <Button variant="primary" onClick={save} loading={saving} disabled={load.status !== "ready" || (!dirty && !editor.isNew)}>
              {saving ? t("editor.saving") : editor.isNew ? t("editor.createProduct") : t("editor.saveChanges")}
            </Button>
          </div>
        </div>
      </footer>

      <GarminImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        formHasData={Boolean(form.name.trim() || form.description.trim() || form.images.length || form.variants.length)}
        onApply={(draft) => { void applyImport(draft); }}
      />
      <EditorDialog open={mobileOpen} onClose={() => setMobileOpen(false)} title={t("mobile.preview")} subtitle={t("mobile.subtitle")}>
        <ProductMobilePreview
          productKey={editor.productKey}
          status={savedStatus}
          productCode={typeof editor.base.productCode === "string" ? editor.base.productCode : ""}
          savedCount={savedCount}
        />
      </EditorDialog>
      <ProductPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        product={{
          name: form.name,
          sku: form.sku,
          family: form.family,
          description: form.description,
          badge: form.badge,
          price: form.price ?? 0,
          originalPrice: form.originalPrice ?? undefined,
          priceSuffix: form.priceSuffix,
          stock: form.stock,
          image: defaultImageSrc(form.images, form.defaultImageId) || form.image,
          images: form.images,
          defaultImageId: form.defaultImageId,
          options: form.options,
          variants: form.variants,
          // The MODEL's main blocks and the translation overlays: the preview resolves the selected version's own,
          // linked or main blocks itself (previewContentFor), so every tab follows the version picked inside the preview.
          overviewHtml: form.overviewHtml,
          specGroups: form.specGroups,
          inTheBox: form.inTheBox,
          translations: form.translations as PreviewProduct["translations"],
        }}
        initialLocale={contentLocale}
      />
    </div>
  );
}
