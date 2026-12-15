import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Permission } from "../context.ts";
import { AuthFailure } from "./config.ts";
import { getAuthRuntime } from "./runtime.ts";
import { requireStaffPrincipal, requirePermission, requireSuperAdmin } from "./principal.ts";

/** `options.superAdmin` (owner 2026-12-15, Admin ▸ Logs): only the super_admin role may open the page. */
export async function authorizeAdminPage(permission?: Permission, options: { superAdmin?: boolean } = {}) {
  const requestHeaders = new Headers(await headers());
  try {
    const runtime = getAuthRuntime();
    const staff = options.superAdmin ? await requireSuperAdmin(runtime, requestHeaders) : await requireStaffPrincipal(runtime, requestHeaders);
    const principal = permission ? await requirePermission(runtime, requestHeaders, permission) : staff;
    return { allowed: true as const, permissions: principal.permissions };
  } catch (error) {
    if (error instanceof AuthFailure && error.status===401) redirect("/admin/login");
    return { allowed: false as const, message: error instanceof AuthFailure && error.status===403 ? options.superAdmin ? "Only a super admin can open this page." : "Your current access does not allow this page. Sensitive operations may require fresh MFA verification." : "Administrator access is currently unavailable." };
  }
}
