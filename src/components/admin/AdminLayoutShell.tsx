"use client";

import { usePathname } from "next/navigation";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { AdminLanguageSwitch } from "@/components/admin/AdminLanguageSwitch";
import { useSidebarCollapsed } from "@/components/admin/sidebar-state";

interface AdminLayoutShellProps {
  children: React.ReactNode;
  user?: {
    name: string;
    email: string;
    role: string;
    roles?: readonly string[];
    avatar?: string;
    permissions?: readonly string[];
  };
}

// Task 5b.1: white page, black Roboto text, Garmin rules; the menu is a fixed 256px rail from 1024px and a
// folding bar above the page below that. Plan 2026-12-06 M2: the language switch is always at the top right
// (the login page carries its own, inside its full-screen panel).
export function AdminLayoutShell({ children, user }: AdminLayoutShellProps) {
  const pathname = usePathname();
  const isLoginPage = pathname === "/admin/login";
  const collapsed = useSidebarCollapsed();

  // Embeds shown inside the phone preview frame render bare: no sidebar, header or padding.
  if (pathname?.startsWith("/admin/preview/")) {
    return <div className="min-h-screen max-w-full overflow-x-hidden bg-white font-sans text-black antialiased">{children}</div>;
  }
  if (isLoginPage) {
    return <div className="min-h-screen bg-white font-sans text-black antialiased">{children}</div>;
  }
  if (!user) {
    return (
      <main className="min-h-screen bg-white p-4 font-sans text-black md:p-8">
        <div className="mb-4 flex justify-end"><AdminLanguageSwitch /></div>
        {children}
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-white font-sans text-black antialiased">
      <AdminSidebar permissions={user.permissions ?? []} superAdmin={(user.roles ?? user.role.split(", ")).includes("super_admin")} />
      <div className={`flex min-h-screen min-w-0 flex-1 flex-col transition-[padding] ${collapsed ? "lg:pl-16" : "lg:pl-64"}`}>
        <AdminHeader user={user} />
        <main className="flex-1 overflow-x-hidden px-4 py-6 md:px-8 md:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
