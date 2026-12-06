import { adminCatalogs, type AdminSection } from "../../messages/admin/index.ts";
import { mergeMessages, type Messages } from "./messages.ts";
import type { AdminLocale } from "./admin.ts";

export type { AdminSection };

/**
 * Admin messages for a locale, namespaced by section (`common`, `products`, …): the English files with the
 * locale's overlay on top, so a key not yet translated shows in English instead of breaking the screen.
 */
export async function loadAdminMessages(locale: AdminLocale): Promise<Messages> {
  const english = adminCatalogs.en as Record<AdminSection, Messages>;
  if (locale === "en") return english;
  return mergeMessages(english, adminCatalogs[locale] as Record<AdminSection, Messages>);
}
