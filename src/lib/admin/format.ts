// Plan 2026-12-06 M2: numbers, dates and tenge amounts in the admin follow the admin language (en/ru/kk) instead
// of the hard-coded `toLocaleString("en-US")`. Hydration-safe: dates use the store's zone explicitly (the server
// and the browser run in different zones), and money takes only digits from Intl and pins the "₸" sign itself,
// because Node and browser ICU disagree on the KZT token and spacing (see src/lib/money.ts). Never prints "$".
import { useLocale } from "next-intl";
import { INTL_LOCALE } from "@/i18n/config";
import { ADMIN_TIME_ZONE, resolveAdminLocale, type AdminLocale } from "@/i18n/admin";
import { formatKzt, formatUnconverted, type KztAmount } from "@/lib/money";

const NBSP = " ";
/** Every space-like separator ICU may print becomes U+00A0, so server and browser text match. */
const SPACE_LIKE = /[\s    ]/g;

export interface AdminFormat {
  locale: AdminLocale;
  /** A count or plain number: "1,250" (en), "1 250" (ru, kk). "—" when not a finite number. */
  number(value: number, options?: { maximumFractionDigits?: number }): string;
  /** A calendar date: "Dec 6, 2026" (en), "6 дек. 2026 г." (ru). "—" when missing or invalid. */
  date(iso: string | number | Date | null | undefined): string;
  /** Date and time in the store's zone. "—" when missing or invalid. */
  dateTime(iso: string | number | Date | null | undefined): string;
  /** A tenge amount, the store's one money format: "KZT 1,350,000.00" (en), "1 350 000,00 ₸" (ru, kk). Never "$". */
  kzt(value: number | string | null | undefined): string;
  /**
   * A stored amount: tenge when its record is in KZT, otherwise a plain number with no currency sign (the 5a.2
   * rule for unmarked legacy money, which is USD-scale seed data and must never be relabelled as tenge).
   */
  amount(value: number | string | null | undefined, currency: string | null | undefined): string;
}

// Abbreviated Kazakh months (CLDR). Browsers without Kazakh date data print "2026 M12 5" for kk-KZ while the server
// (full ICU) prints "5 жел. 2026 ж.", which also breaks hydration; so Kazakh dates are built from parts here.
const KK_MONTHS = ["қаң.", "ақп.", "нау.", "сәу.", "мам.", "мау.", "шіл.", "там.", "қыр.", "қаз.", "қар.", "жел."];
function kazakhFormatters(): { date(date: Date): string; dateTime(date: Date): string } {
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: ADMIN_TIME_ZONE });
  const pick = (date: Date) => Object.fromEntries(parts.formatToParts(date).map(part => [part.type, part.value]));
  const day = (v: Record<string, string>) => `${Number(v.day)} ${KK_MONTHS[Number(v.month) - 1]} ${v.year} ж.`;
  return { date: date => day(pick(date)), dateTime: date => { const v = pick(date); return `${day(v)}, ${v.hour === "24" ? "00" : v.hour}:${v.minute}`; } };
}

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function plain(value: number | string | null | undefined, locale: AdminLocale): string {
  if (value === null || value === undefined || value === "") return "—";
  return formatUnconverted({ major: value } as KztAmount, locale);
}

/** Formatters for an admin locale; usable on the server (with getAdminLocale) and in the browser. */
export function adminFormatters(locale: AdminLocale): AdminFormat {
  const intl = INTL_LOCALE[locale];
  // Browsers without Kazakh number data fall back to English digits; ru-KZ has the same symbols (see money.ts).
  const numberLocale = locale === "kk" ? "ru-KZ" : intl;
  const kazakh = locale === "kk" ? kazakhFormatters() : null;
  const dateFormat = kazakh ? { format: kazakh.date } : new Intl.DateTimeFormat(intl, { dateStyle: "medium", timeZone: ADMIN_TIME_ZONE });
  const dateTimeFormat = kazakh ? { format: kazakh.dateTime } : new Intl.DateTimeFormat(intl, { dateStyle: "medium", timeStyle: "short", timeZone: ADMIN_TIME_ZONE });
  const clean = (text: string) => text.replace(SPACE_LIKE, NBSP);
  // Lead decision 2026-12-06: the same format as the rest of the admin and the storefront (formatKzt).
  const kzt = (value: number | string | null | undefined) => value === null || value === undefined || value === "" ? "—" : formatKzt({ major: value } as KztAmount, locale);
  return {
    locale,
    number(value, options = {}) {
      if (!Number.isFinite(value)) return "—";
      return clean(new Intl.NumberFormat(numberLocale, { maximumFractionDigits: options.maximumFractionDigits ?? 0 }).format(value));
    },
    date(iso) {
      const date = toDate(iso);
      return date ? clean(dateFormat.format(date)) : "—";
    },
    dateTime(iso) {
      const date = toDate(iso);
      return date ? clean(dateTimeFormat.format(date)) : "—";
    },
    kzt,
    amount(value, currency) {
      return currency === "KZT" ? kzt(value) : plain(value, locale);
    },
  };
}

/** Admin number/date/money formatters for the language chosen with the admin switch. */
export function useAdminFormat(): AdminFormat {
  return adminFormatters(resolveAdminLocale(useLocale()));
}
