"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { BarChart3, ChevronsLeft, ChevronsRight, ExternalLink, FileText, FolderTree, Image as ImageIcon, LayoutDashboard, LayoutTemplate, Link2, Package, PanelBottom, Percent, Search, Settings, ScrollText, ShieldCheck, ShoppingBag, Users, type LucideIcon } from "lucide-react";
import { setSidebarCollapsed, useSidebarCollapsed } from "./sidebar-state";
import { GarminLogo } from "@/components/icons";
import { cn } from "@/lib/utils";

// Task 5b.1: the admin menu follows garmin.com's side menu (SideFilterMenu.spec.md, MegaMenu.spec.md):
// Roboto 14px, group headings 14px 500 with a 1px #D8D8D8 rule, links 14px / 34px pitch, hover underline,
// the open item bold with Garmin's inset black bar. No icons or pseudo-badges. Below 1024px the menu folds
// into one bar like Garmin's mobile "Filter and Sort" bar.
// Owner 2026-12-06: from 1024px the menu folds to a 64px icon rail (remembered per browser). Plan 2026-12-06 M2: the
// fold button sits at the top, right-aligned on the "Overview" heading row; folded, it heads the rail above the
// first icon. Icons appear only in the folded rail, where each carries its name as a tooltip. Labels come from
// the admin messages (common.nav.*).

type SectionKey = "overview" | "store" | "content" | "people" | "system";
type ItemKey = "footer" | "dashboard" | "traffic" | "campaignLinks" | "orders" | "products" | "categories" | "discounts" | "homepage" | "banners" | "blog" | "seo" | "clients" | "staff" | "settings" | "logs";

interface NavItem {
  key: ItemKey;
  href: string;
  /** Owner 2026-12-15: shown to the super_admin role only (the server enforces it too). */
  superAdminOnly?: boolean;
}

const ICONS: Record<string, LucideIcon> = {
  "/admin": LayoutDashboard, "/admin/traffic": BarChart3, "/admin/traffic/links": Link2, "/admin/orders": ShoppingBag, "/admin/products": Package,
  "/admin/categories": FolderTree, "/admin/discounts": Percent, "/admin/homepage": LayoutTemplate, "/admin/banners": ImageIcon, "/admin/blogs": FileText, "/admin/footer": PanelBottom,
  "/admin/seo": Search, "/admin/clients": Users, "/admin/access": ShieldCheck, "/admin/settings": Settings, "/admin/logs": ScrollText,
};

const navSections: { key: SectionKey; items: NavItem[] }[] = [
  { key: "overview", items: [{ key: "dashboard", href: "/admin" }, { key: "traffic", href: "/admin/traffic" }, { key: "campaignLinks", href: "/admin/traffic/links" }] },
  {
    key: "store",
    items: [
      { key: "orders", href: "/admin/orders" },
      { key: "products", href: "/admin/products" },
      { key: "categories", href: "/admin/categories" },
      { key: "discounts", href: "/admin/discounts" },
    ],
  },
  {
    key: "content",
    items: [
      { key: "homepage", href: "/admin/homepage" },
      { key: "banners", href: "/admin/banners" },
      { key: "blog", href: "/admin/blogs" },
      { key: "footer", href: "/admin/footer" },
      { key: "seo", href: "/admin/seo" },
    ],
  },
  {
    key: "people",
    items: [
      { key: "clients", href: "/admin/clients" },
      { key: "staff", href: "/admin/access" },
    ],
  },
  { key: "system", items: [{ key: "settings", href: "/admin/settings" }, { key: "logs", href: "/admin/logs", superAdminOnly: true }] },
];

const navPermissions: Record<string, string | readonly string[]> = {
  "/admin/products": "catalog:read", "/admin/categories": "catalog:read", "/admin/discounts": "catalog:read",
  "/admin/orders": "orders:read", "/admin/traffic": "traffic:read", "/admin/traffic/links": "traffic:read", "/admin/clients": "customers:read",
  "/admin/homepage": "content:write", "/admin/banners": "content:write",
  "/admin/blogs": "content:write", "/admin/footer": "content:write", "/admin/seo": "content:write",
  "/admin/access": ["staff:manage", "roles:manage"], "/admin/settings": "settings:write",
};

