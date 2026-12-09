// Task 2.4 (owner 2026-11-19): the product page keeps the chosen variant in `?variant=<sku>` and shows that
// variant's own Specs, Overview and In the box. Pure helpers shared by the page (server) and the client context.
import type { ProductDetail } from "@/types";

/** The URL parameter that holds the selected variant's SKU on PostgreSQL product pages. */
export const VARIANT_PARAM = "variant";

interface SelectableVariant { id: string; sku: string }

/** Reads `?variant=` from a page's resolved searchParams (the first value when repeated). */
export function variantParam(searchParams: Readonly<Record<string, string | string[] | undefined>>): string | undefined {
  const raw = searchParams[VARIANT_PARAM];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value?.trim() || undefined;
}

/**
 * The variant to show first: the one whose SKU matches `requestedSku` (case-insensitive), else the product's
 * default. The list only holds variants on sale, so an unknown, draft or archived SKU falls back to the default.
 */
export function resolveInitialVariantId(
  variants: readonly SelectableVariant[],
  requestedSku: string | null | undefined,
  defaultId?: string,
): string {
  const wanted = requestedSku?.trim().toLowerCase();
  const match = wanted ? variants.find((v) => v.sku.trim().toLowerCase() === wanted) : undefined;
  if (match) return match.id;
  if (defaultId && variants.some((v) => v.id === defaultId)) return defaultId;
  return variants[0]?.id ?? "";
}

/** `href` with `?variant=<sku>` set; the path, other parameters and the hash are kept. */
export function withVariantParam(href: string, sku: string): string {
  const url = new URL(href);
  url.searchParams.set(VARIANT_PARAM, sku);
  return url.toString();
}

export type VariantTabContent = Pick<ProductDetail, "specs" | "specGroups" | "overviewHtml" | "inTheBox">;

/**
 * What the Specs, Overview and In the box tabs show for the selected variant. Without a PostgreSQL variant the
 * product's own blocks are shown unchanged (legacy JSON CMS). A block the variant inherited empty from an empty
 * product block keeps the page's editorial fallback; an owned empty block stays empty.
 */
export function variantTabContent(product: ProductDetail, variantId: string): VariantTabContent {
  const base: VariantTabContent = {
    specs: product.specs,
    inTheBox: product.inTheBox,
    ...(product.specGroups ? { specGroups: product.specGroups } : {}),
    ...(product.overviewHtml ? { overviewHtml: product.overviewHtml } : {}),
  };
  const commerce = product.commerce;
  const variant = commerce?.variants.find((v) => v.id === variantId);
  if (!commerce || !variant) return base;
  const { content } = variant;
  const inheritedEmpty = (own: readonly unknown[], productBlock: readonly unknown[]) => own.length === 0 && productBlock.length === 0;
  return {
    specs: inheritedEmpty(content.specs, commerce.specs) ? product.specs : content.specs,
    inTheBox: inheritedEmpty(content.inTheBox, commerce.inTheBox) ? product.inTheBox : content.inTheBox,
    ...(content.specGroups.length ? { specGroups: content.specGroups } : {}),
    // Overview: `""` means the variant owns an empty overview (server flag `ownsOverview`): the tab shows nothing.
    // Absent means the variant inherits and the product has none, so the page keeps its product-features fallback.
    ...(variant.ownsOverview || content.overviewHtml ? { overviewHtml: content.overviewHtml } : {}),
  };
}

/** True when the selected variant owns an empty overview (see `variantTabContent`): render nothing. */
export const ownsEmptyOverview = (content: Pick<VariantTabContent, "overviewHtml">): boolean => content.overviewHtml === "";

/**
 * Owner 2026-11-23: the variant a `/p/{code}/{sku}` page shows — the variant on sale whose SKU matches
 * case-insensitively; null for an unknown, draft or archived SKU (that page is a 404, there are no redirects).
 */
export function resolvePageVariant<T extends SelectableVariant>(variants: readonly T[], sku: string): T | null {
  const wanted = sku.trim().toLowerCase();
  return wanted ? variants.find((v) => v.sku.trim().toLowerCase() === wanted) ?? null : null;
}

/**
 * Owner 2026-12-09: the product page heading names what the shopper picked. A variant's "Version" (or "Model")
 * value wins when it is a fuller form of the model name, as garmin.com writes it: "fēnix 8 Pro – MicroLED" for the
 * model "fēnix® 8 Pro". Short values that don't repeat the name ("Pro", "Bundle") would make a poor heading, so then
 * the display name typed for the variant, or else the product name, stays.
 */
const comparable = (text: string) =>
  text.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[®™©]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const VERSION_KEYS = ["version", "model"];

export function productHeading(title: string, variant?: { modelName?: string; options?: Readonly<Record<string, string>> }): string {
  const name = variant?.modelName?.trim() || title;
  for (const key of VERSION_KEYS) {
    const version = variant?.options?.[key]?.trim();
    if (!version) continue;
    const full = comparable(version), base = comparable(name);
    if (base && full.length > base.length && full.includes(base)) return version;
  }
  return name;
}
