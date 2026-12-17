"use client";

import { productPath } from "@/lib/catalog/product-url";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { AutoTranslateButton } from "@/components/admin/AutoTranslateButton";
import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Search,
  Tag,
  FileText,
  Sliders,
  Box,
  Share2,
  Globe,
  Layers,
  AlertTriangle,
} from "lucide-react";
import type {
  CMSProduct,
  ProductStatus,
  ProductSpecItem,
  ProductBadgeOption,
  ProductImage,
  ProductOption,
  ProductVariant,
  SpecGroup,
  ProductSource,
} from "@/lib/cms/types";
import { AdminModal } from "@/components/admin/AdminModal";
import { AdminPageControls } from "@/components/admin/AdminPageControls";
import { useAdminCollection } from "@/hooks/useAdminCollection";
import { archiveAdminRecord } from "@/lib/admin-collection";
import { GarminBadge } from "@/components/GarminBadge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  BulkActionBar,
  BulkResultMessage,
  bulkReason,
  type BulkOutcome,
  type BulkProductAction,
  type BulkResult,
} from "@/components/admin/products/BulkActionBar";
import { StatusMenu } from "@/components/admin/products/StatusMenu";
import { statusPillClass } from "@/components/admin/products/status-pill";
import { SEOEditor } from "@/components/admin/SEOEditor";
import {
  GarminImportDialog,
  InTheBoxEditor,
  OptionsEditor,
  OverviewHtmlEditor,
  ProductImagesEditor,
  ProductPreviewModal,
  ProductTranslationPanel,
  SpecsBlockEditor,
  LegacyVariantsTable,
  newId,
  type ProductDraft,
  type ProductTranslations,
} from "@/components/admin/product-editor";
import { LocaleTabs, type ContentLocale } from "@/components/admin/LocaleTabs";
import { translationStatus } from "@/lib/cms/translation-input";
import { PRODUCT_SPEC } from "@/i18n/translate-record";
import { dropVariantTranslation } from "@/lib/cms/variant-content-edit";
import { findUnpricedForPublish, hasSellableOptions, isSellableVariantStatus, unpricedMessage } from "@/lib/cms/publish-price";
import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";

/** RU/KK tab is "complete" once the product title and description are translated (storefront indexing rule). */
const PRODUCT_REQUIRED_FIELDS = ["name", "description"] as const;

const PRIMARY_CATEGORIES = [
  "Smartwatches & Wearables",
  "Sports & Fitness",
  "Outdoor Recreation",
  "Marine & Sailing",
  "Aviation",
  "Luxury Tool Watches (MARQ)",
  "Accessories & Sensors",
];

const SUB_CATEGORIES_MAP: Record<string, string[]> = {
  "Smartwatches & Wearables": ["Multisport GPS", "Fashion & Wellness", "Kids Smartwatches", "Everyday Smartwatches"],
  "Sports & Fitness": ["Running GPS", "Triathlon & Multisport", "Cycling Computers", "Fitness Trackers"],
  "Outdoor Recreation": ["Adventure GPS", "Diving & Tactical", "Handheld GPS", "Satellite Communicators"],
  "Marine & Sailing": ["Marine & Sailing GPS", "Chartplotters", "Marine Instruments"],
  "Aviation": ["Aviation Smartwatches", "Flight Navigation GPS"],
  "Luxury Tool Watches (MARQ)": ["Modern Tool Watches", "Carbon Edition", "Damascus Edition", "Titanium Luxury"],
  "Accessories & Sensors": ["Bands & Straps", "Heart Rate & Sensors", "Cables & Power", "Mounts & Protection"],
};

const BADGE_OPTIONS: ProductBadgeOption[] = [
  "NONE",
  "NEW",
  "CUSTOMIZABLE",
  "SALE",
  "BEST SELLER",
  "LIMITED EDITION",
  "CARBON EDITION",
  "GARMIN SIGNATURE",
  "EXCLUSIVE",
  "POPULAR",
];

const WATCH_FAMILIES = [
  "MARQ",
  "fēnix",
  "Forerunner",
  "Venu",
  "Instinct",
  "Approach",
  "vívoactive",
  "Quatix",
  "Tactix",
  "D2",
  "Accessories",
];

const ALL_ACTIVITIES = [
  "Running",
  "Swimming",
  "Hiking",
  "Diving",
  "Boating",
  "Golfing",
  "Cycling",
  "Triathlon",
  "Tactical training",
  "Aviation",
  "Skiing",
  "Wellness",
];

// Prefilled EN base content staff overwrite, not interface text (i18n-ignore on each line).
const DEFAULT_SPECS_TEMPLATE: ProductSpecItem[] = [
  { label: "Lens Material", value: "Domed Sapphire Crystal" }, // i18n-ignore
  { label: "Bezel Material", value: "Grade-5 Titanium with Ceramic Inlay" }, // i18n-ignore
  { label: "Display Size", value: '1.4" AMOLED Display (454 x 454 pixels)' }, // i18n-ignore
  { label: "Battery Life", value: "Smartwatch: Up to 16 days (7 days always-on)" }, // i18n-ignore
  { label: "Water Rating", value: "10 ATM (100 meters / 40m dive)" }, // i18n-ignore
  { label: "Memory / History", value: "32 GB onboard memory" }, // i18n-ignore
  { label: "Connectivity", value: "Bluetooth®, ANT+®, Wi-Fi®, Garmin Pay™" }, // i18n-ignore
];

type CaseSize = CMSProduct["caseSize"];
type Level = CMSProduct["level"];
type EditorTab = "general" | "media" | "variants" | "specs" | "box" | "crossSell" | "seo";

const blankForm = () => ({
  name: "",
  sku: `GRM-${Math.floor(100000 + Math.random() * 900000)}`,
  // Final review (M9 follow-up): a new product starts with no price and no compare-at, so saving without
  // touching compare-at stores none (a prefilled 899.99 made every new product a fake sale).
  price: 0,
  originalPrice: undefined as number | undefined,
  priceSuffix: "",
  description: "",
  image: "",
  badge: "NONE" as ProductBadgeOption,
  family: "fēnix",
  category: "Smartwatches & Wearables",
  subCategory: "Multisport GPS",
  activities: ["Running", "Hiking"] as string[],
  level: "Premium" as Level,
  caseSize: "Medium" as CaseSize,
  stock: 50,
  // A new product starts as a draft: publishing is a deliberate step (and needs a price above 0).
  status: "draft" as ProductStatus,
  isFeatured: false,
  specs: DEFAULT_SPECS_TEMPLATE,
  inTheBox: [
    "Garmin GPS Smartwatch",
    "USB-C Charging / Data Cable",
    "Documentation & Quick-Start Manual",
  ],
  compatibleAccessories: [] as string[],
  // Media, options & variants
  images: [] as ProductImage[],
  defaultImageId: "",
  options: [] as ProductOption[],
  variants: [] as ProductVariant[],
  overviewHtml: "",
  specGroups: [] as SpecGroup[],
  source: undefined as ProductSource | undefined,
  // SEO fields
  seoTitle: "",
  seoDescription: "",
  focusKeywords: [] as string[],
  canonicalUrl: "",
  noIndex: false,
  ogImage: "",
  // ru/kk overlays (sent whole on save; the API merges them per locale)
  translations: {} as ProductTranslations,
});

