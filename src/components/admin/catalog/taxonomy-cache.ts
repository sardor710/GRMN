import type { TaxonomyNode } from "../../../contracts/admin-catalog.ts";
// Type only: a runtime import would pull category-api (and fetch helpers) into the unit test that loads this file.
import type { CategoryTree } from "../categories/category-api.ts";

// The category tree changes rarely: one request per page load is shared by the list filter, the editor
// and the quick-edit drawer. Admin ▸ Categories calls invalidateTaxonomy() after every write, and the request
// revalidates with the server (ETag → cheap 304), so new series and accessory types show at once (2026-11-22).
let cached: TaxonomyNode[] | null = null;

/** A failed tree load. The message stays English (logs, non-React callers); `reason` lets screens translate it. */
// No constructor parameter properties: unit tests load this file with Node's type stripping.
export class TaxonomyLoadError extends Error {
  readonly reason: "postgres" | "http" | "invalid";
  readonly status?: number;
  constructor(message: string, reason: "postgres" | "http" | "invalid", status?: number) {
    super(message);
    this.name = "TaxonomyLoadError";
    this.reason = reason;
    this.status = status;
  }
}

let inflight: Promise<TaxonomyNode[]> | null = null;

export function loadTaxonomy(force = false): Promise<TaxonomyNode[]> {
  if (cached && !force) return Promise.resolve(cached);
  if (inflight && !force) return inflight;
  inflight = fetch("/api/admin/catalog/taxonomy", { cache: "no-cache" })
    .then(async (response) => {
      if (!response.ok) throw response.status === 501
        ? new TaxonomyLoadError("Categories need the PostgreSQL catalog.", "postgres", 501)
        : new TaxonomyLoadError(`Categories could not be loaded (HTTP ${response.status}).`, "http", response.status);
      const body = (await response.json()) as { categories?: TaxonomyNode[] };
      if (!Array.isArray(body.categories)) throw new TaxonomyLoadError("Invalid category response", "invalid");
      cached = body.categories;
      return cached;
    })
    .finally(() => { inflight = null; });
  return inflight;
}

// The Categories tree (menu, accessories, series, targets) that Admin ▸ Categories edits; the product editor's
// category picker reads the same copy, so one request serves both (2026-12-17). Its endpoint answers no-store.
let cachedTree: CategoryTree | null = null;
let inflightTree: Promise<CategoryTree> | null = null;

export function loadCategoryTree(force = false): Promise<CategoryTree> {
  if (cachedTree && !force) return Promise.resolve(cachedTree);
  if (inflightTree && !force) return inflightTree;
  const request: Promise<CategoryTree> = fetch("/api/admin/catalog/categories", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw response.status === 501
        ? new TaxonomyLoadError("Categories need the PostgreSQL catalog.", "postgres", 501)
        : new TaxonomyLoadError(`Categories could not be loaded (HTTP ${response.status}).`, "http", response.status);
      const body = (await response.json()) as Partial<CategoryTree> | null;
      if (!body || !Array.isArray(body.menu)) throw new TaxonomyLoadError("Invalid category response", "invalid");
      const tree = body as CategoryTree;
      // invalidateTaxonomy() during the request means this answer may already be stale: hand it out, do not keep it.
      if (inflightTree === request) cachedTree = tree;
      return tree;
    })
    .finally(() => { if (inflightTree === request) inflightTree = null; });
  inflightTree = request;
  return request;
}

/** The Categories tree already in memory, if any. */
export const cachedCategoryTree = (): CategoryTree | null => cachedTree;

/** Drops the shared taxonomy and Categories tree so the next read fetches it again (called after Admin ▸ Categories writes). */
export function invalidateTaxonomy(): void { cached = null; cachedTree = null; inflightTree = null; }

/** The tree already in memory, if any. */
export const cachedTaxonomy = (): TaxonomyNode[] | null => cached;
