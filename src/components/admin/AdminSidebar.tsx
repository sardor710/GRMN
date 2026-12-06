"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, ChevronsLeft, ChevronsRight, ExternalLink, FileText, FolderTree, Image as ImageIcon, LayoutDashboard, LayoutTemplate, Link2, Package, Percent, Search, Settings, ShieldCheck, ShoppingBag, Users, type LucideIcon } from "lucide-react";
import { setSidebarCollapsed, useSidebarCollapsed } from "./sidebar-state";
import { GarminLogo } from "@/components/icons";
import { cn } from "@/lib/utils";

// Task 5b.1: the admin menu follows garmin.com's side menu (SideFilterMenu.spec.md, MegaMenu.spec.md):
// Roboto 14px, group headings 14px 500 with a 1px #D8D8D8 rule, links 14px / 34px pitch, hover underline,
// the open item bold with Garmin's inset black bar. No icons or pseudo-badges. Below 1024px the menu folds
// into one bar like Garmin's mobile "Filter and Sort" bar.
// Owner 2026-12-06: from 1024px the menu folds to a 64px icon rail (button at the bottom; remembered per browser).
// Icons appear only in the folded rail, where each carries its name as a tooltip.

interface NavItem {
  label: string;
  href: string;
}

const ICONS: Record<string, LucideIcon> = {
  "/admin": LayoutDashboard, "/admin/traffic": BarChart3, "/admin/traffic/links": Link2, "/admin/orders": ShoppingBag, "/admin/products": Package,
  "/admin/categories": FolderTree, "/admin/discounts": Percent, "/admin/homepage": LayoutTemplate, "/admin/banners": ImageIcon, "/admin/blogs": FileText,
  "/admin/seo": Search, "/admin/clients": Users, "/admin/admins": ShieldCheck, "/admin/settings": Settings,
};

const navSections: { title: string; items: NavItem[] }[] = [
  { title: "Overview", items: [{ label: "Dashboard", href: "/admin" }, { label: "Traffic", href: "/admin/traffic" }, { label: "Campaign links", href: "/admin/traffic/links" }] },
  {
    title: "Store",
    items: [
      { label: "Orders", href: "/admin/orders" },
      { label: "Products", href: "/admin/products" },
      { label: "Categories", href: "/admin/categories" },
      { label: "Discounts", href: "/admin/discounts" },
    ],
  },
  {
    title: "Content",
    items: [
      { label: "Homepage", href: "/admin/homepage" },
      { label: "Banners", href: "/admin/banners" },
      { label: "Blog", href: "/admin/blogs" },
      { label: "SEO", href: "/admin/seo" },
    ],
  },
  {
    title: "People",
    items: [
      { label: "Clients", href: "/admin/clients" },
      { label: "Staff", href: "/admin/admins" },
    ],
  },
  { title: "System", items: [{ label: "Settings", href: "/admin/settings" }] },
];

const navPermissions: Record<string, string> = {
  "/admin/products": "catalog:read", "/admin/categories": "catalog:read", "/admin/discounts": "catalog:read",
  "/admin/orders": "orders:read", "/admin/traffic": "orders:read", "/admin/traffic/links": "orders:read", "/admin/clients": "customers:read",
  "/admin/homepage": "content:write", "/admin/banners": "content:write",
  "/admin/blogs": "content:write", "/admin/seo": "content:write",
  "/admin/admins": "staff:manage", "/admin/settings": "settings:write",
};

export function AdminSidebar({ permissions }: { permissions: readonly string[] }) {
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
    .map(section => ({ ...section, items: section.items.filter(item => !navPermissions[item.href] || permissions.includes(navPermissions[item.href])) }))
    .filter(section => section.items.length > 0);

  return (
    <aside data-collapsed={collapsed || undefined} className={cn("z-40 flex w-full flex-col border-b border-garmin-control bg-white text-black lg:fixed lg:inset-y-0 lg:left-0 lg:border-b-0 lg:border-r", collapsed ? "lg:w-16" : "lg:w-64")}>
      <div className={cn("flex h-16 shrink-0 items-center justify-between border-b border-garmin-rule px-4", collapsed && "lg:justify-center lg:px-0")}>
        <Link href="/admin" className="flex items-center gap-3" aria-label="Admin dashboard">
          <GarminLogo className={cn("h-4 w-auto text-black", collapsed && "lg:hidden")} />
          <span className={cn("text-sm font-medium tracking-[0.64px]", collapsed && "lg:hidden")}>Admin</span>
          {collapsed && <span aria-hidden="true" className="hidden h-8 w-8 place-items-center bg-black text-[15px] font-bold text-white lg:grid">G</span>}
        </Link>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="admin-menu"
          onClick={() => setOpen(!open)}
          className="flex items-center gap-2 py-3.5 text-base font-bold lg:hidden"
        >
          Menu
          <svg aria-hidden="true" viewBox="0 0 18.2 11.2" className={cn("h-2 w-3 fill-current transition-transform", open && "rotate-180")}>
            <path d="M9.1 11.2L0 2.2 2.2 0l6.9 7L16 0l2.2 2.2-9.1 9z" />
          </svg>
        </button>
      </div>

      <nav id="admin-menu" aria-label="Admin" className={cn("flex-1 overflow-y-auto overscroll-contain px-4 pb-6 lg:block", open ? "block" : "hidden", collapsed && "lg:px-2")}>
        {sections.map(section => (
          <div key={section.title}>
            <p className={cn("mb-2 border-b border-garmin-rule pb-3.5 pt-6 text-sm font-medium tracking-[0.64px]", collapsed && "lg:sr-only")}>{section.title}</p>
            {collapsed && <span aria-hidden="true" className="mx-2 my-3 hidden border-t border-garmin-rule lg:block" />}
            <ul>
              {section.items.map(item => {
                const isActive = item.href === "/admin" || item.href === "/admin/traffic" ? pathname === item.href : pathname.startsWith(item.href);
                const Icon = ICONS[item.href] ?? LayoutDashboard;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => setOpen(false)}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        "block py-2 pl-3 text-sm leading-[17.5px] tracking-[0.64px] text-black hover:underline",
                        isActive ? "font-bold shadow-[inset_3.2px_0_0_#000]" : "font-normal",
                        collapsed && "lg:flex lg:h-10 lg:items-center lg:justify-center lg:pl-0 lg:hover:bg-[#f2f2f2] lg:hover:no-underline",
                      )}
                    >
                      {collapsed && <Icon aria-hidden="true" className="hidden h-[18px] w-[18px] lg:block" />}
                      <span className={cn(collapsed && "lg:sr-only")}>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className={cn("flex items-center justify-between gap-2 border-t border-garmin-rule px-4 py-3 lg:flex", open ? "flex" : "hidden", collapsed && "lg:flex-col lg:px-2")}>
        <a
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          title={collapsed ? "View store" : undefined}
          className="inline-flex items-center gap-2 text-sm tracking-[0.64px] text-black hover:underline"
        >
          <span className={cn(collapsed && "lg:sr-only")}>View store</span>
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        <button
          type="button"
          onClick={() => setSidebarCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
          title={collapsed ? "Expand menu" : "Collapse menu"}
          className="hidden h-8 w-8 place-items-center border border-garmin-control text-black hover:border-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black lg:grid"
        >
          {collapsed ? <ChevronsRight aria-hidden="true" className="h-4 w-4" /> : <ChevronsLeft aria-hidden="true" className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  );
}
