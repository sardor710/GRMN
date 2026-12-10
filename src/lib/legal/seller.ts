import type { Localized } from "./types.ts";

// Owner 2026-12-10 (own Public Offer + Privacy Policy, details as on garmin.kz): company name, BIN, store address
// Розыбакиева 310А, hours, three phones and info@bassar.kz. Still never a bank account, IBAN or SWIFT/BIK.
export const SELLER = {
  brand: "Bassar Electronics",
  legalName: {
    en: "Bassar Electronics LLP (ТОО «Бассар Электроникс»)",
    ru: "ТОО «Бассар Электроникс»",
    kk: "«Бассар Электроникс» ЖШС",
  } satisfies Localized,
  bin: "980440003090",
  office: {
    address: {
      en: "310A Rozybakiev St., Almaty",
      ru: "г. Алматы, ул. Розыбакиева, 310А",
      kk: "Алматы қ., Розыбакиев к-сі, 310А",
    } satisfies Localized,
    hours: {
      en: "Daily, 10:00–19:00",
      ru: "Ежедневно, 10:00–19:00",
      kk: "Күн сайын, 10:00–19:00",
    } satisfies Localized,
  },
  phones: ["+7 (727) 317-20-72", "+7 (727) 321-02-35", "+7 700 603-00-00"],
  email: "info@bassar.kz",
} as const;

/** "+7 (727) 317-20-72" → "tel:+77273172072". */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
