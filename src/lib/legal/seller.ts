import type { Localized } from "./types.ts";

// Owner-confirmed 2026-11-27 (requisites from garmin.kz / Bassar Electronics). The office and pickup point is
// Panfilova 154; the legal address differs.
export const SELLER = {
  brand: "Bassar Electronics",
  legalName: {
    en: "Bassar Electronics LLP (ТОО «Bassar Electronics»)",
    ru: "ТОО «Bassar Electronics»",
    kk: "«Bassar Electronics» ЖШС",
  } satisfies Localized,
  bin: "980440003090",
  legalAddress: {
    en: "310A Rozybakiev St., Almaty, Republic of Kazakhstan",
    ru: "Республика Казахстан, г. Алматы, ул. Розыбакиева, 310А",
    kk: "Қазақстан Республикасы, Алматы қ., Розыбакиев к-сі, 310А",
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
  bank: {
    name: {
      en: "ForteBank JSC, Almaty branch",
      ru: "Филиал АО «ForteBank» в г. Алматы",
      kk: "«ForteBank» АҚ Алматы қаласындағы филиалы",
    } satisfies Localized,
    iban: "KZ4996502F0012656010",
    bik: "IRTYKZKA",
    currency: "KZT",
  },
  phones: ["+7 (727) 317-20-72", "+7 700 603-00-00"],
  email: "info@bassar.kz",
} as const;

/** "+7 (727) 317-20-72" → "tel:+77273172072". */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
