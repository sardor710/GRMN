"use client";

import { Fragment, useMemo, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import type { ProductDetail } from "@/types";
import { ProductOverview } from "@/components/product/ProductOverview";
import { ProductAccessories } from "@/components/product/ProductAccessories";
import { CompatibleDevices } from "@/components/product/CompatibleDevices";
import { OverviewContent } from "@/components/product/OverviewContent";
import { useProductVariant } from "@/components/product/ProductVariantContext";
import { ownsEmptyOverview, variantTabContent } from "@/lib/catalog/variant-selection";

/** Tab ids in the owner's order (2026-12-09: no Maps tab); labels are `ProductTabs.tabs.<id>` messages. */
const TABS = ["overview", "specs", "inTheBox", "compatible", "accessories"] as const;
type Tab = (typeof TABS)[number];

/** Tab label type (ProductTabs.spec.md): 14/21, 600, uppercase, .28px tracking. */
const tabType = "text-[14px] font-semibold uppercase leading-[21px] tracking-[0.28px] text-black";

export function ProductTabs({ product: base }: { product: ProductDetail }) {
  const t = useTranslations("ProductTabs");
  const [chosenTab, setTab] = useState<Tab>("overview");
  // Below 1024 garmin.com closes the open accordion row when it is tapped again; the desktop bar always shows a tab.
  const [collapsed, setCollapsed] = useState(false);
  const openTab = (id: Tab) => { setTab(id); setCollapsed(false); };
  // Task 2.4: Specs, Overview and In the box follow the selected variant (the open tab stays open on a switch).
  // The Accessories tab lists what fits that variant (product_compatibility).
  const { selectedVariantId } = useProductVariant();
  const product = useMemo<ProductDetail>(() => {
    const content = variantTabContent(base, selectedVariantId);
    return { ...base, specs: content.specs, inTheBox: content.inTheBox, specGroups: content.specGroups, overviewHtml: content.overviewHtml };
  }, [base, selectedVariantId]);

  // Owner 2026-12-09: a tab with nothing to show is hidden. Accessories and Compatible Devices come from
  // product_compatibility (legacy JSON products have none, so neither tab shows).
  const commerce = product.commerce;
  const compatibleAccessories = commerce?.compatibleAccessories ?? [];
  const devices = commerce?.compatibleDevices ?? [];
  // No in-the-box list on the product or any variant hides its tab (no preset contents). A variant that owns an empty
  // list keeps the tab (it shows nothing), so a variant switch never closes the open tab.
  const hasBox = base.inTheBox.length > 0 || Boolean(base.commerce?.variants.some((v) => v.content?.inTheBox?.length));
  // Overview and Specs follow the same rule: shown when the product or any variant has some (or the page has its
  // product-features fallback), so a variant switch never closes the open tab.
  const variantContent = base.commerce?.variants.map((v) => v.content).filter(Boolean) ?? [];
  const hasOverview = base.id === "1228429" || Boolean(base.overviewHtml?.trim()) || base.features.length > 0 ||
    variantContent.some((c) => Boolean(c?.overviewHtml?.trim()));
  const hasSpecs = base.specs.length > 0 || Boolean(base.specGroups?.some((g) => g.items.length > 0)) ||
    variantContent.some((c) => Boolean(c?.specs?.length || c?.specGroups?.some((g) => g.items.length > 0)));
  const shown: Record<Tab, boolean> = {
    overview: hasOverview,
    specs: hasSpecs,
    inTheBox: hasBox,
    compatible: devices.length > 0,
    accessories: compatibleAccessories.length > 0,
  };
  const tabs = TABS.filter((id) => shown[id]);
  const tab: Tab | undefined = tabs.includes(chosenTab) ? chosenTab : tabs[0];

  // Overviews imported with garmin.com's layout blocks (banners, sections) run edge to edge like garmin.com;
  // older imports are plain flowing HTML and keep the narrow reading column.
  const fullBleedHtml = /class="ov-(?:banner|section)/.test(product.overviewHtml || "");
  // A variant that owns an empty overview shows nothing (no fallback to the product's features).
  const emptyOverview = ownsEmptyOverview(product);
  const isRichOverview = tab === "overview" && !emptyOverview && ((product.id === "1228429" && !product.overviewHtml) || fullBleedHtml);

  const panelClass = isRichOverview ? "w-full" : "mx-auto w-full max-w-[1280px] px-4 py-12";
  const body = (
    <>
      {tab === "overview" && !emptyOverview && (
        product.id === "1228429" && !product.overviewHtml ? (
          <ProductOverview product={product} />
        ) : fullBleedHtml ? (
          /* overviewHtml is sanitized with an allowlist on import, on every admin save and on read */
          <OverviewContent html={product.overviewHtml || ""} />
        ) : product.overviewHtml ? (
          <div className="mx-auto max-w-[1080px] py-8">
            {/* overviewHtml is sanitized with an allowlist on import, on every admin save and on read */}
            <OverviewContent html={product.overviewHtml} />
          </div>
        ) : (
          <div className="mx-auto max-w-[1080px] py-8">
            <DefaultOverview product={product} />
          </div>
        )
      )}
      {tab === "specs" && (
        <div className="mx-auto max-w-[711px]">
          <Specs product={product} />
        </div>
      )}
      {tab === "inTheBox" && (
        <div className={product.inTheBoxItems?.some((item) => item.image) ? "mx-auto max-w-[1080px]" : "mx-auto max-w-[711px]"}>
          <InTheBox product={product} />
        </div>
      )}
      {tab === "accessories" && (
        <div className="mx-auto max-w-[1280px]">
          <ProductAccessories accessories={compatibleAccessories} variantId={selectedVariantId || commerce?.selectedVariantId} />
        </div>
      )}
      {tab === "compatible" && (
        <div className="mx-auto max-w-[1080px]">
          <CompatibleDevices devices={devices} />
        </div>
      )}
    </>
  );

  if (!tab) return null;

  return (
    <section className="mt-8">
      {/* Tab bar (≥1024): #E5E5E5, items centred, 4px black underline on the active and hovered tab; not sticky */}
      <nav data-product-tabs aria-label={t("label")} className="hidden bg-garmin-tab lg:block">
        <ul className="m-0 flex list-none justify-center px-14">
          {tabs.map((id) => (
            <li key={id} className="mx-4">
              <button
                type="button"
                aria-current={tab === id ? "true" : undefined}
                aria-controls="product-tab-panel"
                onClick={() => openTab(id)}
                className={`${tabType} whitespace-nowrap border-black px-[14px] py-7 transition-colors active:text-garmin-black-hover ${
                  tab === id ? "border-b-4" : "hover:border-b-4"
                }`}
              >
                {t(`tabs.${id}`)}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {/* One layout at every width, so the server render, first paint and resize are identical (no JS media query).
          Below 1024 every tab is an accordion row (50px, #DCDCDC rule, chevron); from 1024 the rows are hidden and the
          single body, rendered right after the open tab's row (WCAG 2.4.3 focus order), sits under the tab bar. */}
      <div className="border-b border-[#DCDCDC] lg:border-0">
        {tabs.map((id) => {
          const selected = tab === id;
          const open = selected && !collapsed;
          return (
            <Fragment key={id}>
              <button
                id={`product-tab-row-${id}`}
                type="button"
                aria-expanded={open}
                aria-controls={open ? "product-tab-panel" : undefined}
                onClick={() => (open ? setCollapsed(true) : openTab(id))}
                className={`${tabType} flex h-[50px] w-full items-center justify-between border-t border-[#DCDCDC] px-7 py-[14px] text-left lg:hidden`}
              >
                {t(`tabs.${id}`)}
                <svg viewBox="0 0 18.2 11.2" aria-hidden="true" className={`h-[9px] w-[14px] shrink-0 fill-black ${open ? "rotate-180" : ""}`}>
                  <path d="M9.1 11.2L0 2.2 2.2 0l6.9 7L16 0l2.2 2.2-9.1 9z" />
                </svg>
              </button>
              {selected && (
                /* Collapsing the mobile row hides the panel below 1024 only; the desktop tab always shows its body. */
                <div id="product-tab-panel" role="region" aria-labelledby={`product-tab-row-${id}`} className={collapsed ? `hidden lg:block ${panelClass}` : panelClass}>{body}</div>
              )}
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}

function DefaultOverview({ product }: { product: ProductDetail }) {
  return (
    <div className="space-y-16">
      {product.features.map((f, i) => (
        <div
          key={f.title}
          className={`flex flex-col items-center gap-8 md:flex-row ${
            i % 2 === 1 ? "md:flex-row-reverse" : ""
          }`}
        >
          {f.image ? (
            <div className="relative aspect-[4/3] w-full md:w-1/2">
              <Image src={f.image} alt={f.title} fill sizes="(max-width:768px) 100vw, 520px" className="object-cover" />
            </div>
          ) : (
            <div className="hidden md:block md:w-1/2" />
          )}
          <div className="w-full md:w-1/2">
            <h2 className="g-heading g-h2 text-black">{f.title}</h2>
            <p className="mt-4 text-[16px] leading-[24px] text-black">{f.body}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Specs table (ProductTabs.spec.md): one table per group, 50/50 columns, grey 12px uppercase labels, centred values. */
function SpecTable({ title, rows }: { title?: string; rows: { label: string; value: string }[] }) {
  return (
    <table className="mb-4 w-full table-fixed border-collapse text-[12px] leading-[18px]">
      {title && (
        <thead>
          <tr>
            <td colSpan={2} className="border-b border-[#DDDDDD] bg-white p-0">
              <h3 className="g-heading g-h4 m-0 mb-4 text-left text-black">{title}</h3>
            </td>
          </tr>
        </thead>
      )}
      <tbody>
        {rows.map((s, i) => (
          <tr key={`${s.label}-${i}`}>
            <th scope="row" className="w-1/2 border-y border-garmin-control bg-[#F2F2F2] px-4 py-2 text-left font-bold uppercase tracking-[-0.2px] text-black">
              {s.label}
            </th>
            <td className="w-1/2 border-y border-garmin-control bg-white p-4 text-center font-light text-black">{s.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Specs({ product }: { product: ProductDetail }) {
  const t = useTranslations("ProductTabs");
  return (
    <div>
      <h2 className="sr-only">{t("tabs.specs")}</h2>
      {product.specGroups?.length
        ? product.specGroups.map((group) => <SpecTable key={group.title} title={group.title} rows={group.items} />)
        : <SpecTable rows={product.specs} />}
    </div>
  );
}

function InTheBox({ product }: { product: ProductDetail }) {
  const t = useTranslations("ProductTabs");
  // Photo tiles when the box contents have photos (garmin.com import or the editor) and the list shown is the
  // product's own; a variant with its own in-the-box list gets the plain list.
  const items = product.inTheBoxItems?.filter((item) => item.label.trim()) ?? [];
  const sameList = items.length === product.inTheBox.length && items.every((item, index) => item.label === product.inTheBox[index]);
  if (sameList && items.some((item) => item.image)) {
    return (
      <div>
        <h2 className="sr-only">{t("tabs.inTheBox")}</h2>
        <ul className="m-0 grid list-none grid-cols-2 gap-x-6 gap-y-8 p-0 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((item, index) => (
            <li key={`${item.label}-${index}`} className="text-center">
              <div className="relative flex aspect-square items-center justify-center bg-white">
                {item.image ? (
                  <Image src={item.image} alt="" fill sizes="(max-width:640px) 45vw, (max-width:1024px) 30vw, 250px" className="object-contain" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-black" aria-hidden="true" />
                )}
              </div>
              <p className="mt-3 text-[16px] leading-[24px] text-black">{item.label}</p>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div>
      <h2 className="sr-only">{t("tabs.inTheBox")}</h2>
      <ul className="m-0 list-disc space-y-2 pl-5 text-[16px] leading-[24px] text-black">
        {product.inTheBox.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
