import "server-only";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON, readAdminJSON } from "../auth/admin-service.ts";
import { requestURL } from "../auth/request-url.ts";
import type { SellingService } from "./selling.ts";

// /api/admin/products/selling. GET ?productId= (catalog:read); POST {action:"delivery"|"variants", ...} (catalog:write).
const bad = (): never => { throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown fields"); };

export function createSellingHTTP({ service, baseURL }: { service: SellingService; baseURL: string }) {
  return async function handleSelling(request: Request): Promise<Response> {
    try {
      const url = requestURL(request, baseURL);
      if (url.origin !== baseURL || url.pathname !== "/api/admin/products/selling") bad();
      const params = [...url.searchParams];
      if (request.method === "GET") {
        if (params.length !== 1 || params[0][0] !== "productId") bad();
        return adminJSON(await service.get(request.headers, params[0][1]));
      }
      if (request.method !== "POST") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
      if (request.headers.get("origin") !== baseURL) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
      if (params.length) bad();
      const body = await readAdminJSON(request);
      if (!body || typeof body !== "object" || Array.isArray(body)) bad();
      const { action, ...rest } = body as Record<string, unknown>;
      if (action === "delivery") return adminJSON(await service.setDelivery(request.headers, rest));
      if (action === "variants") return adminJSON(await service.setVariants(request.headers, rest));
      return bad();
    } catch (error) { return authErrorResponse(error); }
  };
}
