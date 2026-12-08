"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import type { CMSProduct, ProductBadgeOption, ProductStatus } from "@/lib/cms/types";
import { Button, Select, StatusSelect } from "@/components/admin/ui";
import { useTaxonomy } from "@/components/admin/catalog/useTaxonomy";
import { cn } from "@/lib/utils";
import { CategoryPicker } from "../CategoryPicker";
import { SerialSettingField } from "../SerialSettingField";
import { SellingPanel } from "../SellingPanel";
import { SeriesCombobox } from "../SeriesCombobox";
import { withSeries } from "../editor-state";
import { productPath } from "@/lib/catalog/product-url";
import { Field, Section } from "../Field";
import { inputClass } from "../shared";
import { useAdminFormat } from "@/lib/admin/format";
import type { EditorTab, ProductEditorState } from "../useProductEditorState";
import { TranslationBar, missingClass, useLocalizedFields, type LocaleProps } from "../TranslationBar";

const BADGES: ProductBadgeOption[] = ["NONE", "NEW", "SALE", "BEST SELLER", "LIMITED EDITION", "CARBON EDITION", "GARMIN SIGNATURE", "EXCLUSIVE", "POPULAR", "CUSTOMIZABLE"];
const ACTIVITIES = ["Running", "Cycling", "Swimming", "Triathlon", "Hiking", "Golfing", "Diving", "Boating", "Aviation", "Skiing", "Tactical training", "Wellness"];
export const PRODUCT_STATUSES: ProductStatus[] = ["draft", "published", "archived"];

