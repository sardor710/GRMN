import "server-only";
import { getDatabase } from "../db/client.ts";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON, readAdminJSON } from "../auth/admin-service.ts";
import { requirePermission, requireStaffPrincipal } from "../auth/principal.ts";
import type { Permission } from "../context.ts";
import { requestURL } from "../auth/request-url.ts";
import { createPromotionsAdmin } from "./promotions-admin.ts";
import { createCampaignsAdmin } from "./campaigns-admin.ts";
import { listDiscountTargets } from "./discount-targets.ts";
import { discountReport } from "./discount-report.ts";

// /api/admin/discounts on PostgreSQL (owner 2026-11-19): GET → { discounts }, POST { …discount } →
// { success, discount }, DELETE ?id=<uuid> → { success } (archives; promotions are commerce history).
// 0034 (owner 2026-11-27): /campaigns (same verbs → { campaigns } / { success, campaign }), /targets GET → picker data,
// /report GET ?from&to&realOnly=1 → { rows }.
export async function handleDiscountsRequest(request: Request): Promise<Response> {
  try {
    const runtime = getAuthRuntime(), baseURL = new URL(process.env.AUTH_BASE_URL!).origin;
    const authorize = async (headers: Headers, permission: Permission) => { await requireStaffPrincipal(runtime, headers); return requirePermission(runtime, headers, permission); };
    const promotions = createPromotionsAdmin({ pool: getDatabase().pool, authorize });
    const url = requestURL(request, baseURL);
    if (url.origin !== baseURL) throw new AuthFailure("INVALID_INPUT", 400, "Invalid request");
    if (request.method !== "GET" && request.headers.get("origin") !== baseURL) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
    const pool = getDatabase().pool, sub = url.pathname.replace(/\/+$/, "").split("/").pop();
    if (sub === "targets") {
      if (request.method !== "GET") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
      return adminJSON(await listDiscountTargets(pool, authorize, request.headers));
    }
    if (sub === "report") {
      if (request.method !== "GET") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
      return adminJSON(await discountReport(pool, authorize, request.headers, { from: url.searchParams.get("from") ?? undefined, to: url.searchParams.get("to") ?? undefined, realOnly: url.searchParams.get("realOnly") === "1" }));
    }
    if (sub === "campaigns") {
      const campaigns = createCampaignsAdmin({ pool, authorize });
      if (request.method === "GET") return adminJSON({ campaigns: await campaigns.list(request.headers) });
      if (request.method === "POST") return adminJSON({ success: true, campaign: await campaigns.save(request.headers, await readAdminJSON(request)) });
      if (request.method === "DELETE") return adminJSON({ success: true, ...(await campaigns.remove(request.headers, url.searchParams.get("id") ?? "")) });
      throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
    }
    if (request.method === "GET") return adminJSON({ discounts: await promotions.list(request.headers), backend: "postgres" });
    if (request.method === "POST") return adminJSON({ success: true, discount: await promotions.save(request.headers, await readAdminJSON(request)) });
    if (request.method === "DELETE") { const id = url.searchParams.get("id") ?? ""; return adminJSON({ success: true, ...(await promotions.remove(request.headers, id)) }); }
    throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
  } catch (error) { return authErrorResponse(error); }
}
