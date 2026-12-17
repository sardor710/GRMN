/** Message namespaces that client components read. Server-only namespaces stay off the client. */
export const CLIENT_NAMESPACES: readonly string[] = [
  "Account",
  "ApiErrors",
  "AddressForm",
  "AccountPortal",
  "BlogExplorer",
  "Cart",
  "Checkout",
  "CatalogueGrid",
  "Compare",
  "CompareBar",
  "CookieNotice",
  "Footer",
  "Header",
  "HomeFeatured",
  "HomeHero",
  "HomeSignup",
  "Locations",
  "Newsletter",
  "OrderDetails",
  // 0039 (plan 2026-12-06 M1): the pre-order checkout page.
  "Preorder",
  // Plan 2026-11-27 T5.2: the campaign badge inside <Price> (client cards, product page, compare, accessories).
  "Price",
  "ProductAccessories",
  "ProductBadge",
  "ProductCard",
  "ProductTabs",
  "ProductTop",
  "RequestDialog",
  // Live search results page (search bar + results that follow the words).
  "SearchPage",
];
