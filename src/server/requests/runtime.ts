import "server-only";
import { getDatabase } from "../db/client.ts";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { requirePermission, requireStaffPrincipal } from "../auth/principal.ts";
import { cmsBackend } from "../cms/source.ts";
import { createRequestsService } from "./service.ts";
import { createRequestsHTTP } from "./http.ts";

let handler: ReturnType<typeof createRequestsHTTP> | undefined;

export async function handleRequestsRequest(request: Request): Promise<Response> {
  try {
    if (cmsBackend() !== "postgres") throw new AuthFailure("DEPENDENCY_UNAVAILABLE", 503, "Requests are not available");
    if (!handler) {
      const runtime = getAuthRuntime(), baseURL = new URL(process.env.AUTH_BASE_URL!).origin;
      const service = createRequestsService({
        pool: getDatabase().pool, baseURL,
        authorize: async (headers, permission) => { await requireStaffPrincipal(runtime, headers); return requirePermission(runtime, headers, permission); },
      });
      handler = createRequestsHTTP({ service, baseURL });
    }
    return await handler(request);
  } catch (error) { return authErrorResponse(error); }
}
