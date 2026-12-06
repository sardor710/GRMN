import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import "../globals.css";
import "../garmin-fonts.css";
import { getCurrentAdmin } from "@/lib/cms/auth";
import { AdminLayoutShell } from "@/components/admin/AdminLayoutShell";
import { ADMIN_TIME_ZONE } from "@/i18n/admin";
import { loadAdminMessages } from "@/i18n/admin-messages";
import { getAdminLocale, getAdminTranslator } from "@/i18n/admin-server";
import { bodyClassName, htmlClassName, siteIcons } from "../fonts";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getAdminTranslator("common");
  return { title: t("meta.title"), description: t("meta.description"), icons: siteIcons };
}

/**
 * Root layout for the unprefixed admin panel. Plan 2026-12-06 M2: the language comes from the GRMN_ADMIN_LOCALE
 * cookie (en/ru/kk, English by default), separate from the storefront's [lang] segment and NEXT_LOCALE cookie.
 * formats/now are passed so the provider never falls back to the storefront request config.
 */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const [admin, locale] = await Promise.all([getCurrentAdmin(), getAdminLocale()]);
  const messages = await loadAdminMessages(locale);

  return (
    <html lang={locale} className={htmlClassName}>
      <body className={bodyClassName}>
        <NextIntlClientProvider locale={locale} messages={messages} timeZone={ADMIN_TIME_ZONE} formats={{}} now={new Date()}>
          <AdminLayoutShell
            user={
              admin
                ? {
                    name: admin.name,
                    email: admin.email,
                    role: admin.role,
                    roles: admin.roles,
                    permissions: admin.permissions,
                  }
                : undefined
            }
          >
            {children}
          </AdminLayoutShell>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
