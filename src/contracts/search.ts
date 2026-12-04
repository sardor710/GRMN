// Smart search contract. The pure engine (`src/lib/search/engine.ts`) indexes `SearchDoc`s and answers with a `SearchResponse`.
// Prices are minor units (1 ₸ = 100). Hits carry no href: consumers build it with `productPath(productCode, sku)`.

export type SearchLocale = "en" | "ru" | "kk";

export interface SearchVariantDoc {
  sku: string;
  /** Option value labels, all locales (size, colour, display…). */
  labels: string[];
  amountMinor: number;
  compareAtMinor: number | null;
  available: boolean;
  image: string | null;
}

export interface SearchCategoryDoc {
  slug: string;
  names: Record<SearchLocale, string>;
}

export interface SearchDoc {
  productId: string;
  productCode: string;
  kind: "device" | "accessory";
  names: Record<SearchLocale, string>;
  family: string | null;
  categories: SearchCategoryDoc[];
  words: Record<SearchLocale, string[]>;
  variants: SearchVariantDoc[];
}

export interface SearchHit {
  productCode: string;
  /** Set only when the query picked options. */
  sku: string | null;
  /** In the requested locale. */
  name: string;
  image: string | null;
  amountMinor: number;
  compareAtMinor: number | null;
  available: boolean;
  kind: "device" | "accessory";
}

export interface SearchResponse {
  query: string;
  hits: SearchHit[];
  /** At most 5. */
  completions: string[];
  /** At most 3. */
  categories: { slug: string; name: string }[];
}
