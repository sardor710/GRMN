import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { getAdminTranslator } from "@/i18n/admin-server";

export default async function AdminUsersPage() {
  const access = await authorizeAdminPage("staff:manage");
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  const t = await getAdminTranslator("staff");
  return <section className="max-w-2xl border border-border bg-white p-8 text-black">
    <h1 className="g-heading g-h2 text-black">{t("title")}</h1>
    <p className="mt-4">{t("unavailable")}</p>
    <p className="mt-3 text-neutral-600">{t("legacy")}</p>
  </section>;
}
