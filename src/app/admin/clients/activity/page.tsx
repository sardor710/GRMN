import { ClientActivityScreen } from "./_components/ClientActivityScreen";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { getAdminTranslator } from "@/i18n/admin-server";
import { cmsBackend } from "@/server/cms/source";

// Owner 2026-12-15: Admin ▸ Clients ▸ Activity — logins and opened pages per client for a date range; everyone
// who was not signed in is the USER row.
export default async function AdminClientActivityPage() {
  const access = await authorizeAdminPage("customers:read");
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  if (cmsBackend() !== "postgres") return <AdminAccessDenied message={(await getAdminTranslator("clients"))("activity.needsPostgres")} />;
  return <ClientActivityScreen />;
}