type ProductForm = ReturnType<typeof blankForm>;

/** Keep the current value selectable even when it is not one of the preset choices (e.g. imported family). */
const withCurrent = (list: string[], current: string) => (current && !list.includes(current) ? [current, ...list] : list);

const defaultImageSrc = (images: ProductImage[], defaultImageId: string) =>
  (images.find((i) => i.id === defaultImageId) || images[0])?.src || "";

/** Products listed by the admin API; PostgreSQL rows carry the optimistic-concurrency version. */
type ListedProduct = CMSProduct & { version?: number };
/** `version` is dropped after a version conflict so it is re-read from the list before the next send. */
type SelectedProduct = { version?: number; name: string };
/** The bulk endpoint accepts at most this many products per request. */
const BULK_LIMIT = 100;

/**
 * Product list and editor (options, variants, photos, garmin.com import) for both stores.
 * Selection, the bulk bar and the inline status menu need PostgreSQL and are hidden in legacy JSON mode.
 */
export default function AdminProductsPage() {
  const t = useTranslations("products");
  const errorText = useAdminErrorText();
  const tc = useTranslations("common");
  const format = useAdminFormat();
  const [search, setSearch] = useState("");
  const [familyFilter, setFamilyFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  // Server-side filtered, paginated list (shared admin API).
  const collection = useAdminCollection<CMSProduct>("products", { search, status: statusFilter, family: familyFilter });
  const { items: products, loading } = collection;
  // Selected rows by id (kept across pages); the version is re-read from the current page when an action runs.
  const [selected, setSelected] = useState<Map<string, SelectedProduct>>(() => new Map());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkOutcome, setBulkOutcome] = useState<BulkOutcome | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<CMSProduct | null>(null);
  const [activeTab, setActiveTab] = useState<EditorTab>("general");
  const [contentLocale, setContentLocale] = useState<ContentLocale>("en");
  const [accessorySearch, setAccessorySearch] = useState("");
  const crossSellPage = useAdminCollection<CMSProduct>("products", { search: accessorySearch, status: "published" });
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  // Set when a save was blocked because a published product has no price above 0; cleared when the editor opens.
  const [priceBlocked, setPriceBlocked] = useState(false);
  const [skuConflicts, setSkuConflicts] = useState<string[]>([]);

  const [formData, setFormData] = useState<ProductForm>(blankForm);

  // Unsaved-changes guard: snapshot the form when the editor opens; confirm before discarding edits
  // (Escape, backdrop click or Cancel). A successful save closes directly.
  const openedSnapshot = useRef("");
  useEffect(() => {
    if (isModalOpen) openedSnapshot.current = JSON.stringify(formData);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot only at the moment the editor opens
  }, [isModalOpen]);
  const requestCloseEditor = () => {
    if (
      JSON.stringify(formData) !== openedSnapshot.current &&
      !window.confirm(t("legacy.confirmDiscard"))
    ) {
      return;
    }
    setIsModalOpen(false);
  };

  const fetchProducts = () => {
    collection.reload();
    crossSellPage.reload();
  };

  const resetEditorState = () => {
    setActiveTab("general");
    setContentLocale("en");
    setSaveError("");
    setPriceBlocked(false);
    setSkuConflicts([]);
  };

  const handleOpenAdd = () => {
    setEditingProduct(null);
    setFormData(blankForm());
    resetEditorState();
    setIsModalOpen(true);
  };

  const handleOpenEdit = (prod: CMSProduct) => {
    setEditingProduct(prod);
    // Legacy products only have `image`: seed the gallery with it so the photo editor shows it.
    const images: ProductImage[] =
      prod.images && prod.images.length > 0
        ? prod.images
        : prod.image
          ? [{ id: newId("img"), src: prod.image, alt: prod.name, source: "url" }]
          : [];
    setFormData({
      name: prod.name,
      sku: prod.sku,
      price: prod.price,
      // Final review M9: never invent a compare-at price (it used to prefill price * 1.15, a fake sale).
      originalPrice: prod.originalPrice,
      priceSuffix: prod.priceSuffix || "",
      description: prod.description || "",
      image: prod.image,
      badge: (prod.badge as ProductBadgeOption) || "NONE",
      family: prod.family,
      category: prod.category,
      subCategory: prod.subCategory,
      activities: prod.activities || [],
      level: prod.level || "Premium",
      caseSize: prod.caseSize || "Medium",
      stock: prod.stock,
      status: prod.status,
      isFeatured: prod.isFeatured || false,
      specs: prod.specs && prod.specs.length > 0 ? prod.specs : DEFAULT_SPECS_TEMPLATE,
      inTheBox: prod.inTheBox && prod.inTheBox.length > 0 ? prod.inTheBox : ["Garmin Device", "Charging Cable", "Manual"],
      compatibleAccessories: prod.compatibleAccessories || [],
      images,
      defaultImageId: images.some((i) => i.id === prod.defaultImageId) ? (prod.defaultImageId as string) : images[0]?.id || "",
      options: prod.options || [],
      variants: prod.variants || [],
      overviewHtml: prod.overviewHtml || "",
      specGroups: prod.specGroups || [],
      source: prod.source,
      seoTitle: prod.seoTitle || "",
      seoDescription: prod.seoDescription || "",
      focusKeywords: prod.focusKeywords || [],
      canonicalUrl: prod.canonicalUrl || "",
      noIndex: prod.noIndex || false,
      ogImage: prod.ogImage || "",
      translations: prod.translations || {},
    });
    resetEditorState();
    setIsModalOpen(true);
  };

  const handleImagesChange = (images: ProductImage[], defaultImageId: string) => {
    setFormData((prev) => {
      const ids = new Set(images.map((i) => i.id));
      return {
        ...prev,
        images,
        defaultImageId,
        image: defaultImageSrc(images, defaultImageId) || prev.image,
        // a removed photo can no longer be picked by variants or used as a swatch
        variants: prev.variants.some((v) => v.imageIds.some((id) => !ids.has(id)))
          ? prev.variants.map((v) => ({ ...v, imageIds: v.imageIds.filter((id) => ids.has(id)) }))
          : prev.variants,
      };
    });
  };

  const formHasData = Boolean(
    formData.name.trim() || formData.description.trim() || formData.images.length || formData.variants.length,
  );

  const applyImportedDraft = (draft: ProductDraft) => {
    const images = draft.images || [];
    const defaultImageId = images.some((i) => i.id === draft.defaultImageId) ? (draft.defaultImageId as string) : images[0]?.id || "";
    setFormData((prev) => ({
      ...prev,
      name: draft.name,
      sku: draft.sku || prev.sku,
      price: draft.price,
      originalPrice: draft.originalPrice,
      priceSuffix: draft.priceSuffix || "",
      description: draft.description || "",
      image: defaultImageSrc(images, defaultImageId) || draft.image || prev.image,
      badge: (draft.badge as ProductBadgeOption) || "NONE",
      family: draft.family || prev.family,
      category: draft.category || prev.category,
      subCategory: draft.subCategory || prev.subCategory,
      activities: draft.activities?.length ? draft.activities : prev.activities,
      level: draft.level || prev.level,
      caseSize: draft.caseSize || prev.caseSize,
      stock: draft.stock ?? prev.stock,
      // imported products start as drafts until the owner reviews prices and stock
      status: "draft",
      specs: draft.specs?.length ? draft.specs : prev.specs,
      inTheBox: draft.inTheBox?.length ? draft.inTheBox : prev.inTheBox,
      images,
      defaultImageId,
      options: draft.options || [],
      variants: draft.variants || [],
      overviewHtml: draft.overviewHtml || "",
      specGroups: draft.specGroups || [],
      source: draft.source,
      seoTitle: draft.seoTitle || "",
      seoDescription: draft.seoDescription || "",
      focusKeywords: draft.focusKeywords || [],
      canonicalUrl: draft.canonicalUrl || "",
      ogImage: draft.ogImage || "",
    }));
    setSkuConflicts([]);
    setSaveError("");
    setActiveTab(draft.variants?.length ? "variants" : "general");
  };

  // Selection, bulk actions and the inline status menu use PostgreSQL-only endpoints.
  const postgresStore = collection.backend === "postgres";

  const clearSelection = () => setSelected(new Map());

  // Legacy JSON store: no bulk endpoint, so the open editor offers a permanent delete instead.
  const handleLegacyDelete = async (product: CMSProduct) => {
    if (!confirm(t("legacy.confirmDelete"))) return;
    try {
      await archiveAdminRecord(fetch, "products", product);
      setIsModalOpen(false);
      fetchProducts();
    } catch (error) {
      setSaveError(errorText(error, t("legacy.errors.deleteFailed")));
    }
  };

  const toggleRow = (p: ListedProduct, checked: boolean) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (checked && p.version !== undefined) next.set(p.id, { version: p.version, name: p.name });
      else next.delete(p.id);
      return next;
    });
  };

  const pageRows = products as ListedProduct[];
  const allOnPageSelected = pageRows.length > 0 && pageRows.every((p) => selected.has(p.id));
  const someOnPageSelected = pageRows.some((p) => selected.has(p.id));

  const toggleAllOnPage = (checked: boolean) => {
    setSelected((prev) => {
      const next = new Map(prev);
      for (const p of pageRows) {
        if (checked && p.version !== undefined) next.set(p.id, { version: p.version, name: p.name });
        else next.delete(p.id);
      }
      return next;
    });
  };

  const runBulk = async (action: BulkProductAction) => {
    const entries = [...selected];
    if (entries.length === 0) return;
    // A row on the current page has the freshest version (e.g. after an inline status change). A row on
    // another page whose stored version was dropped after a conflict is not sent until it is seen again.
    const results: BulkResult[] = [];
    const items: { id: string; version: number }[] = [];
    for (const [id, s] of entries) {
      const version = pageRows.find((p) => p.id === id)?.version ?? s.version;
      if (version === undefined) {
        results.push({ id, ok: false, code: "STALE_SELECTION", message: "changed elsewhere; open its page to refresh it, then try again" });
      } else {
        items.push({ id, version });
      }
    }
    setBulkBusy(true);
    setBulkOutcome(null);
    let requestError: string | undefined;
    try {
      for (let start = 0; start < items.length; start += BULK_LIMIT) {
        const res = await fetch("/api/admin/products/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, items: items.slice(start, start + BULK_LIMIT) }),
        });
        const data = (await res.json().catch(() => null)) as { results?: BulkResult[]; error?: { message?: string } } | null;
        if (!res.ok || !Array.isArray(data?.results)) {
          throw new Error(data?.error?.message || t("legacy.errors.bulkHttp", { status: res.status }));
        }
        results.push(...data.results);
      }
    } catch (error) {
      requestError =
        error instanceof Error && error.message !== "Failed to fetch" ? error.message : t("legacy.errors.bulkNetwork");
    } finally {
      setBulkBusy(false);
    }
    const sent = results.some((r) => r.ok || r.code !== "STALE_SELECTION");
    if (!sent && requestError) {
      // Nothing reached the server: no reload, so the page error banner stays visible.
      collection.setError(requestError);
      return;
    }
    const failed = results.filter((r): r is Extract<BulkResult, { ok: false }> => !r.ok);
    const done = new Set(results.filter((r) => r.ok).map((r) => r.id));
    const conflicted = new Set(failed.filter((r) => r.code === "VERSION_CONFLICT").map((r) => r.id));
    // Only products the server confirmed leave the selection; the rest stay selected to retry or act on.
    // A version conflict drops the stored version so the row is re-read from the list before it is sent again.
    setSelected(
      (prev) =>
        new Map(
          [...prev]
            .filter(([id]) => !done.has(id))
            .map(([id, s]): [string, SelectedProduct] => [id, conflicted.has(id) ? { name: s.name } : s]),
        ),
    );
    // The error travels in the outcome because the reload below clears the page error banner.
    setBulkOutcome({
      updated: done.size,
      unchanged: failed.length,
      reasons: failed.map((r) => ({ id: r.id, name: selected.get(r.id)?.name ?? r.id, message: bulkReason(action, r.code, r.message) })),
      error: requestError,
    });
    if (sent) fetchProducts();
  };

  const handleCategoryChange = (newCat: string) => {
    const subList = SUB_CATEGORIES_MAP[newCat] || ["General"];
    setFormData((prev) => ({
      ...prev,
      category: newCat,
      subCategory: subList[0],
    }));
  };

  const toggleActivity = (act: string) => {
    setFormData((prev) => {
      const exists = prev.activities.includes(act);
      return {
        ...prev,
        activities: exists
          ? prev.activities.filter((a) => a !== act)
          : [...prev.activities, act],
      };
    });
  };

  const toggleCrossSell = (prodId: string) => {
    setFormData((prev) => {
      const exists = prev.compatibleAccessories.includes(prodId);
      return {
        ...prev,
        compatibleAccessories: exists
          ? prev.compatibleAccessories.filter((id) => id !== prodId)
          : [...prev.compatibleAccessories, prodId],
      };
    });
  };

  // The server's rule through the shared helper (src/lib/cms/publish-price): without options the product sells its
  // own price; with options and variants it sells its active variants (a missing status counts as active), each
  // needs a price above 0, and at least one must be sold. Draft and archived rows may stay at 0.
  const sellsVariants = hasSellableOptions(formData);
  const unpriced = findUnpricedForPublish<number | null, ProductVariant>(
    { published: formData.status === "published", hasVariants: sellsVariants, price: formData.price, variants: formData.variants },
    (price) => Number(price) > 0,
  );
  const priceError = priceBlocked && unpriced?.reason === "price";
  const unpricedVariants =
    formData.status === "published" && sellsVariants
      ? formData.variants.filter((v) => isSellableVariantStatus(v.status) && !(Number(v.price) > 0))
      : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError("");
    setSkuConflicts([]);
    if (unpriced?.reason === "price") {
      setPriceBlocked(true);
      setContentLocale("en");
      setActiveTab("general");
      return;
    }
    if (unpriced) {
      setPriceBlocked(true);
      setSaveError(unpricedMessage(unpriced));
      setContentLocale("en");
      setActiveTab("variants");
      return;
    }
    if (formData.images.length === 0 && !formData.image) {
      setSaveError(t("legacy.errors.needPhoto"));
      setContentLocale("en");
      setActiveTab("media");
      return;
    }
    if (formData.variants.some((v) => !v.sku.trim())) {
      setSaveError(t("legacy.errors.needSku"));
      setContentLocale("en");
      setActiveTab("variants");
      return;
    }
    // New products get a server-generated id: an existing id would overwrite that product.
    const id = editingProduct ? editingProduct.id : undefined;
    // PostgreSQL: saves are versioned (optimistic concurrency) and stock moves only through the
    // Inventory screen, so the product stock field is not sent (variant stock is ignored there).
    const { stock, ...rest } = formData;
    const postgres = collection.backend === "postgres";
    const payload = {
      ...(id ? { id } : {}),
      ...(postgres && editingProduct ? { version: (editingProduct as CMSProduct & { version?: number }).version } : {}),
      ...rest,
      ...(postgres ? {} : { stock }),
      // PostgreSQL: an empty compare-at is sent as null, so a cleared (or never set) one stores no compareAt.
      ...(postgres ? { originalPrice: rest.originalPrice ?? null } : {}),
      image: defaultImageSrc(formData.images, formData.defaultImageId) || formData.image,
      // empty arrays are sent on purpose so removing all options turns the product back into a simple one
      options: formData.options,
      variants: formData.variants,
    };
    setSaving(true);
    try {
      const res = await fetch("/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setIsModalOpen(false);
        fetchProducts();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string }; conflicts?: string[] };
      const message = typeof data.error === "string" ? data.error : data.error?.message;
      if (res.status === 409 && data.conflicts?.length) {
        const conflicts = data.conflicts.map((c) => c.toUpperCase());
        setSkuConflicts(conflicts);
        const variantHit = formData.variants.some((v) => conflicts.includes(v.sku.trim().toUpperCase()));
        setContentLocale("en");
        setActiveTab(variantHit ? "variants" : "general");
      }
      // e.g. "translations.kk.name is longer than 300 characters" → open that language tab
      const badLocale = /^translations\.(ru|kk)\b/.exec(message || "")?.[1] as "ru" | "kk" | undefined;
      if (badLocale) setContentLocale(badLocale);
      setSaveError(message || t("legacy.errors.saveHttp", { status: res.status }));
    } catch (err) {
      console.error("Failed to save product:", err);
      setSaveError(t("legacy.errors.saveNetwork"));
    } finally {
      setSaving(false);
    }
  };

  const hasVariants = formData.variants.length > 0;
  const defaultVariant = formData.variants.find((v) => v.isDefault) || formData.variants[0];
  const productSkuConflict = skuConflicts.includes(formData.sku.trim().toUpperCase());

  // Filtering happens on the server (useAdminCollection).
  const filteredProducts = pageRows;
  const columnCount = postgresStore ? 8 : 7;

  const availableSubCategories =
    SUB_CATEGORIES_MAP[formData.category] || ["General"];

  const crossSellAvailableProducts = crossSellPage.items.filter((p) => p.id !== editingProduct?.id);

  return (
    <div className="space-y-6 font-sans">
      <AdminPageControls page={collection} />
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-5">
        <div>
          <h1 className="g-heading g-h2 text-black">{t("legacy.title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t.rich("legacy.intro", { link: (chunks) => <Link href="/admin/products" className="underline">{chunks}</Link> })}</p>
        </div>

        <button
          type="button"
          onClick={handleOpenAdd}
          className="g-btn g-btn--black gap-1.5"
        >
          <span>{t("legacy.add")}</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border border-border bg-white p-4 rounded-none">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              clearSelection();
            }}
            placeholder={t("legacy.searchPlaceholder")}
            className="h-9 w-full border border-border bg-neutral-50 pl-9 pr-3 text-[13px] text-black placeholder-neutral-400 focus:border-black focus:bg-white focus:outline-none rounded-none"
          />
        </div>

        <div className="flex items-center gap-2.5">
          <select
            value={familyFilter}
            onChange={(e) => {
              setFamilyFilter(e.target.value);
              clearSelection();
            }}
            className="h-9 border border-border bg-white px-3 text-[13px] font-medium text-black focus:border-black focus:outline-none rounded-none"
          >
            <option value="all">{t("legacy.allFamilies")}</option>
            {WATCH_FAMILIES.map((f) => (
              <option key={f} value={f}>
                {t("legacy.familySeries", { family: f })}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              clearSelection();
            }}
            className="h-9 border border-border bg-white px-3 text-[13px] font-medium text-black focus:border-black focus:outline-none rounded-none"
          >
            <option value="all">{t("legacy.allStatuses")}</option>
            <option value="published">{tc("status.published")}</option>
            <option value="draft">{tc("status.draft")}</option>
            <option value="archived">{tc("status.archived")}</option>
          </select>
        </div>
      </div>

      {postgresStore && (
        <BulkActionBar count={selected.size} busy={bulkBusy} onAction={(action) => void runBulk(action)} onClear={clearSelection} />
      )}
      {bulkOutcome && <BulkResultMessage outcome={bulkOutcome} onDismiss={() => setBulkOutcome(null)} />}

      {/* Products Table */}
      <div className="border border-border bg-white overflow-hidden rounded-none">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-border bg-muted text-black text-xs uppercase tracking-[-0.2px]">
                {postgresStore && (
                  <th className="w-10 py-3 pl-4 pr-0 font-semibold">
                    <Checkbox
                      aria-label={t("legacy.selectAllOnPage")}
                      checked={allOnPageSelected}
                      indeterminate={someOnPageSelected && !allOnPageSelected}
                      disabled={loading || pageRows.length === 0}
                      onCheckedChange={toggleAllOnPage}
                      className="border-2 border-garmin-checkbox data-checked:border-black data-checked:bg-black data-indeterminate:border-black data-indeterminate:bg-black"
                    />
                  </th>
                )}
                <th className="py-3 px-4 font-semibold">{t("legacy.columns.product")}</th>
                <th className="py-3 px-4 font-semibold">{t("legacy.columns.hierarchy")}</th>
                <th className="py-3 px-4 font-semibold">{t("legacy.columns.price")}</th>
                <th className="py-3 px-4 font-semibold">{t("legacy.columns.badge")}</th>
                <th className="py-3 px-4 font-semibold">{t("fields.stock")}</th>
                <th className="py-3 px-4 font-semibold">{t("legacy.columns.crossSell")}</th>
                <th className="py-3 px-4 font-semibold">{t("fields.status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 text-black">
              {loading ? (
                <tr>
                  <td colSpan={columnCount} className="py-8 text-center text-muted-foreground">
                    {t("legacy.loading")}
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={columnCount} className="py-8 text-center text-muted-foreground">
                    {t("legacy.empty")}
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => (
                  <tr
                    key={p.id}
                    data-product-id={p.id}
                    className={`transition-colors ${selected.has(p.id) ? "bg-neutral-100" : "hover:bg-neutral-50/70"}`}
                  >
                    {postgresStore && (
                      <td className="w-10 py-3.5 pl-4 pr-0">
                        <Checkbox
                          aria-label={t("legacy.selectRow", { name: p.name })}
                          checked={selected.has(p.id)}
                          onCheckedChange={(checked) => toggleRow(p, checked)}
                          className="relative z-10 border-2 border-garmin-checkbox data-checked:border-black data-checked:bg-black"
                        />
                      </td>
                    )}
                    {/* Image, name and SKU open the editor through one focusable overlay button. */}
                    <td className="group/edit relative py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(p)}
                        aria-label={t("legacy.editRow", { name: p.name })}
                        className="absolute inset-0 z-[1] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black"
                      />
                      <div className="flex items-center gap-3">
                        <div className="h-11 w-11 relative shrink-0 bg-neutral-50 border border-border p-1 flex items-center justify-center overflow-hidden rounded-none">
                          <Image
                            src={p.image || "/images/products/1228429.jpg"}
                            alt={p.name}
                            width={44}
                            height={44}
                            className="object-contain"
                          />
                        </div>
                        <div>
                          <p className="font-medium text-black line-clamp-1 group-hover/edit:underline underline-offset-2">{p.name}</p>
                          <p className="tabular-nums text-xs text-muted-foreground">{p.sku}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-black text-[13px]">{p.category || t("legacy.fallbackCategory")}</p>
                      <p className="text-xs text-muted-foreground">{p.subCategory || t("fields.general")}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="whitespace-nowrap text-sm font-bold tabular-nums text-black">
                        {format.amount(p.price, postgresStore ? "KZT" : p.currency)}
                      </span>
                      {p.priceSuffix && (
                        <span className="text-xs text-muted-foreground ml-1">
                          {p.priceSuffix}
                        </span>
                      )}
                      {p.variants && p.variants.length > 0 && (
                        <p className="text-xs text-muted-foreground">{t("legacy.variantCount", { count: p.variants.length, formatted: format.number(p.variants.length) })}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      {p.badge && p.badge !== "NONE" ? (
                        <GarminBadge badge={p.badge} variant="pill" />
                      ) : (
                        <span className="text-neutral-300 text-xs">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-xs font-bold tabular-nums ${p.stock <= 5 ? "text-garmin-error" : "text-black"}`}>{t("legacy.units", { count: p.stock, formatted: format.number(p.stock) })}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="tabular-nums text-xs bg-neutral-100 px-2 py-0.5 text-neutral-700 border border-border rounded-none">
                        {t("legacy.linked", { count: p.compatibleAccessories?.length || 0 })}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {postgresStore && p.version !== undefined ? (
                        <div className="relative z-10 inline-flex">
                          <StatusMenu
                            id={p.id}
                            version={p.version}
                            status={p.status}
                            name={p.name}
                            onSaved={() => fetchProducts()}
                            onError={(message) => collection.setError(message)}
                          />
                        </div>
                      ) : (
                        <span data-status-badge className={`inline-flex items-center gap-1 rounded-none border px-3 py-1 text-sm leading-[21px] capitalize ${statusPillClass(p.status)}`}>
                          {tc.has(`status.${p.status}`) ? tc(`status.${p.status}`) : p.status}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Product editor (5 tabs) */}
      <AdminModal
        isOpen={isModalOpen}
        onClose={requestCloseEditor}
        maxWidth="4xl"
        title={editingProduct ? t("legacy.editTitle", { name: editingProduct.name }) : t("legacy.newTitle")}
      >
        <form onSubmit={handleSubmit} className="space-y-5 font-sans">
          {/* Editor toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {formData.source ? (
                t.rich("legacy.importedFrom", {
                  partNumber: formData.source.partNumber,
                  link: (chunks) => <a href={formData.source?.url} target="_blank" rel="noreferrer" className="text-garmin-blue underline">{chunks}</a>,
                })
              ) : (
                t("legacy.fillHint")
              )}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsImportOpen(true)}
                className="g-btn g-btn--secondary g-btn--sm gap-1.5"
              >
                {t("legacy.import")}
              </button>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                className="g-btn g-btn--secondary g-btn--sm gap-1.5"
              >
                {t("legacy.preview")}
              </button>
            </div>
          </div>

          <LocaleTabs
            value={contentLocale}
            onChange={setContentLocale}
            status={{
              ru: translationStatus(formData, "ru", PRODUCT_SPEC, PRODUCT_REQUIRED_FIELDS),
              kk: translationStatus(formData, "kk", PRODUCT_SPEC, PRODUCT_REQUIRED_FIELDS),
            }}
          />
          <AutoTranslateButton kind="product" record={() => formData as unknown as Record<string, unknown>} onTranslated={(translations) => setFormData((prev) => ({ ...prev, translations: translations as typeof prev.translations }))} />

          {contentLocale !== "en" ? (
            <ProductTranslationPanel
              key={contentLocale}
              locale={contentLocale}
              product={formData}
              translations={formData.translations}
              onChange={(translations) => setFormData((prev) => ({ ...prev, translations }))}
            />
          ) : (
          <>
          {/* Navigation Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto border-b border-border pb-2">
            {[
              { id: "general" as const, label: t("legacy.tabs.general"), icon: Tag },
              { id: "media" as const, label: t("legacy.tabs.media"), icon: FileText },
              {
                id: "variants" as const,
                label: hasVariants ? t("legacy.tabs.variantsCount", { count: formData.variants.length }) : t("legacy.tabs.variants"),
                icon: Layers,
              },
              { id: "specs" as const, label: t("legacy.tabs.specs"), icon: Sliders },
              { id: "box" as const, label: t("legacy.tabs.box"), icon: Box },
              { id: "crossSell" as const, label: t("legacy.tabs.crossSell"), icon: Share2 },
              { id: "seo" as const, label: t("legacy.tabs.seo"), icon: Globe },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs font-semibold transition-colors border-b-2 rounded-none ${
                    isActive
                      ? "border-black text-black bg-neutral-100"
                      : "border-transparent text-muted-foreground hover:text-black"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: General & Hierarchy */}
          {activeTab === "general" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-neutral-600">
                    {t("legacy.form.title")}
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder={t("legacy.form.titlePlaceholder")}
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none rounded-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-600">
                    {t("legacy.form.sku")}
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                    placeholder={t("legacy.form.skuPlaceholder")}
                    aria-invalid={productSkuConflict}
                    className={`mt-1 h-9 w-full border bg-white px-3 text-[13px] tabular-nums font-medium text-black focus:border-black focus:outline-none rounded-none ${
                      productSkuConflict ? "border-garmin-error bg-white" : "border-neutral-300"
                    }`}
                  />
                  {productSkuConflict && (
                    <p className="mt-1 text-xs text-garmin-error">{t("legacy.form.skuTaken")}</p>
                  )}
                </div>
              </div>

              {/* Category, Subcategory & Family */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-600">
                    {t("legacy.form.category")}
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => handleCategoryChange(e.target.value)}
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none rounded-none"
                  >
                    {withCurrent(PRIMARY_CATEGORIES, formData.category).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-600">
                    {t("legacy.form.subCategory")}
                  </label>
                  <select
                    value={formData.subCategory}
                    onChange={(e) => setFormData({ ...formData, subCategory: e.target.value })}
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none rounded-none"
                  >
                    {withCurrent(availableSubCategories, formData.subCategory).map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-600">
                    {t("legacy.form.family")}
                  </label>
                  <select
                    value={formData.family}
                    onChange={(e) => setFormData({ ...formData, family: e.target.value })}
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none rounded-none"
                  >
                    {withCurrent(WATCH_FAMILIES, formData.family).map((f) => (
                      <option key={f} value={f}>
                        {t("legacy.familySeries", { family: f })}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Badge Visual Section & Live Preview */}
              <div className="border border-border bg-neutral-50 p-4 space-y-3 rounded-none">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-sans text-sm font-bold text-black flex items-center gap-2">
                      <span>{t("legacy.form.badgeTitle")}</span>
                    </h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t("legacy.form.badgeHint")}
                    </p>
                  </div>
                  {formData.badge && formData.badge !== "NONE" && (
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, badge: "NONE" })}
                      className="text-xs font-medium text-garmin-error hover:underline"
                    >
                      {t("legacy.form.clearBadge")}
                    </button>
                  )}
                </div>

                {/* Badge Visual Catalog Grid */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 pt-1">
                  {BADGE_OPTIONS.map((badgeOption) => {
                    const isSelected = formData.badge === badgeOption;
                    return (
                      <button
                        key={badgeOption}
                        type="button"
                        onClick={() => setFormData({ ...formData, badge: badgeOption })}
                        className={`relative p-2 text-left border flex flex-col items-center justify-center min-h-[58px] transition-colors rounded-none ${
                          isSelected
                            ? "bg-white border-black ring-1 ring-black"
                            : "bg-white border-border hover:border-black"
                        }`}
                      >
                        {badgeOption === "NONE" ? (
                          <span className="text-xs text-muted-foreground italic font-medium">{t("legacy.form.noBadge")}</span>
                        ) : (
                          <div className="flex flex-col items-center gap-1.5 w-full">
                            <GarminBadge badge={badgeOption} variant="pill" className="text-xs py-0.5 px-2 text-center" />
                          </div>
                        )}
                        <span className="text-xs tabular-nums text-muted-foreground mt-1">
                          {isSelected ? t("legacy.form.badgeActive") : badgeOption === "NONE" ? t("legacy.form.badgeStandard") : t("legacy.form.badgeRibbon")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Price Options */}
              {hasVariants && (
                <p className="border border-garmin-control bg-muted px-3 py-2 text-xs text-black">
                  {t.rich("legacy.form.variantPricing", {
                    count: formData.variants.length,
                    variant: defaultVariant?.title || "—",
                    price: format.kzt(defaultVariant?.price),
                    link: (chunks) => <button type="button" onClick={() => setActiveTab("variants")} className="font-semibold underline">{chunks}</button>,
                  })}
                </p>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="product-price"
                    className="block text-xs font-semibold text-neutral-600"
                  >
                    {t("legacy.form.price")}
                  </label>
                  <input
                    id="product-price"
                    type="number"
                    step="1"
                    min={0}
                    required={!hasVariants}
                    disabled={hasVariants}
                    aria-invalid={priceError}
                    aria-describedby={priceError ? "product-price-error" : undefined}
                    value={hasVariants ? (defaultVariant?.price ?? 0) : formData.price}
                    onChange={(e) => setFormData({ ...formData, price: Number(e.target.value) })}
                    className={`mt-1 h-9 w-full border bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none rounded-none disabled:bg-neutral-100 disabled:text-neutral-500 ${priceError ? "border-garmin-error" : "border-border"}`}
                  />
                  {priceError && (
                    <p id="product-price-error" role="alert" className="mt-1 text-xs text-garmin-error">
                      {t("legacy.form.priceRequired")}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="product-compare-at"
                    className="block text-xs font-semibold text-neutral-600"
                  >
                    {t("legacy.form.compareAt")}
                  </label>
                  <input
                    id="product-compare-at"
                    type="number"
                    step="1"
                    min={0}
                    disabled={hasVariants}
                    value={(hasVariants ? defaultVariant?.originalPrice : formData.originalPrice) ?? ""}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        originalPrice: e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] text-muted-foreground focus:border-black focus:outline-none rounded-none disabled:bg-neutral-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-600">
                    {t("legacy.form.priceSuffix")}
                  </label>
                  <input
                    type="text"
                    value={formData.priceSuffix}
                    onChange={(e) => setFormData({ ...formData, priceSuffix: e.target.value })}
                    placeholder={t("legacy.form.priceSuffixPlaceholder")}
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none rounded-none"
                  />
                </div>
              </div>

              {/* Stock, Size bucket, Level, Status */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
                  <label
                    htmlFor="product-stock"
                    className="block text-xs font-semibold text-neutral-600"
                  >
                    {t("legacy.form.stock")}
                  </label>
                  <input
                    id="product-stock"
                    type="number"
                    min={0}
                    required={!hasVariants && collection.backend !== "postgres"}
                    disabled={hasVariants || collection.backend === "postgres"}
                    title={collection.backend === "postgres" ? t("legacy.form.stockHint") : undefined}
                    value={hasVariants ? (defaultVariant?.stock ?? 0) : formData.stock}
                    onChange={(e) => setFormData({ ...formData, stock: Number(e.target.value) })}
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none font-semibold rounded-none disabled:bg-neutral-100 disabled:text-neutral-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="product-size-bucket"
                    className="block text-xs font-semibold text-neutral-600"
                  >
                    {t("legacy.form.sizeBucket")}
                  </label>
                  <select
                    id="product-size-bucket"
                    value={formData.caseSize}
                    onChange={(e) => setFormData({ ...formData, caseSize: e.target.value as CaseSize })}
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none rounded-none"
                  >
                    <option value="Small">{t("legacy.form.sizeSmall")}</option>
                    <option value="Medium">{t("legacy.form.sizeMedium")}</option>
                    <option value="Large">{t("legacy.form.sizeLarge")}</option>
                  </select>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {hasVariants && formData.options.some((o) => /size/i.test(o.name) || /size/i.test(o.key))
                      ? t("legacy.form.sizeAuto")
                      : t("legacy.form.sizeRule")}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-600">
                    {t("legacy.form.level")}
                  </label>
                  <select
                    value={formData.level}
                    onChange={(e) => setFormData({ ...formData, level: e.target.value as "Entry" | "Advanced" | "Premium" | "Youth" })}
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none rounded-none"
                  >
                    <option value="Entry">{t("legacy.form.levelEntry")}</option>
                    <option value="Advanced">{t("legacy.form.levelAdvanced")}</option>
                    <option value="Premium">{t("legacy.form.levelPremium")}</option>
                    <option value="Youth">{t("legacy.form.levelYouth")}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-600">
                    {t("fields.status")}
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as ProductStatus })}
                    className="mt-1 h-9 w-full border border-border bg-white px-3 text-[13px] font-medium text-black focus:border-black focus:outline-none rounded-none"
                  >
                    <option value="published">{tc("status.published")}</option>
                    <option value="draft">{tc("status.draft")}</option>
                    <option value="archived">{tc("status.archived")}</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Photos & Description */}
          {activeTab === "media" && (
            <div className="space-y-4">
              <ProductImagesEditor
                images={formData.images}
                defaultImageId={formData.defaultImageId}
                onChange={handleImagesChange}
              />

              {/* Quick Image Presets */}
              <div className="border border-border bg-neutral-50 p-3 rounded-none">
                <p className="text-xs font-semibold text-muted-foreground mb-2">
                  {t("legacy.form.presetImage")}
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "MARQ Captain", src: "/marq/images/marq-spec-captain.png" }, // i18n-ignore: product name
                    { label: "MARQ Damascus", src: "/marq/images/marq-spec-damascus.png" }, // i18n-ignore: product name
                    { label: "MARQ Golfer", src: "/marq/images/marq-spec-carbon-golfer.png" }, // i18n-ignore: product name
                    { label: "MARQ Athlete", src: "/marq/images/marq-spec-carbon-athlete.png" }, // i18n-ignore: product name
                    { label: "fēnix 8 AMOLED", src: "/images/products/1228429.jpg" }, // i18n-ignore: product name
                    { label: "Forerunner 970", src: "/images/products/1462801.jpg" }, // i18n-ignore: product name
                  ].map((preset) => (
                    <button
                      key={preset.src}
                      type="button"
                      disabled={formData.images.some((i) => i.src === preset.src)}
                      onClick={() => {
                        const added: ProductImage = { id: newId("img"), src: preset.src, alt: preset.label, source: "url" };
                        handleImagesChange([...formData.images, added], formData.defaultImageId || added.id);
                      }}
                      className="bg-white border border-border px-3 py-1 text-xs text-neutral-700 hover:border-black hover:text-black transition-colors rounded-none disabled:opacity-40"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-600">
                  {t("legacy.form.description")}
                </label>
                <textarea
                  rows={4}
                  required
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder={t("legacy.form.descriptionPlaceholder")}
                  className="mt-1 w-full border border-border bg-white p-3 text-[13px] text-black focus:border-black focus:outline-none rounded-none"
                />
              </div>

              <OverviewHtmlEditor
                id="product-overview-html"
                label={t("legacy.form.overviewHtml")}
                value={formData.overviewHtml}
                onChange={(overviewHtml) => setFormData((prev) => ({ ...prev, overviewHtml }))}
              />

              {/* Activities Multi-Select */}
              <div>
                <label className="block text-xs font-semibold text-neutral-600 mb-2">
                  {t("legacy.form.activities")}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_ACTIVITIES.map((act) => {
                    const isSelected = formData.activities.includes(act);
                    return (
                      <button
                        key={act}
                        type="button"
                        onClick={() => toggleActivity(act)}
                        className={`px-3 py-1 text-xs font-semibold transition-colors rounded-none ${
                          isSelected
                            ? "bg-black text-white"
                            : "bg-neutral-100 border border-border text-neutral-600 hover:text-black"
                        }`}
                      >
                        {act}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Options & Variants */}
          {activeTab === "variants" && (
            <div className="space-y-6">
              <section aria-labelledby="options-heading" className="space-y-2">
                <div>
                  <h4 id="options-heading" className="font-sans text-sm font-bold text-black">
                    {t("legacy.options.title")}
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {t("legacy.options.hint")}
                  </p>
                </div>
                <OptionsEditor
                  options={formData.options}
                  images={formData.images}
                  onChange={(options) => setFormData((prev) => ({ ...prev, options }))}
                />
              </section>
              <section aria-label={t("fields.variants")} className="border-t border-border pt-4">
                <LegacyVariantsTable
                  options={formData.options}
                  variants={formData.variants}
                  images={formData.images}
                  base={{ sku: formData.sku, price: formData.price, stock: formData.stock }}
                  conflicts={skuConflicts}
                  unpriced={priceBlocked ? unpricedVariants.map((v) => v.id) : []}
                  onChange={(variants) => setFormData((prev) => ({ ...prev, variants }))}
                  productContent={
                    postgresStore
                      ? {
                          specs: formData.specs,
                          specGroups: formData.specGroups,
                          overviewHtml: formData.overviewHtml,
                          inTheBox: formData.inTheBox,
                        }
                      : undefined
                  }
                  onContentRemoved={(variantId, keys) =>
                    setFormData((prev) => ({ ...prev, translations: dropVariantTranslation(prev.translations, variantId, keys) }))
                  }
                />
              </section>
            </div>
          )}

          {/* TAB 4: Tech Specs Key-Value Builder */}
          {activeTab === "specs" && (
            <div className="space-y-4">
              <SpecsBlockEditor
                specs={formData.specs}
                specGroups={formData.specGroups}
                onChange={(next) => setFormData((prev) => ({ ...prev, ...next }))}
                hint={t("legacy.specsHint")}
              />
            </div>
          )}

          {/* TAB 5: In The Box */}
          {activeTab === "box" && (
            <div className="space-y-4">
              <InTheBoxEditor items={formData.inTheBox} onChange={(inTheBox) => setFormData((prev) => ({ ...prev, inTheBox }))} />
            </div>
          )}

          {/* TAB 5: Cross-Selling & Compatible Accessories */}
          {activeTab === "crossSell" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <div>
                  <p className="text-[13px] text-black font-semibold">
                    {t("legacy.crossSell.title")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t.rich("legacy.crossSell.selected", { count: formData.compatibleAccessories.length, b: (chunks) => <span className="text-black font-bold">{chunks}</span> })}
                  </p>
                </div>
                <input
                  type="text"
                  value={accessorySearch}
                  onChange={(e) => setAccessorySearch(e.target.value)}
                  placeholder={t("legacy.crossSell.filterPlaceholder")}
                  className="h-8 w-52 border border-border bg-white px-2.5 text-xs text-black focus:border-black focus:outline-none rounded-none"
                />
              </div>

              <div className="max-h-72 overflow-y-auto space-y-1.5 border border-border bg-neutral-50 p-2 rounded-none">
                {crossSellAvailableProducts.map((prod) => {
                  const isSelected = formData.compatibleAccessories.includes(prod.id);
                  return (
                    <label
                      key={prod.id}
                      className={`flex items-center justify-between p-2.5 text-xs cursor-pointer transition-colors border rounded-none ${
                        isSelected
                          ? "bg-white border-black text-black"
                          : "bg-white border-border text-neutral-700 hover:border-neutral-400"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleCrossSell(prod.id)}
                          className="h-4 w-4 accent-black rounded-none"
                        />
                        <div className="h-9 w-9 relative bg-neutral-50 border border-border p-0.5 shrink-0 overflow-hidden rounded-none">
                          <Image
                            src={prod.image || "/images/products/1228429.jpg"}
                            alt={prod.name}
                            width={36}
                            height={36}
                            className="object-contain"
                          />
                        </div>
                        <div>
                          <p className="font-medium text-black line-clamp-1">{prod.name}</p>
                          <p className="tabular-nums text-xs text-muted-foreground">{prod.sku} · {prod.family}</p>
                        </div>
                      </div>
                      <span className="text-black text-[13px]">
                        {format.amount(prod.price, postgresStore ? "KZT" : prod.currency)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 6: Search & Social SEO */}
          {activeTab === "seo" && (
            <div className="space-y-4">
              <SEOEditor
                type="product"
                nameOrTitle={formData.name}
                defaultDescription={formData.description}
                urlPath={editingProduct ? productPath(editingProduct.productCode ?? editingProduct.id) : productPath(formData.sku || "new-product")}
                image={formData.image}
                category={formData.category}
                specs={formData.specs}
                seoTitle={formData.seoTitle}
                seoDescription={formData.seoDescription}
                focusKeywords={formData.focusKeywords}
                canonicalUrl={formData.canonicalUrl}
                noIndex={formData.noIndex}
                ogImage={formData.ogImage}
                onChange={(updates) => {
                  setFormData((prev) => ({
                    ...prev,
                    ...updates,
                  }));
                }}
              />
            </div>
          )}
          </>
          )}

          {/* Submit Actions */}
          {saveError && (
            <p role="alert" className="flex items-start gap-2 border border-garmin-error bg-white px-3 py-2 text-xs text-garmin-error">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{saveError}</span>
            </p>
          )}
          <div className="flex justify-between items-center pt-4 border-t border-border">
            <div className="flex items-center gap-3">
              {editingProduct && !postgresStore && (
                <button
                  type="button"
                  onClick={() => void handleLegacyDelete(editingProduct)}
                  title={t("legacy.deleteTitle")}
                  className="px-1 py-2 text-xs uppercase font-semibold text-garmin-error hover:underline underline-offset-2 rounded-none"
                >
                  {t("legacy.delete")}
                </button>
              )}
              <span className="text-xs text-muted-foreground">
                {t.rich("legacy.activeTab", {
                  tab: contentLocale === "en" ? t(`legacy.tabNames.${activeTab}`) : t("legacy.activeTranslation", { locale: contentLocale }),
                  b: (chunks) => <span className="font-bold text-black">{chunks}</span>,
                })}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={requestCloseEditor}
                className="px-4 py-2 text-xs uppercase font-semibold text-neutral-600 hover:text-black rounded-none"
              >
                {tc("actions.cancel")}
              </button>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                className="g-btn g-btn--secondary gap-1.5"
              >
                {t("legacy.preview")}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="g-btn g-btn--black disabled:opacity-50"
              >
                {saving ? tc("actions.saving") : editingProduct ? t("legacy.saveChanges") : t("legacy.publish")}
              </button>
            </div>
          </div>
        </form>
      </AdminModal>

      <GarminImportDialog
        open={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        formHasData={formHasData}
        onApply={applyImportedDraft}
      />

      <ProductPreviewModal
        open={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        product={{
          name: formData.name,
          sku: formData.sku,
          family: formData.family,
          description: formData.description,
          badge: formData.badge,
          price: formData.price,
          originalPrice: formData.originalPrice,
          priceSuffix: formData.priceSuffix,
          stock: formData.stock,
          image: formData.image,
          images: formData.images,
          defaultImageId: formData.defaultImageId,
          options: formData.options,
          variants: formData.variants,
          translations: formData.translations,
        }}
        initialLocale={contentLocale}
      />
    </div>
  );
}
