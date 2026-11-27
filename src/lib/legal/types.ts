export type LegalLocale = "en" | "ru" | "kk";

export type LegalSlug = "about" | "contact" | "shipping-returns" | "payment" | "offer" | "privacy" | "terms";

/** `requisites`, `contacts` and `cards` are drawn by the page from SELLER / the card logos, so facts live in one place. */
export type LegalBlock =
  | { kind: "p"; text: string }
  | { kind: "list"; items: string[]; ordered?: boolean }
  | { kind: "requisites" }
  | { kind: "contacts" }
  | { kind: "cards" };

export interface LegalSection {
  heading?: string;
  blocks: LegalBlock[];
}

export interface LegalPageContent {
  title: string;
  description: string;
  updated: string;
  sections: LegalSection[];
}

export type LegalCatalog = Record<LegalSlug, LegalPageContent>;

export type Localized = Record<LegalLocale, string>;
