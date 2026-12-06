// Plan 2026-12-06 M2: the admin panel's own language, chosen by staff with the switch at the top right and kept in
// a cookie (1 year). Separate from the storefront NEXT_LOCALE cookie; admin URLs stay unprefixed. English is the
// default. This module is pure (no Next.js, JSON or alias imports) so the client switch and node tests can load it.

export type AdminLocale = "en" | "ru" | "kk";

export const ADMIN_LOCALES: readonly AdminLocale[] = Object.freeze(["en", "ru", "kk"] as const);
export const DEFAULT_ADMIN_LOCALE: AdminLocale = "en";
export const ADMIN_LOCALE_COOKIE = "GRMN_ADMIN_LOCALE";
export const ADMIN_LOCALE_MAX_AGE = 60 * 60 * 24 * 365;
/** Dates and times in the admin are shown in the store's zone, the same on the server and in every browser. */
export const ADMIN_TIME_ZONE = "Asia/Almaty";

/** The admin locale for a cookie value: only the exact codes count, anything else (junk, "RU", "kz") is English. */
export function resolveAdminLocale(value: string | undefined | null): AdminLocale {
  return typeof value === "string" && (ADMIN_LOCALES as readonly string[]).includes(value) ? (value as AdminLocale) : DEFAULT_ADMIN_LOCALE;
}

/** `document.cookie` assignment that stores the admin language for a year. */
export function adminLocaleCookie(locale: string): string {
  return `${ADMIN_LOCALE_COOKIE}=${resolveAdminLocale(locale)}; Path=/; Max-Age=${ADMIN_LOCALE_MAX_AGE}; SameSite=Lax`;
}
