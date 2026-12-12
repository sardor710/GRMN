import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { HeroPreviewClient } from "./HeroPreviewClient";

/** Embed shown inside the phone frame of the homepage hero crop editor. Staff only. */
export default async function HeroPreviewPage() {
  const access = await authorizeAdminPage();
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  return <HeroPreviewClient />;
}
