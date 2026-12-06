"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

interface DashboardHeaderProps {
  onRefresh: () => void;
  isRefreshing?: boolean;
}

/** Legacy JSON dashboard title row: the page name, a refresh and a shortcut to the product list. */
export function DashboardHeader({ onRefresh, isRefreshing = false }: DashboardHeaderProps) {
  const t = useTranslations("common");
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="g-heading g-h2 text-black">{t("dashboardHeader.title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("dashboardHeader.intro")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onRefresh} disabled={isRefreshing} className="g-btn g-btn--secondary">
          {isRefreshing ? t("actions.refreshing") : t("actions.refresh")}
        </button>
        <Link href="/admin/products" className="g-btn g-btn--black">{t("dashboardHeader.addProduct")}</Link>
      </div>
    </div>
  );
}
