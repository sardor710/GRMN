import Screen from "./_components/SEOScreen";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { getAdminTranslator } from "@/i18n/admin-server";

export default async function AdminSEOPage() {
  const access = await authorizeAdminPage();
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  if (!access.permissions.some(permission => permission === "catalog:read" || permission === "content:write")) return <AdminAccessDenied message={(await getAdminTranslator("seo"))("accessDenied")} />;
  return <Screen permissions={access.permissions} />;
}