export function AdminSidebar({ permissions, superAdmin = false }: { permissions: readonly string[]; superAdmin?: boolean }) {
  const t = useTranslations("common.nav");
  const pathname = usePathname();
  const collapsed = useSidebarCollapsed();
  // The folded menu is open for the page it was opened on only, so any route change closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (next: boolean) => setOpenOn(next ? pathname : null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpenOn(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const sections = navSections
    .map(section => ({ ...section, items: section.items.filter(item => (!item.superAdminOnly || superAdmin) && (!navPermissions[item.href] || [navPermissions[item.href]].flat().some(code => permissions.includes(code)))) }))
    .filter(section => section.items.length > 0);

  const collapseLabel = collapsed ? t("expand") : t("collapse");
  const collapseButton = (
    <button
      type="button"
      onClick={() => setSidebarCollapsed(!collapsed)}
      aria-label={collapseLabel}
      title={collapseLabel}
      className="hidden h-8 w-8 shrink-0 place-items-center border border-garmin-control text-black hover:border-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black lg:grid"
    >
      {collapsed ? <ChevronsRight aria-hidden="true" className="h-4 w-4" /> : <ChevronsLeft aria-hidden="true" className="h-4 w-4" />}
    </button>
  );

  return (
    <aside data-collapsed={collapsed || undefined} className={cn("z-40 flex w-full flex-col border-b border-garmin-control bg-white text-black lg:fixed lg:inset-y-0 lg:left-0 lg:border-b-0 lg:border-r", collapsed ? "lg:w-16" : "lg:w-64")}>
      <div className={cn("flex h-16 shrink-0 items-center justify-between border-b border-garmin-rule px-4", collapsed && "lg:justify-center lg:px-0")}>
        <Link href="/admin" className="flex items-center gap-3" aria-label={t("home")}>
          <GarminLogo className={cn("h-4 w-auto text-black", collapsed && "lg:hidden")} />
          <span className={cn("text-sm font-medium tracking-[0.64px]", collapsed && "lg:hidden")}>{t("brand")}</span>
          {/* i18n-ignore: the decorative "G" mark of the folded rail */}
          {collapsed && <span aria-hidden="true" className="hidden h-8 w-8 place-items-center bg-black text-[15px] font-bold text-white lg:grid">G</span>}
        </Link>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="admin-menu"
          onClick={() => setOpen(!open)}
          className="flex items-center gap-2 py-3.5 text-base font-bold lg:hidden"
        >
          {t("menu")}
          <svg aria-hidden="true" viewBox="0 0 18.2 11.2" className={cn("h-2 w-3 fill-current transition-transform", open && "rotate-180")}>
            <path d="M9.1 11.2L0 2.2 2.2 0l6.9 7L16 0l2.2 2.2-9.1 9z" />
          </svg>
        </button>
      </div>

      <nav id="admin-menu" aria-label={t("label")} className={cn("flex-1 overflow-y-auto overscroll-contain px-4 pb-6 lg:block", open ? "block" : "hidden", collapsed && "lg:px-2")}>
        {sections.map((section, sectionIndex) => (
          <div key={section.key}>
            {/* The first section (Overview) carries the fold button on its heading row; folded, the row keeps only the button. */}
            <div className={cn("mb-2 flex items-center justify-between gap-2 border-b border-garmin-rule pb-3.5 pt-6", collapsed && (sectionIndex === 0 ? "lg:mb-0 lg:justify-center lg:border-b-0 lg:pb-0 lg:pt-3" : "lg:sr-only"))}>
              <p className={cn("text-sm font-medium tracking-[0.64px]", collapsed && "lg:sr-only")}>{t(`sections.${section.key}`)}</p>
              {sectionIndex === 0 && collapseButton}
            </div>
            {collapsed && <span aria-hidden="true" className="mx-2 my-3 hidden border-t border-garmin-rule lg:block" />}
            <ul>
              {section.items.map(item => {
                const isActive = item.href === "/admin" || item.href === "/admin/traffic" ? pathname === item.href : pathname.startsWith(item.href);
                const Icon = ICONS[item.href] ?? LayoutDashboard;
                const label = t(`items.${item.key}`);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => setOpen(false)}
                      title={collapsed ? label : undefined}
                      className={cn(
                        "block py-2 pl-3 text-sm leading-[17.5px] tracking-[0.64px] text-black hover:underline",
                        isActive ? "font-bold shadow-[inset_3.2px_0_0_#000]" : "font-normal",
                        collapsed && "lg:flex lg:h-10 lg:items-center lg:justify-center lg:pl-0 lg:hover:bg-[#f2f2f2] lg:hover:no-underline",
                      )}
                    >
                      {collapsed && <Icon aria-hidden="true" className="hidden h-[18px] w-[18px] lg:block" />}
                      <span className={cn(collapsed && "lg:sr-only")}>{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className={cn("flex items-center gap-2 border-t border-garmin-rule px-4 py-3 lg:flex", open ? "flex" : "hidden", collapsed && "lg:justify-center lg:px-2")}>
        <a
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          title={collapsed ? t("viewStore") : undefined}
          className="inline-flex items-center gap-2 text-sm tracking-[0.64px] text-black hover:underline"
        >
          <span className={cn(collapsed && "lg:sr-only")}>{t("viewStore")}</span>
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          <span className="sr-only">{t("newTab")}</span>
        </a>
      </div>
    </aside>
  );
}
