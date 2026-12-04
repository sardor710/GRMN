import RequestsScreen from "../_components/requests/RequestsScreen";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { cmsBackend } from "@/server/cms/source";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";

// Owner 2026-12-04 (plan F5): Orders ▸ Requests — request-only models waiting for a call, offer links, closed requests.
export default async function AdminRequestsPage() {
  const access = await authorizeAdminPage("orders:read");
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  if (cmsBackend() !== "postgres") return <AdminAccessDenied message="Requests are available in PostgreSQL mode only." />;
  return <RequestsScreen />;
}
