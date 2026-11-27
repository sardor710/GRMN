import "server-only";
import { getDatabase } from "../db/client.ts";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON, readAdminJSON } from "../auth/admin-service.ts";
import { requirePermission, requireStaffPrincipal } from "../auth/principal.ts";
import type { Permission } from "../context.ts";
import { requestURL } from "../auth/request-url.ts";
import { createCustomerGroupsAdmin } from "./groups-admin.ts";

// /api/admin/customer-groups (owner 2026-11-27, plan M4):
//   GET → { groups } · GET ?id= → { group, members } · GET ?search= → { customers }
//   POST {…group} → { success, group } · POST ?id=&action=add|remove {userIds} → { success, members }
//   DELETE ?id= → { success, archived }
export async function handleCustomerGroupsRequest(request: Request): Promise<Response> {
  try {
    const runtime = getAuthRuntime(), baseURL = new URL(process.env.AUTH_BASE_URL!).origin;
    const authorize = async (headers: Headers, permission: Permission) => { await requireStaffPrincipal(runtime, headers); return requirePermission(runtime, headers, permission); };
    const groups = createCustomerGroupsAdmin({ pool: getDatabase().pool, authorize });
    const url = requestURL(request, baseURL);
    if (url.origin !== baseURL) throw new AuthFailure("INVALID_INPUT", 400, "Invalid request");
    if (request.method !== "GET" && request.headers.get("origin") !== baseURL) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
    const id = url.searchParams.get("id"), action = url.searchParams.get("action");
    if (request.method === "GET") {
      if (url.searchParams.has("search")) return adminJSON({ customers: await groups.search(request.headers, url.searchParams.get("search") ?? "") });
      if (id) return adminJSON(await groups.get(request.headers, id));
      return adminJSON({ groups: await groups.list(request.headers) });
    }
    if (request.method === "POST") {
      const body = await readAdminJSON(request);
      if (id && (action === "add" || action === "remove")) return adminJSON({ success: true, ...(await groups.members(request.headers, id, action, (body as { userIds?: unknown })?.userIds)) });
      return adminJSON({ success: true, group: await groups.save(request.headers, body) });
    }
    if (request.method === "DELETE") return adminJSON({ success: true, ...(await groups.archive(request.headers, id ?? "")) });
    throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
  } catch (error) { return authErrorResponse(error); }
}
