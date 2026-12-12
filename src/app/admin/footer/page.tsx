import { FooterScreen } from "./_components/FooterScreen";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { cmsBackend } from "@/server/cms/source";

// Plan M2: Admin ▸ Footer — footer columns and links, and the info pages (Offer, Warranty, About…) they open.
export default async function AdminFooterPage() {
  const access = await authorizeAdminPage("content:write");
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  if (cmsBackend() !== "postgres") {
    return (
      <div role="alert" className="max-w-2xl border border-[#d9d9d9] bg-white p-6 font-sans text-[14px] text-black">
        <h1 className="g-heading text-[28px] uppercase">Footer</h1>
        <p className="mt-2">The footer builder needs the PostgreSQL backend (<code className="bg-[#f2f2f2] px-1">CMS_BACKEND=postgres</code>).</p>
      </div>
    );
  }
  return <FooterScreen />;
}
