"use client";
import { useTranslations } from "next-intl";
import { Button } from "@/components/admin/ui";
import { useAdminFormat } from "@/lib/admin/format";
export function AdminPageControls({page}:{page:{pageNumber:number;hasPrevious:boolean;nextCursor:string|null;loading:boolean;error:string|null;previous:()=>void;next:()=>void}}){
  const t=useTranslations("common.pagination");
  const format=useAdminFormat();
  return <div className="space-y-2">
    {page.error&&<p role="alert" className="border border-garmin-error bg-white p-3 text-sm text-garmin-error">{page.error}</p>}
    <nav aria-label={t("label")} className="flex items-center justify-between gap-3 text-sm">
      <Button variant="outline" size="md" type="button" disabled={page.loading||!page.hasPrevious} onClick={page.previous}>{t("previous")}</Button>
      <span aria-live="polite">{t("page",{page:format.number(page.pageNumber)})}</span>
      <Button variant="outline" size="md" type="button" disabled={page.loading||!page.nextCursor} onClick={page.next}>{t("next")}</Button>
    </nav>
  </div>;
}
