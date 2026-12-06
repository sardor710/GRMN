import "server-only";
import { getDatabase } from "../db/client.ts";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON } from "../auth/admin-service.ts";
import { requirePermission, requireStaffPrincipal } from "../auth/principal.ts";
import type { Permission } from "../context.ts";
import { requestURL } from "../auth/request-url.ts";
import { createClientHistoryAdmin } from "./history.ts";

// /api/admin/clients/history (owner 2026-12-06, plan M5): GET ?id=<customer_profiles.id> → ClientHistoryDTO.
export async function handleClientHistoryRequest(request: Request): Promise<Response> {
  try {
    const runtime = getAuthRuntime(), baseURL = new URL(process.env.AUTH_BASE_URL!).origin;
    const authorize = async (headers: Headers, permission: Permission) => { await requireStaffPrincipal(runtime, headers); return requirePermission(runtime, headers, permission); };
    const url = requestURL(request, baseURL);
    if (url.origin !== baseURL) throw new AuthFailure("INVALID_INPUT", 400, "Invalid request");
    if (request.method !== "GET") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
    const history = createClientHistoryAdmin({ pool: getDatabase().pool, authorize });
    return adminJSON(await history.get(request.headers, url.searchParams.get("id") ?? ""));
  } catch (error) { return authErrorResponse(error); }
}
