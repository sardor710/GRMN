import type { Localized } from "./types.ts";

// Owner 2026-11-27: show only the company name, store address, opening hours, phones and e-mail — no BIN, bank
// account, SWIFT/BIK or legal address anywhere on the site.
export const SELLER = {
  brand: "Bassar Electronics",
  legalName: {
    en: "Bassar Electronics LLP (ТОО «Bassar Electronics»)",
    ru: "ТОО «Bassar Electronics»",
    kk: "«Bassar Electronics» ЖШС",
  } satisfies Localized,
  office: {
    address: {
      en: "154 Panfilov St., Almaty",
      ru: "г. Алматы, ул. Панфилова, 154",
      kk: "Алматы қ., Панфилов к-сі, 154",
    } satisfies Localized,
    hours: {
      en: "Daily, 10:00–19:00",
      ru: "Ежедневно, 10:00–19:00",
      kk: "Күн сайын, 10:00–19:00",
    } satisfies Localized,
  },
  phones: ["+7 (727) 317-20-72", "+7 700 603-00-00"],
  email: "info@garmin.kz",
} as const;

/** "+7 (727) 317-20-72" → "tel:+77273172072". */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
