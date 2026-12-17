import { notFound } from "next/navigation";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";

/** There is no preview index; only the embeds below this path exist. */
export default async function AdminPreviewIndexPage() {
  const access = await authorizeAdminPage();
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  notFound();
}
