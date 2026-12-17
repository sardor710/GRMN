import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { CLIENT_NAMESPACES } from "@/i18n/client-namespaces";

/**
 * Gives the client components below it the extra message namespaces they read (long minisite copy
 * stays out of the app-wide client payload). The app-wide client namespaces stay available.
 */
export async function ScopedMessages({ namespaces, children }: { namespaces: readonly string[]; children: ReactNode }) {
  const [locale, messages] = await Promise.all([getLocale(), getMessages()]);
  const wanted = new Set<string>([...CLIENT_NAMESPACES, ...namespaces]);
  const scoped = Object.fromEntries(Object.entries(messages).filter(([namespace]) => wanted.has(namespace)));
  return <NextIntlClientProvider locale={locale} messages={scoped}>{children}</NextIntlClientProvider>;
}
