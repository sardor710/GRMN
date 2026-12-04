import "server-only";
import { getDatabase } from "../db/client.ts";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { requirePermission, requireStaffPrincipal } from "../auth/principal.ts";
import { cmsBackend } from "../cms/source.ts";
import { createSellingService } from "./selling.ts";
import { createSellingHTTP } from "./selling-http.ts";

let handler: ReturnType<typeof createSellingHTTP> | undefined;

export async function handleSellingRequest(request: Request): Promise<Response> {
  try {
    if (cmsBackend() !== "postgres") throw new AuthFailure("DEPENDENCY_UNAVAILABLE", 503, "Selling settings are not available");
    if (!handler) {
      const runtime = getAuthRuntime();
      const service = createSellingService({
        pool: getDatabase().pool,
        authorize: async (headers, permission) => { await requireStaffPrincipal(runtime, headers); return requirePermission(runtime, headers, permission); },
      });
      handler = createSellingHTTP({ service, baseURL: new URL(process.env.AUTH_BASE_URL!).origin });
    }
    return await handler(request);
  } catch (error) { return authErrorResponse(error); }
}
