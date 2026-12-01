// Plan 2026-12-01 (compare PDF) M1: what the downloadable comparison PDF shows, as plain data. Pure (no React,
// no I/O) so node --test covers it: only the compared columns (the page's empty slots never reach the PDF),
// ₸ prices formatted exactly like <Price> (never "$"), and the absolute link/QR URL back to the same comparison.
import type { Locale } from "../../../i18n/config";
import { localizedUrl, SITE_URL } from "../../../i18n/seo-core.js";
import { formatKzt, formatUnconverted, kztSaving } from "../../money.ts";
import { COMPARE_PATH, compareSearch, isDifferentRow, type CompareGroup } from "../compare-items.ts";
import type { CompareItem } from "../resolve.ts";

export type PdfOrientation = "portrait" | "landscape";

export interface PdfColumn {
  name: string;
  /** The chosen variant's label ("47 mm"); null for a product without variants. */
  variantLabel: string | null;
  /** The column photo as the page has it (site path or absolute URL). */
  image: string;
  price: string;
  /** The struck original price when the item is on sale, else null. */
  original: string | null;
}

export interface PdfModel {
  orientation: PdfOrientation;
  columns: PdfColumn[];
  groups: CompareGroup[];
  /** Absolute compare URL for the footer link and the QR code. */
  url: string;
  fileName: string;
  /** The localized calendar date the prices were read ("2 December 2026"). */
  pricesAsOf: string;
}

export interface PdfModelInput {
  items: readonly CompareItem[];
  groups: readonly CompareGroup[];
  locale: Locale;
  onlyDifferences: boolean;
  now: Date;
  /** Public origin; defaults to NEXT_PUBLIC_SITE_URL. */
  siteUrl?: string;
}

/** The store's calendar (Almaty, UTC+5): the date on the PDF and in its file name. */
const STORE_TIME_ZONE = "Asia/Almaty";
const DATE_LOCALE: Record<Locale, string> = { en: "en-GB", ru: "ru-RU", kk: "kk-KZ" };

/** Up to three columns fit an upright A4 page; four or five need it sideways. */
export function pdfOrientation(count: number): PdfOrientation {
  return count <= 3 ? "portrait" : "landscape";
}

/** "garmin-compare-2026-12-02.pdf" (the Almaty date). */
export function pdfFileName(now: Date): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return `garmin-compare-${day}.pdf`;
}

function pdfColumn(item: CompareItem, locale: Locale): PdfColumn {
  const format = item.unconverted ? formatUnconverted : formatKzt;
  const saving = item.price && item.compareAt ? kztSaving(item.compareAt, item.price) : null;
  return {
    name: item.name,
    variantLabel: item.variants.find((variant) => variant.sku === item.sku)?.label ?? null,
    image: item.image,
    price: item.price ? format(item.price, locale) : "—",
    original: saving && item.compareAt ? format(item.compareAt, locale) : null,
  };
}

export function buildPdfModel({ items, groups, locale, onlyDifferences, now, siteUrl = SITE_URL }: PdfModelInput): PdfModel {
  const shown = onlyDifferences
    ? groups.map((group) => ({ ...group, rows: group.rows.filter(isDifferentRow) })).filter((group) => group.rows.length > 0)
    : groups.map((group) => ({ ...group, rows: [...group.rows] }));
  const search = compareSearch(items.map(({ productId, sku }) => ({ productId, sku })), { onlyDifferences });
  return {
    orientation: pdfOrientation(items.length),
    columns: items.map((item) => pdfColumn(item, locale)),
    groups: shown,
    url: `${localizedUrl(COMPARE_PATH, locale, siteUrl)}${search ? `?${search}` : ""}`,
    fileName: pdfFileName(now),
    pricesAsOf: new Intl.DateTimeFormat(DATE_LOCALE[locale], { timeZone: STORE_TIME_ZONE, day: "numeric", month: "long", year: "numeric" }).format(now),
  };
}
