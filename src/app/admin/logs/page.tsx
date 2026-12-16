import { LogsScreen } from "./_components/LogsScreen";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { cmsBackend } from "@/server/cms/source";
import { getAdminTranslator } from "@/i18n/admin-server";

// Owner 2026-12-15: Admin ▸ Logs — every staff sign-in and failed attempt with its IP address. Super admin only.
export default async function AdminLogsPage() {
  const access = await authorizeAdminPage(undefined, { superAdmin: true });
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  if (cmsBackend() !== "postgres") {
    const t = await getAdminTranslator("logs");
    return <AdminAccessDenied message={t("postgresOnly")} />;
  }
  return <LogsScreen />;
}
