// Client-side shapes and loaders for Admin ▸ Discounts (owner 2026-11-27, plan
// docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md M7). The server DTOs live in src/server/pricing/*-admin.ts
// and src/server/customers/groups-admin.ts; they are mirrored here so no server module reaches the browser bundle.

export type TargetScope = "all" | "categories" | "products";
export type CategoryKind = "catalog" | "accessory" | "group";

/** What a discount (or a group rule) applies to. Whole products include SKUs added later; single SKUs only themselves. */
export interface TargetValue {
  scope: TargetScope;
  categoryIds: string[];
  productIds: string[];
  variantIds: string[];
}

export interface TargetCategory { id: string; name: string; parentId: string | null; kind: CategoryKind }
export interface TargetVariant { id: string; sku: string; name: string }
export interface TargetProduct { id: string; name: string; productCode: string | null; variants: TargetVariant[] }
export interface DiscountTargets { categories: TargetCategory[]; products: TargetProduct[] }

export interface CustomerOption { userId: string; name: string; phone: string | null }
export interface GroupOption { id: string; name: string }

export const EMPTY_TARGET: TargetValue = { scope: "all", categoryIds: [], productIds: [], variantIds: [] };

/** A translator of the admin "discounts" catalog (next-intl's `t`), for helpers that are not components. */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

/**
 * The server's `{ error: { message } }` (or a plain string) as one readable line. `conflict` is the 409 text in the
 * admin language; callers that do not pass it get the English one.
 */
export async function responseError(response: Response, fallback: string, conflict = "This record changed. Reload before saving."): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: { message?: string } | string } | null;
  const message = typeof data?.error === "string" ? data.error : data?.error?.message;
  return message || (response.status === 409 ? conflict : fallback);
}

let targetsRequest: Promise<DiscountTargets> | null = null;

/**
 * The picker data, shared by every picker and scope summary. A picker asks for `fresh` data when it mounts, so a
 * product added since the last load is offered (and a saved target on it is never pruned as unknown); summaries reuse
 * the latest answer.
 */
export function loadDiscountTargets({ fresh = false }: { fresh?: boolean } = {}): Promise<DiscountTargets> {
  if (!targetsRequest || fresh) {
    const request: Promise<DiscountTargets> = fetch("/api/admin/discounts/targets")
      .then(async response => {
        // An empty message means "unavailable": the picker shows that in the admin language.
        if (!response.ok) throw new Error(await responseError(response, ""));
        const data = (await response.json()) as Partial<DiscountTargets>;
        if (!Array.isArray(data.categories) || !Array.isArray(data.products)) throw new Error("");
        return { categories: data.categories, products: data.products };
      })
      .catch(error => {
        if (targetsRequest === request) targetsRequest = null;
        throw error;
      });
    targetsRequest = request;
    return request;
  }
  return targetsRequest;
}

/** Drops ids that are no longer offered (archived products, SKUs or categories), so a save is not refused for them. */
export function pruneTarget(value: TargetValue, targets: DiscountTargets): TargetValue {
  const categories = new Set(targets.categories.map(c => c.id));
  const products = new Set(targets.products.map(p => p.id));
  const variants = new Set(targets.products.flatMap(p => p.variants.map(v => v.id)));
  return {
    scope: value.scope,
    categoryIds: value.categoryIds.filter(id => categories.has(id)),
    productIds: value.productIds.filter(id => products.has(id)),
    variantIds: value.variantIds.filter(id => variants.has(id)),
  };
}

export function sameTarget(a: TargetValue, b: TargetValue): boolean {
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((id, i) => id === y[i]);
  return a.scope === b.scope && same(a.categoryIds, b.categoryIds) && same(a.productIds, b.productIds) && same(a.variantIds, b.variantIds);
}

/** A one-line description of a target for lists, e.g. "fēnix 9 (whole) · 2 SKUs"; `t` reads `discounts.summary.*`. */
export function describeTarget(value: TargetValue, targets: DiscountTargets | null, t: Translate): string {
  if (value.scope === "all") return t("entireCatalogue");
  if (value.scope === "categories") {
    if (!value.categoryIds.length) return t("noCategories");
    const names = targets ? value.categoryIds.map(id => targets.categories.find(c => c.id === id)?.name).filter(Boolean) : [];
    return names.length ? t("categories", { names: names.join(", ") }) : t("categoryCount", { count: value.categoryIds.length });
  }
  if (!value.productIds.length && !value.variantIds.length) return t("noProducts");
  if (!targets) return [value.productIds.length ? t("productCount", { count: value.productIds.length }) : "", value.variantIds.length ? t("skuCount", { count: value.variantIds.length }) : ""].filter(Boolean).join(" · ");
  const parts: string[] = [];
  let unknown = 0;
  for (const id of value.productIds) {
    const product = targets.products.find(p => p.id === id);
    if (product) parts.push(t("whole", { name: product.name }));
    else unknown++;
  }
  const allVariants = targets.products.flatMap(p => p.variants);
  const skus: string[] = [];
  for (const id of value.variantIds) {
    const sku = allVariants.find(v => v.id === id)?.sku;
    if (sku) skus.push(sku);
    else unknown++;
  }
  if (skus.length) parts.push(skus.length <= 3 ? skus.join(", ") : t("skuCount", { count: skus.length }));
  // Archived (or not yet loaded) products and SKUs are still counted, never shown as "nothing chosen".
  if (unknown) parts.push(t("otherItems", { count: unknown }));
  return parts.join(" · ");
}

/** "2026-11-27" for a date input, from an ISO timestamp (local date). */
export function dateInput(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayInput(): string {
  return dateInput(new Date().toISOString());
}
