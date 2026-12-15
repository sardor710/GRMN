import "server-only";
import { getDatabase } from "../db/client.ts";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON } from "../auth/admin-service.ts";
import { requireSuperAdmin } from "../auth/principal.ts";
import { requestURL } from "../auth/request-url.ts";
import { cmsBackend } from "../cms/source.ts";
import { createLoginLogReports, type LoginLogReports } from "./login-log-reports.ts";

// Owner 2026-12-15, PostgreSQL mode only, super_admin only:
// GET /api/admin/logs?from=YYYY-MM-DD&to=YYYY-MM-DD[&account=<uuid>][&outcome=success|failure][&page=n]

/** The request handler, given its dependencies (so tests can supply their own). */
export function createLogsHandler({ reports, baseURL }: { reports: LoginLogReports; baseURL: string }) {
  return async function handle(request: Request): Promise<Response> {
    try {
      if (request.method !== "GET") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
      const url = requestURL(request, baseURL);
      if (url.origin !== baseURL) throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown fields");
      const params = [...url.searchParams];
      if (new Set(params.map(([name]) => name)).size !== params.length) throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown fields");
      return adminJSON(await reports.list(request.headers, Object.fromEntries(params)));
    } catch (error) { return authErrorResponse(error); }
  };
}

export async function handleLogsRequest(request: Request): Promise<Response> {
  try {
    if (cmsBackend() !== "postgres") throw new AuthFailure("DEPENDENCY_UNAVAILABLE", 503, "Logs are not available");
    const runtime = getAuthRuntime();
    const reports = createLoginLogReports({ pool: getDatabase().pool, authorize: headers => requireSuperAdmin(runtime, headers) });
    return createLogsHandler({ reports, baseURL: new URL(process.env.AUTH_BASE_URL!).origin })(request);
  } catch (error) { return authErrorResponse(error); }
}