const numberOrNull = (raw: string): number | null => (raw.trim() === "" ? null : Number(raw));
/** Storefront host for the address hint (NEXT_PUBLIC_SITE_URL is inlined at build time). */
const SITE_HOST = (process.env.NEXT_PUBLIC_SITE_URL || "https://garmin.tigr.uz").replace(/^https?:\/\//, "").replace(/\/+$/, "");

export function GeneralTab({ editor, skuConflicts, onOpenTab, locale, onLocale }: { editor: ProductEditorState; skuConflicts: string[]; onOpenTab: (tab: EditorTab) => void } & LocaleProps) {
  if (locale !== "en") return <GeneralTranslation editor={editor} locale={locale} onLocale={onLocale} />;
  return <GeneralEnglish editor={editor} skuConflicts={skuConflicts} onOpenTab={onOpenTab} locale={locale} onLocale={onLocale} />;
}

/** RU/KZ: only the texts of this tab; prices, categories and filters do not depend on the language. */
function GeneralTranslation({ editor, locale, onLocale }: { editor: ProductEditorState } & LocaleProps) {
  const t = useTranslations("products");
  const { get, set } = useLocalizedFields(editor, locale);
  const name = get(["name"]), description = get(["description"]);
  return (
    <div>
      <TranslationBar editor={editor} window="general" locale={locale} onLocale={onLocale} structural={false} />
      <Section id="general-translation" title={t("general.translationTitle")} description={t("general.translationDescription")}>
        <div className="grid gap-4">
          <Field label={t("fields.name")} htmlFor="product-name-localized">
            <input id="product-name-localized" lang={locale} value={name.value} onChange={(event) => set(["name"], event.target.value)} placeholder={name.fallback} className={cn(inputClass, missingClass(name))} />
          </Field>
          <Field label={t("general.shortDescription")} htmlFor="product-description-localized">
            <textarea id="product-description-localized" lang={locale} rows={4} value={description.value} onChange={(event) => set(["description"], event.target.value)} placeholder={description.fallback} className={cn(inputClass, "h-auto py-2 leading-relaxed", missingClass(description))} />
          </Field>
        </div>
      </Section>
    </div>
  );
}

function GeneralEnglish({ editor, skuConflicts, onOpenTab, locale, onLocale }: { editor: ProductEditorState; skuConflicts: string[]; onOpenTab: (tab: EditorTab) => void } & LocaleProps) {
  const t = useTranslations("products");
  const fmt = useAdminFormat();
  const { form, update, base } = editor;
  const { nodes, retry: reloadTaxonomy } = useTaxonomy();
  // Owner 2026-11-22: series come from Admin ▸ Categories ▸ Series, in that order.
  const series = useMemo(() => (nodes ?? []).filter((node) => node.parentKey === "watch-series").sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)), [nodes]);
  const seriesKeys = useMemo(() => series.map((node) => node.key), [series]);
  const seriesOptions = useMemo(() => series.map((node) => ({ key: node.key, name: node.name })), [series]);
  const currentSeries = form.categories.find((category) => seriesKeys.includes(category.key))?.key ?? "";
  const hasVariants = form.variants.length > 0;
  const skuConflict = skuConflicts.includes(form.sku.trim().toUpperCase());
  const reserved = typeof base.stockReserved === "number" ? base.stockReserved : 0;
  const prices = form.variants.map((variant) => variant.price).filter((price): price is number => price !== null && Number.isFinite(price));
  const stockSum = form.variants.filter((variant) => variant.status !== "archived").reduce((total, variant) => total + (variant.stock || 0), 0);
  // 2026-12-08 (owner): saving without a price is allowed; the shop hides what has no price yet.
  const unpricedCount = hasVariants ? form.variants.filter((variant) => variant.status === "active" && !(Number(variant.price) > 0)).length : form.price !== null && form.price > 0 ? 0 : 1;

  return (
    <div>
    <TranslationBar editor={editor} window="general" locale={locale} onLocale={onLocale} structural={false} />
    <div className="space-y-8">
      <Section id="general-basics" title={t("fields.product")}>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("fields.name")} htmlFor="product-name" required className="md:col-span-2">
            <input id="product-name" value={form.name} onChange={(event) => update({ name: event.target.value })} placeholder={t("general.namePlaceholder")} className={inputClass} />
          </Field>
          <Field label={t("general.productCode")} htmlFor="product-code" hint={form.productCode.trim() ? t("general.productCodeAddress", { address: `${SITE_HOST}${productPath(form.productCode.trim())}`, sku: "<SKU>" }) : t("general.productCodeHint")}>
            <input id="product-code" inputMode="numeric" value={form.productCode} onChange={(event) => update({ productCode: event.target.value.replace(/\s+/g, "") })} placeholder={t("general.codePlaceholder")} className={inputClass} />
          </Field>
          <Field label={t("general.series")} htmlFor="product-series" hint={t("general.seriesHint")}>
            <SeriesCombobox id="product-series" series={seriesOptions} value={currentSeries} onChange={(key) => update({ categories: withSeries(form.categories, key, seriesKeys) })} onCreated={reloadTaxonomy} />
          </Field>
          <Field label={t("general.modelName")} htmlFor="product-family" hint={t("general.modelNameHint")}>
            <input id="product-family" value={form.family} onChange={(event) => update({ family: event.target.value })} placeholder={t("general.familyPlaceholder")} className={inputClass} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t("fields.status")} htmlFor="product-status" hint={form.status === "published" ? t("general.statusPublished") : form.status === "draft" ? t("general.statusDraft") : t("general.statusArchived")}>
              <StatusSelect id="product-status" value={form.status} options={PRODUCT_STATUSES} onChange={(value) => update({ status: value as ProductStatus })} />
            </Field>
            <Field label={t("general.badge")} htmlFor="product-badge">
              <Select id="product-badge" value={form.badge || "NONE"} onChange={(event) => update({ badge: event.target.value })}>
                {(BADGES.includes(form.badge as ProductBadgeOption) ? BADGES : [form.badge as ProductBadgeOption, ...BADGES]).map((badge) => (
                  <option key={badge} value={badge}>{badge === "NONE" ? t("general.noBadge") : badge}</option>
                ))}
              </Select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[13px] text-black md:col-span-2">
            <input type="checkbox" checked={form.isFeatured} onChange={(event) => update({ isFeatured: event.target.checked })} className="h-4 w-4 rounded-none accent-black" />
            {t("general.featured")}
          </label>
        </div>
        <div className="mt-4"><SerialSettingField productId={typeof base.id === "string" ? base.id : undefined} /></div>
        <div className="mt-4"><SellingPanel productId={typeof base.id === "string" ? base.id : undefined} simple={form.variants.length === 0} refresh={base.version} /></div>
      </Section>

      <Section id="general-price" title={t("general.priceStock")} description={hasVariants ? undefined : t("general.priceStockDescription")}>
        {hasVariants ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border border-[#d9d9d9] bg-[#f7f7f7] px-4 py-3 text-[13px]">
            <p>
              {t.rich("general.variantsSummary", { b: (chunks) => <strong>{chunks}</strong>, count: form.variants.length, stock: stockSum, prices: prices.length ? `${fmt.kzt(Math.min(...prices))}${Math.min(...prices) !== Math.max(...prices) ? ` – ${fmt.kzt(Math.max(...prices))}` : ""}` : t("general.noPrices") })}
            </p>
            <Button size="sm" variant="secondary" onClick={() => onOpenTab("variants")}>{t("general.editVariants")}</Button>
            {unpricedCount > 0 && <p className="w-full text-[12px] text-[#555]">{t("general.variantsHiddenHint", { count: unpricedCount })}</p>}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t("general.skuLabel")} htmlFor="product-sku" required error={skuConflict ? t("general.skuConflict") : undefined}>
              <input id="product-sku" value={form.sku} onChange={(event) => update({ sku: event.target.value })} placeholder="010-02905-11" aria-invalid={skuConflict || undefined} className={cn(inputClass, "font-mono", skuConflict && "border-[#c20f2f]")} />
            </Field>
            <Field label={t("general.priceLabel")} htmlFor="product-price" hint={unpricedCount ? t("general.priceHiddenHint") : undefined}>
              <input id="product-price" type="number" inputMode="decimal" min={0} step="1" value={form.price ?? ""} onChange={(event) => update({ price: numberOrNull(event.target.value) })} className={cn(inputClass, "tabular-nums")} />
            </Field>
            <Field label={t("general.compareLabel")} htmlFor="product-compare" hint={t("general.compareHint")}>
              <input id="product-compare" type="number" inputMode="decimal" min={0} step="1" value={form.originalPrice ?? ""} onChange={(event) => update({ originalPrice: numberOrNull(event.target.value) })} className={cn(inputClass, "tabular-nums")} />
            </Field>
            <Field label={t("general.stockOnHand")} htmlFor="product-stock" hint={reserved > 0 ? t("general.stockReserved", { reserved, available: Math.max(0, form.stock - reserved) }) : editor.isNew ? t("general.openingStock") : undefined}>
              <input id="product-stock" type="number" inputMode="numeric" min={0} step="1" value={form.stock} onChange={(event) => update({ stock: Math.max(0, Math.trunc(Number(event.target.value) || 0)) })} className={cn(inputClass, "tabular-nums")} />
            </Field>
            <Field label={t("general.priceSuffix")} htmlFor="product-suffix" hint={t("general.priceSuffixHint")}>
              <input id="product-suffix" value={form.priceSuffix} onChange={(event) => update({ priceSuffix: event.target.value })} className={inputClass} />
            </Field>
          </div>
        )}
        {hasVariants && (
          <div className="mt-4 max-w-xs">
            <Field label={t("general.priceSuffix")} htmlFor="product-suffix" hint={t("general.priceSuffixHint")}>
              <input id="product-suffix" value={form.priceSuffix} onChange={(event) => update({ priceSuffix: event.target.value })} className={inputClass} />
            </Field>
          </div>
        )}
      </Section>

      <Section id="general-categories" title={t("general.categories")} description={t("general.categoriesDescription")}>
        <CategoryPicker value={form.categories} onChange={(categories) => update({ categories })} />
      </Section>

      <Section id="general-description" title={t("general.description")}>
        <Field label={t("general.shortDescription")} htmlFor="product-description" hint={t("general.descriptionHint")}>
          <textarea id="product-description" rows={4} value={form.description} onChange={(event) => update({ description: event.target.value })} className={cn(inputClass, "h-auto py-2 leading-relaxed")} />
        </Field>
      </Section>

      <Section id="general-filters" title={t("general.filters")} description={t("general.filtersDescription")}>
        <div className="space-y-4">
          <fieldset>
            <legend className="mb-2 text-[12px] font-bold text-black">{t("general.activities")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {[...new Set([...ACTIVITIES, ...form.activities])].map((activity) => {
                const on = form.activities.includes(activity);
                return (
                  <button
                    key={activity}
                    type="button"
                    aria-pressed={on}
                    onClick={() => update({ activities: on ? form.activities.filter((item) => item !== activity) : [...form.activities, activity] })}
                    className={cn("h-8 border-2 px-3 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black", on ? "border-black bg-black text-white" : "border-[#ccc] bg-white text-black hover:border-black")}
                  >
                    {activity}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            <Field label={t("general.sizeBucket")} htmlFor="product-size" hint={t("general.sizeHint")}>
              <Select id="product-size" value={form.caseSize} onChange={(event) => update({ caseSize: event.target.value as CMSProduct["caseSize"] })}>
                <option value="Small">{t("general.sizeSmall")}</option>
                <option value="Medium">{t("general.sizeMedium")}</option>
                <option value="Large">{t("general.sizeLarge")}</option>
              </Select>
            </Field>
            <Field label={t("general.level")} htmlFor="product-level">
              <Select id="product-level" value={form.level} onChange={(event) => update({ level: event.target.value as CMSProduct["level"] })}>
                <option value="Entry">{t("general.levelEntry")}</option>
                <option value="Advanced">{t("general.levelAdvanced")}</option>
                <option value="Premium">{t("general.levelPremium")}</option>
                <option value="Youth">{t("general.levelYouth")}</option>
              </Select>
            </Field>
          </div>
        </div>
      </Section>
    </div>
    </div>
  );
}
