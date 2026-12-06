import "server-only";
import { cookies } from "next/headers";
import { createTranslator } from "next-intl";
import { ADMIN_LOCALE_COOKIE, ADMIN_TIME_ZONE, resolveAdminLocale, type AdminLocale } from "./admin";
import { loadAdminMessages, type AdminSection } from "./admin-messages";

/** The admin language from the GRMN_ADMIN_LOCALE cookie (English when missing or unknown). */
export async function getAdminLocale(): Promise<AdminLocale> {
  const store = await cookies();
  return resolveAdminLocale(store.get(ADMIN_LOCALE_COOKIE)?.value);
}

/**
 * Translator for admin server components. next-intl's `getTranslations`/server `useTranslations` read the
 * storefront request config (src/i18n/request.ts), so admin server code must use this instead.
 */
export async function getAdminTranslator(namespace: AdminSection) {
  const locale = await getAdminLocale();
  const messages = await loadAdminMessages(locale);
  return createTranslator({ locale, messages, namespace, timeZone: ADMIN_TIME_ZONE });
}
