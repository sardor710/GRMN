// Plan 2026-12-06 M9: dashboard formatting in the admin language, at the call site (src/lib/admin/dashboard.ts and
// src/lib/money.ts keep their English defaults for other callers). English output stays exactly as before.
import { kztIntlLocale } from "@/lib/money";
import type { AdminFormat } from "@/lib/admin/format";

type AdminLocale = AdminFormat["locale"];

/** The locale argument for `formatMinor` / `formatKzt`: en-US for English (unchanged), ru-KZ / kk-KZ otherwise. */
export const moneyLocale = (locale: AdminLocale): string => (locale === "en" ? "en-US" : kztIntlLocale(locale));

/** "6 Dec" (en), "6 дек." (ru), "6 жел." (kk) for a YYYY-MM-DD calendar day; never shifted by the time zone. */
export function shortDay(locale: AdminLocale): (date: string) => string {
  const format = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale === "ru" ? "ru-RU" : "kk-KZ", { day: "numeric", month: "short", timeZone: "UTC" });
  return date => format.format(new Date(date + "T00:00:00Z"));
}

/**
 * Axis tick: in full under 10,000, compact above. `suffix` turns the shortened number into "10K" / "10 тыс." through
 * the section's messages (keys axis.thousand / axis.million / axis.billion).
 */
export function axisTick(value: number, format: AdminFormat, suffix: (unit: "thousand" | "million" | "billion", value: string) => string): string {
  const size = Math.abs(value);
  if (size < 10_000) return format.number(value);
  const [divisor, unit] = size >= 1e9 ? [1e9, "billion" as const] : size >= 1e6 ? [1e6, "million" as const] : [1e3, "thousand" as const];
  return suffix(unit, format.number(value / divisor, { maximumFractionDigits: 1 }));
}

/** "6 Dec" / "6 дек." / "6 жел." for an instant, as the day it was in the store's zone (Asia/Almaty). */
export function dayMonth(locale: AdminLocale): (iso: string) => string {
  const format = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale === "ru" ? "ru-RU" : "kk-KZ", { day: "numeric", month: "short", timeZone: "Asia/Almaty" });
  return iso => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? "—" : format.format(date); };
}
