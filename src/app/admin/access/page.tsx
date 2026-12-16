import { AccessScreen } from "./_components/AccessScreen";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { getAdminTranslator } from "@/i18n/admin-server";
import { cmsBackend } from "@/server/cms/source";

// Owner 2026-12-16: Admin ▸ Access Control — staff identities and roles. Needs staff:manage and/or roles:manage.
export default async function AdminAccessPage() {
  const t = await getAdminTranslator("access");
  const access = await authorizeAdminPage();
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  if (!access.permissions.includes("staff:manage") && !access.permissions.includes("roles:manage")) return <AdminAccessDenied message={t("denied.noAccess")} />;
  if (cmsBackend() !== "postgres") return <AdminAccessDenied message={t("denied.needsPostgres")} />;
  return <AccessScreen permissions={access.permissions} />;
}
