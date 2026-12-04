import "server-only";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON, readAdminJSON } from "../auth/admin-service.ts";
import { requestURL } from "../auth/request-url.ts";
import type { RequestsService } from "./service.ts";

// /api/admin/requests. GET [?status=] lists requests (orders:read); POST {action:"contacted"|"note"|"offer"|"decline",...}
// changes one (orders:fulfill). "offer" returns the 72 h payment links once; making a new offer replaces the old link.
const bad = (): never => { throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown fields"); };

export function createRequestsHTTP({ service, baseURL }: { service: RequestsService; baseURL: string }) {
  return async function handleRequests(request: Request): Promise<Response> {
    try {
      const url = requestURL(request, baseURL);
      if (url.origin !== baseURL || url.pathname !== "/api/admin/requests") bad();
      const params = [...url.searchParams];
      if (request.method === "GET") {
        if (params.some(([key]) => key !== "status") || params.length > 1) bad();
        return adminJSON(await service.list(request.headers, Object.fromEntries(params)));
      }
      if (request.method !== "POST") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
      if (request.headers.get("origin") !== baseURL) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
      if (params.length) bad();
      const body = await readAdminJSON(request);
      if (!body || typeof body !== "object" || Array.isArray(body)) bad();
      const { action, ...rest } = body as Record<string, unknown>;
      if (action === "contacted") return adminJSON(await service.markContacted(request.headers, rest));
      if (action === "note") return adminJSON(await service.note(request.headers, rest));
      if (action === "offer") return adminJSON(await service.offer(request.headers, rest));
      if (action === "decline") return adminJSON(await service.decline(request.headers, rest));
      return bad();
    } catch (error) { return authErrorResponse(error); }
  };
}
