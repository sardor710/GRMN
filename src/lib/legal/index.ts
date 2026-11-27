import type { LegalCatalog, LegalLocale, LegalPageContent, LegalSlug } from "./types.ts";
import { LEGAL_EN } from "./pages.en.ts";
import { LEGAL_RU } from "./pages.ru.ts";
import { LEGAL_KK } from "./pages.kk.ts";

export { SELLER, telHref } from "./seller.ts";
export type { LegalBlock, LegalLocale, LegalPageContent, LegalSection, LegalSlug } from "./types.ts";

export const LEGAL_SLUGS: readonly LegalSlug[] = ["about", "contact", "shipping-returns", "payment", "offer", "privacy", "terms"];

const CATALOGS: Record<LegalLocale, LegalCatalog> = { en: LEGAL_EN, ru: LEGAL_RU, kk: LEGAL_KK };

export function getLegalPage(slug: LegalSlug, locale: LegalLocale): LegalPageContent {
  return CATALOGS[locale][slug];
}
