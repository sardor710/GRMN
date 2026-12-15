import Link from "next/link";
import { getAdminTranslator } from "@/i18n/admin-server";
import type { AdminAccessMessage } from "@/server/auth/admin-page";

const REASONS: readonly string[] = ["forbidden", "superAdminOnly", "unavailable"] satisfies readonly AdminAccessMessage[];

/**
 * Server component. `message` is either the reason code from authorizeAdminPage ("forbidden" / "unavailable"),
 * shown in the admin language, or a sentence a page already wrote (pages translate their own with getAdminTranslator).
 */
export async function AdminAccessDenied({ message }: { message: AdminAccessMessage | (string & {}) }) {
  const t = await getAdminTranslator("common");
  return <section className="mx-auto max-w-xl border border-border bg-white p-8 text-black">
    <h1 className="g-heading g-h2 text-black">{t("accessDenied.title")}</h1>
    <p className="mt-3 text-neutral-700">{REASONS.includes(message) ? t(`accessDenied.${message}`) : message}</p>
    <Link className="mt-5 inline-block underline" href="/admin/login">{t("accessDenied.signIn")}</Link>
  </section>;
}
