"use client";

import type {
  ProductImage,
  ProductOption,
  ProductSpecItem,
  ProductTranslatable,
  ProductVariant,
  SpecGroup,
  Translations,
} from "@/lib/cms/types";
import { SharedAcrossLanguages } from "@/components/admin/LocaleTabs";
import { TranslationField } from "@/components/admin/TranslationField";
import { getOverlayString, setOverlayValue, type OverlayPath } from "@/lib/cms/translation-edit";
import { useTranslations } from "next-intl";
import { useStatusLabel } from "@/components/admin/ui";
import { useAdminFormat } from "@/lib/admin/format";
import { labelClass } from "./shared";

export type ProductTranslations = Translations<ProductTranslatable>;

/** The English form state the RU/KK tab reads (sources, ids and shared fields). */
export interface TranslatableProductForm {
  name: string;
  sku: string;
  price: number;
  stock: number;
  status: string;
  description: string;
  priceSuffix: string;
  overviewHtml: string;
  seoTitle: string;
  seoDescription: string;
  specs: ProductSpecItem[];
  specGroups: SpecGroup[];
  inTheBox: string[];
  images: ProductImage[];
  options: ProductOption[];
  variants: ProductVariant[];
}

interface ProductTranslationPanelProps {
  locale: "ru" | "kk";
  product: TranslatableProductForm;
  translations: ProductTranslations;
  onChange: (next: ProductTranslations) => void;
}

const sectionClass = "space-y-3 border border-border p-4";
const sectionTitle = "text-xs font-semibold text-black";

