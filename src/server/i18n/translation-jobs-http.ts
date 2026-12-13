import "server-only";
import { z } from "zod";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON, readAdminJSON } from "../auth/admin-service.ts";
import { requirePermission, requireStaffPrincipal } from "../auth/principal.ts";
import { requestURL } from "../auth/request-url.ts";
import { getDatabase } from "../db/client.ts";
import { productIdForKey } from "../cms/catalog-read.ts";
import { productTranslationStatus, queueProductTranslation } from "./translation-jobs.ts";
import { translationModelFromEnv } from "./machine-translate.ts";

const key = z.string().trim().min(1).max(200);
const body = z.object({ kind: z.literal("product"), key }).strict();

// POST /api/admin/translate/jobs { kind: "product", key } → queues a background translation of the SAVED product and returns
// its job; GET ?kind=product&key=… → the active (else latest) job or null. Staff with catalog:write only.
export async function handleTranslationJobRequest(request: Request): Promise<Response> {
  try {
    const runtime = getAuthRuntime(), baseURL = new URL(process.env.AUTH_BASE_URL!).origin;
    const post = request.method === "POST";
    if (!post && request.method !== "GET") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
    if (post && (requestURL(request, baseURL).origin !== baseURL || request.headers.get("origin") !== baseURL)) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
    const url = new URL(request.url);
    const parsed = post ? body.safeParse(await readAdminJSON(request, false, 4096)) : body.safeParse({ kind: url.searchParams.get("kind"), key: url.searchParams.get("key") });
    if (!parsed.success) throw new AuthFailure("INVALID_INPUT", 400, "Send { kind: \"product\", key }");
    await requireStaffPrincipal(runtime, request.headers);
    const principal = await requirePermission(runtime, request.headers, "catalog:write");
    const pool = getDatabase().pool;
    const productId = await productIdForKey(pool, parsed.data.key);
    if (!post) return adminJSON({ success: true, job: await productTranslationStatus(pool, productId) });
    if (!translationModelFromEnv()) throw new AuthFailure("DEPENDENCY_UNAVAILABLE", 503, "Automatic translation is not configured (ANTHROPIC_API_KEY or OPENROUTER_API_KEY)");
    return adminJSON({ success: true, job: await queueProductTranslation(pool, { productId, userId: principal.userId }) }, 202);
  } catch (error) {
    return authErrorResponse(error);
  }
}
