import { CategoriesScreen } from "@/components/admin/categories/CategoriesScreen";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { cmsBackend } from "@/server/cms/source";
import { getAdminTranslator } from "@/i18n/admin-server";

// Owner 2026-11-22: Admin ▸ Categories — the top menu's categories and subcategories, accessory categories and
// types (band sizes, charger types), and the series used by the Series filter.
export default async function AdminCategoriesPage() {
  const access = await authorizeAdminPage("catalog:read");
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  if (cmsBackend() !== "postgres") {
    // getAdminTranslator's types take no rich-text values for an untyped catalog; the message has <code> tags.
    const t = (await getAdminTranslator("categories")) as unknown as { (key: string): string; rich(key: string, values: Record<string, string | ((chunks: React.ReactNode) => React.ReactNode)>): React.ReactNode };
    const code = (chunks: React.ReactNode) => <code className="bg-[#f2f2f2] px-1">{chunks}</code>;
    return (
      <div role="alert" className="max-w-2xl border border-[#d9d9d9] bg-white p-6 font-sans text-[14px] text-black">
        <h1 className="g-heading text-[28px] uppercase">{t("title")}</h1>
        <p className="mt-2">{t.rich("needsPostgres", { setting: "CMS_BACKEND=postgres", code })}</p>
      </div>
    );
  }
  return <CategoriesScreen />;
}
