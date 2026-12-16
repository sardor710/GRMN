import { AccessScreen } from "./_components/AccessScreen";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { cmsBackend } from "@/server/cms/source";

// Owner 2026-12-16: Admin ▸ Access Control — staff identities and roles. Needs staff:manage and/or roles:manage.
export default async function AdminAccessPage() {
  const access = await authorizeAdminPage();
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  if (!access.permissions.includes("staff:manage") && !access.permissions.includes("roles:manage")) return <AdminAccessDenied message="Your current access does not allow Access Control." />;
  if (cmsBackend() !== "postgres") return <AdminAccessDenied message="Access Control needs the PostgreSQL backend (CMS_BACKEND=postgres)." />;
  return <AccessScreen permissions={access.permissions} />;
}
