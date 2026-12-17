import "server-only";
import { getDatabase } from "../db/client.ts";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON } from "../auth/admin-service.ts";
import { requirePermission, requireStaffPrincipal } from "../auth/principal.ts";
import { requestURL } from "../auth/request-url.ts";
import { cmsBackend } from "../cms/source.ts";
import { createClientActivityReports, type ClientActivityReports } from "./client-activity.ts";

// Owner 2026-12-15, PostgreSQL mode only, needs customers:read:
// GET /api/admin/client-activity?view=summary&from=YYYY-MM-DD&to=YYYY-MM-DD
// GET /api/admin/client-activity?view=pages&from=…&to=…&client=<client id>|user

const bad = (): never => { throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown fields"); };

export function createClientActivityHandler({ reports, baseURL }: { reports: ClientActivityReports; baseURL: string }) {
  return async function handle(request: Request): Promise<Response> {
    try {
      if (request.method !== "GET") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
      const url = requestURL(request, baseURL);
      if (url.origin !== baseURL) bad();
      const params = [...url.searchParams];
      if (new Set(params.map(([name]) => name)).size !== params.length) bad();
      const { view, ...rest } = Object.fromEntries(params);
      if (view === "summary") return adminJSON(await reports.summary(request.headers, rest));
      if (view === "pages") return adminJSON(await reports.pages(request.headers, rest));
      return bad();
    } catch (error) { return authErrorResponse(error); }
  };
}

export async function handleClientActivityRequest(request: Request): Promise<Response> {
  try {
    if (cmsBackend() !== "postgres") throw new AuthFailure("DEPENDENCY_UNAVAILABLE", 503, "Client activity is not available");
    const runtime = getAuthRuntime();
    const reports = createClientActivityReports({
      pool: getDatabase().pool,
      authorize: async headers => { await requireStaffPrincipal(runtime, headers); return requirePermission(runtime, headers, "customers:read"); },
    });
    return createClientActivityHandler({ reports, baseURL: new URL(process.env.AUTH_BASE_URL!).origin })(request);
  } catch (error) { return authErrorResponse(error); }
}