export function ProductTranslationPanel({ locale, product, translations, onChange }: ProductTranslationPanelProps) {
  const t = useTranslations("products");
  const { kzt } = useAdminFormat();
  const statusLabel = useStatusLabel();
  const get = (path: OverlayPath) => getOverlayString(translations, locale, path);
  const set = (path: OverlayPath) => (value: string) => onChange(setOverlayValue(translations, locale, path, value));
  const hasVariants = product.variants.length > 0;
  const defaultVariant = product.variants.find((v) => v.isDefault) || product.variants[0];

  return (
    <div className="space-y-5">
      {/* Shared, read-only */}
      <section className="space-y-2 border border-dashed border-border bg-neutral-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={sectionTitle}>{t("translation.sharedFields")}</h3>
          <SharedAcrossLanguages />
        </div>
        <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div>
            <dt className={labelClass}>SKU</dt>
            <dd className="mt-1 tabular-nums text-black">{product.sku || "—"}</dd>
          </div>
          <div>
            <dt className={labelClass}>{t("translation.price")}</dt>
            <dd className="mt-1 text-black">{kzt(hasVariants ? defaultVariant?.price : product.price)}</dd>
          </div>
          <div>
            <dt className={labelClass}>{t("fields.stock")}</dt>
            <dd className="mt-1 text-black">{hasVariants ? defaultVariant?.stock ?? 0 : product.stock}</dd>
          </div>
          <div>
            <dt className={labelClass}>{t("fields.status")}</dt>
            <dd className="mt-1 text-black">{statusLabel(product.status)}</dd>
          </div>
        </dl>
        {product.images.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1" aria-label={t("translation.sharedPhotos")}>
            {product.images.slice(0, 12).map((img) => (
              // eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of uploaded/imported paths
              <img key={img.id} src={img.src} alt="" className="h-12 w-12 border border-border bg-white object-contain p-0.5" />
            ))}
            {product.images.length > 12 && (
              <span className="self-center text-xs text-muted-foreground">{t("translation.morePhotos", { count: product.images.length - 12 })}</span>
            )}
          </div>
        )}
      </section>

      <section className={sectionClass}>
        <h3 className={sectionTitle}>{t("translation.titleDescription")}</h3>
        <TranslationField label={t("translation.productTitle")} field="name" value={get(["name"])} source={product.name} onChange={set(["name"])} />
        <TranslationField
          label={t("translation.shortDescription")}
          field="description"
          multiline
          rows={3}
          value={get(["description"])}
          source={product.description}
          onChange={set(["description"])}
        />
        <TranslationField
          label={t("translation.priceSuffix")}
          field="priceSuffix"
          value={get(["priceSuffix"])}
          source={product.priceSuffix}
          onChange={set(["priceSuffix"])}
        />
        <TranslationField
          label={t("translation.overviewHtml")}
          field="overviewHtml"
          multiline
          rows={8}
          mono
          value={get(["overviewHtml"])}
          source={product.overviewHtml}
          onChange={set(["overviewHtml"])}
        />
      </section>

      <section className={sectionClass}>
        <h3 className={sectionTitle}>{t("translation.searchSocial")}</h3>
        <TranslationField label={t("translation.seoTitle")} field="seoTitle" value={get(["seoTitle"])} source={product.seoTitle} onChange={set(["seoTitle"])} />
        <TranslationField
          label={t("translation.seoDescription")}
          field="seoDescription"
          multiline
          rows={3}
          value={get(["seoDescription"])}
          source={product.seoDescription}
          onChange={set(["seoDescription"])}
        />
      </section>

      {product.options.length > 0 && (
        <section className={sectionClass}>
          <h3 className={sectionTitle}>{t("translation.options")}</h3>
          {product.options.map((option) => (
            <div key={option.id} className="space-y-2">
              <TranslationField
                label={t("translation.optionName", { name: option.name })}
                field="optionNames"
                value={get(["optionNames", option.id])}
                source={option.name}
                onChange={set(["optionNames", option.id])}
              />
              <div className="grid grid-cols-1 gap-2 pl-4 sm:grid-cols-2">
                {option.values.map((value) => (
                  <TranslationField
                    key={value.id}
                    compact
                    label={t("translation.optionValue", { option: option.name, value: value.label })}
                    field="valueLabels"
                    value={get(["valueLabels", value.id])}
                    source={value.label}
                    onChange={set(["valueLabels", value.id])}
                  />
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {product.variants.length > 0 && (
        <details className={sectionClass}>
          <summary className={`${sectionTitle} cursor-pointer`}>{t("translation.variantTitles", { count: product.variants.length })}</summary>
          <div className="grid grid-cols-1 gap-2 pt-2">
            {product.variants.map((variant) => (
              <TranslationField
                key={variant.id}
                compact
                label={t("translation.variantTitle", { sku: variant.sku, title: variant.title })}
                field="variantTitles"
                value={get(["variantTitles", variant.id])}
                source={variant.title}
                onChange={set(["variantTitles", variant.id])}
              />
            ))}
          </div>
        </details>
      )}

      {product.images.length > 0 && (
        <details className={sectionClass}>
          <summary className={`${sectionTitle} cursor-pointer`}>{t("translation.photoAlts", { count: product.images.length })}</summary>
          <div className="space-y-2 pt-2">
            {product.images.map((img) => (
              <div key={img.id} className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail */}
                <img src={img.src} alt="" className="h-8 w-8 shrink-0 border border-border object-contain" />
                <div className="flex-1">
                  <TranslationField
                    compact
                    label={t("translation.altFor", { photo: img.alt || img.id })}
                    field="imageAlts"
                    value={get(["imageAlts", img.id])}
                    source={img.alt}
                    onChange={set(["imageAlts", img.id])}
                  />
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      {product.inTheBox.length > 0 && (
        <section className={sectionClass}>
          <h3 className={sectionTitle}>{t("fields.inTheBox")}</h3>
          {product.inTheBox.map((item, i) => (
            <TranslationField
              key={i}
              compact
              label={t("translation.boxRow", { row: i + 1, item })}
              field="inTheBox"
              value={get(["inTheBox", i])}
              source={item}
              onChange={set(["inTheBox", i])}
            />
          ))}
        </section>
      )}

      {product.specs.length > 0 && (
        <details className={sectionClass}>
          <summary className={`${sectionTitle} cursor-pointer`}>{t("translation.techSpecs", { count: product.specs.length })}</summary>
          <div className="space-y-2 pt-2">
            {product.specs.map((spec, i) => (
              <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <TranslationField
                  compact
                  label={t("translation.specLabel", { row: i + 1, text: spec.label })}
                  field="label"
                  value={get(["specs", i, "label"])}
                  source={spec.label}
                  onChange={set(["specs", i, "label"])}
                />
                <TranslationField
                  compact
                  label={t("translation.specValue", { row: i + 1, text: spec.value })}
                  field="value"
                  value={get(["specs", i, "value"])}
                  source={spec.value}
                  onChange={set(["specs", i, "value"])}
                />
              </div>
            ))}
          </div>
        </details>
      )}

      {product.specGroups.length > 0 && (
        <details className={sectionClass}>
          <summary className={`${sectionTitle} cursor-pointer`}>{t("translation.groupedSpecs", { count: product.specGroups.length })}</summary>
          <div className="space-y-4 pt-2">
            {product.specGroups.map((group, g) => (
              <div key={g} className="space-y-2">
                <TranslationField
                  compact
                  label={t("translation.specSection", { section: g + 1, title: group.title })}
                  field="title"
                  value={get(["specGroups", g, "title"])}
                  source={group.title}
                  onChange={set(["specGroups", g, "title"])}
                />
                <div className="space-y-1 pl-4">
                  {group.items.map((item, i) => (
                    <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <TranslationField
                        compact
                        label={t("translation.groupRowLabel", { group: group.title, row: i + 1, text: item.label })}
                        field="label"
                        value={get(["specGroups", g, "items", i, "label"])}
                        source={item.label}
                        onChange={set(["specGroups", g, "items", i, "label"])}
                      />
                      <TranslationField
                        compact
                        label={t("translation.groupRowValue", { group: group.title, row: i + 1, text: item.value })}
                        field="value"
                        value={get(["specGroups", g, "items", i, "value"])}
                        source={item.value}
                        onChange={set(["specGroups", g, "items", i, "value"])}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
