// Search hit → the `Product` the catalogue card renders, and the card's link.
import type { SearchHit, SearchLocale } from "../../contracts/search.ts";
import { productPath } from "../catalog/product-url.ts";
import { minorToMajor } from "../money.ts";
import type { Product } from "../../types/index.ts";

/** The card link: the matched variant when the query picked options, else the product page (no locale prefix). */
export function searchHitHref(hit: SearchHit): string {
  return productPath(hit.productCode, hit.sku);
}

// `locale` is part of the contract: hit names are already in the requested locale, so nothing here depends on it yet.
export function searchHitToProduct(hit: SearchHit, locale: SearchLocale): Product {
  void locale;
  return {
    id: hit.productCode,
    productCode: hit.productCode,
    name: hit.name,
    image: hit.image ?? "",
    price: minorToMajor(String(hit.amountMinor)),
    ...(hit.compareAtMinor !== null ? { compareAt: minorToMajor(String(hit.compareAtMinor)) } : {}),
    currency: "KZT",
    // 0037: a 0 price is only the hidden price of a request-only model (the card then shows "Price on request").
    availability: hit.amountMinor === 0 ? "request" : hit.available ? "available" : "out_of_stock",
    purchasable: hit.available,
    family: "",
    description: "",
    activities: [],
    level: "Unknown",
    caseSize: "Unknown",
  };
}
