import CatalogScreen from "./_components/CatalogScreen";
import { authorizeAdminPage } from "@/server/auth/admin-page";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { cmsBackend } from "@/server/cms/source";
import { getAdminTranslator } from "@/i18n/admin-server";

export default async function AdminProductsPage() {
  const access = await authorizeAdminPage("catalog:read");
  if (!access.allowed) return <AdminAccessDenied message={access.message} />;
  // The product admin runs on the PostgreSQL catalog (plan D-R1); the JSON CMS is a read-only fallback.
  if (cmsBackend() !== "postgres") {
    // getAdminTranslator's types take no rich-text values for an untyped catalog; the message has <code> tags.
    const t = (await getAdminTranslator("products")) as unknown as { (key: string): string; rich(key: string, values: Record<string, string | ((chunks: React.ReactNode) => React.ReactNode)>): React.ReactNode };
    const code = (chunks: React.ReactNode) => <code className="bg-[#f2f2f2] px-1">{chunks}</code>;
    return (
      <div role="alert" className="max-w-2xl border border-[#d9d9d9] bg-white p-6 font-sans text-[14px] text-black">
        <h1 className="g-heading text-[28px] uppercase">{t("page.title")}</h1>
        <p className="mt-2">{t.rich("page.needsPostgres", { command: "npm run dev:stack", setting: "CMS_BACKEND=postgres", code })}</p>
      </div>
    );
  }
  return <CatalogScreen />;
}
