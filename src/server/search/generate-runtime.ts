import "server-only";
import { z } from "zod";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse, type createAuthFoundation } from "../auth/http.ts";
import { adminJSON, readAdminJSON } from "../auth/admin-service.ts";
import { requirePermission, requireStaffPrincipal } from "../auth/principal.ts";
import { requestURL } from "../auth/request-url.ts";
import { isDailyLimitError, aiChatFromEnv, type ChatFunction } from "../i18n/machine-translate.ts";
import { generateSearchWords } from "./generate-words.ts";

// POST /api/admin/search-words { name, family, categories, options } → { en, ru, kk, model } (smart search M2,
// owner 2026-12-04). The editor's current product goes in; AI-suggested search words come back. Nothing is
// saved here: staff review the words and save the product as usual. Same origin, staff with catalog:write.

/** Generous for one product (200 option labels of 100 characters do not fit; the editor sends unique labels). */
export const MAX_SEARCH_WORDS_BODY_BYTES = 16 * 1024;
const text = (max: number) => z.string().max(max);
const body = z.object({
  name: text(200).trim().min(1, "Give the product a name first"),
  family: text(100).nullish(),
  categories: z.array(text(100)).max(20).default([]),
  options: z.array(text(100)).max(200).default([]),
}).strict();

type AuthRuntime = ReturnType<typeof createAuthFoundation>;

/** A model-call failure none of the mappings below knows (network error, client bug): answered as 503 AI unavailable. */
class ChatUnavailable extends Error {}
const isMappedChatError = (error: unknown): boolean =>
  error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError" || isDailyLimitError(error) || /^(Translation|AI) service/.test(error.message));
export interface SearchWordsGenerator { chat: ChatFunction; model: string }

export function createSearchWordsHandler(deps: { runtime: AuthRuntime; baseURL: string; generator: SearchWordsGenerator | null }) {
  return async function handle(request: Request): Promise<Response> {
    try {
      const { runtime, baseURL, generator } = deps;
      if (request.method !== "POST") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
      if (requestURL(request, baseURL).origin !== baseURL || request.headers.get("origin") !== baseURL) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
      await requireStaffPrincipal(runtime, request.headers);
      await requirePermission(runtime, request.headers, "catalog:write");
      const parsed = body.safeParse(await readAdminJSON(request, false, MAX_SEARCH_WORDS_BODY_BYTES));
      if (!parsed.success) throw new AuthFailure("INVALID_INPUT", 400, "Send { name, family, categories, options }");
      if (!generator) throw new AuthFailure("DEPENDENCY_UNAVAILABLE", 503, "AI search words are not configured (ANTHROPIC_API_KEY or OPENROUTER_API_KEY)");
      const { name, family, categories, options } = parsed.data;
      const chat: ChatFunction = async messages => {
        try { return await generator.chat(messages); }
        catch (error) { throw isMappedChatError(error) ? error : new ChatUnavailable(); }
      };
      const words = await generateSearchWords(chat, { name, family: family ?? null, categories, options });
      return adminJSON({ ...words, model: generator.model });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return adminJSON({ error: { code: "DEPENDENCY_UNAVAILABLE", message: "The AI service took too long. Press Generate again." } }, 503);
      if (error instanceof Error && error.message === "SEARCH_WORDS_UNPARSABLE") return adminJSON({ error: { code: "SEARCH_WORDS_UNPARSABLE", message: "The AI answer could not be read. Press Generate again." } }, 502);
      if (isDailyLimitError(error)) return adminJSON({ error: { code: "RATE_LIMITED", message: `${(error as Error).message}.` } }, 429);
      if (error instanceof ChatUnavailable) return adminJSON({ error: { code: "DEPENDENCY_UNAVAILABLE", message: "The AI service is unavailable. Try again in a minute." } }, 503);
      if (error instanceof Error && /^(Translation|AI) service/.test(error.message)) return adminJSON({ error: { code: "DEPENDENCY_UNAVAILABLE", message: `${error.message.replace(/^(Translation|AI) service/, "The AI service")}. Try again in a minute.` } }, 503);
      return authErrorResponse(error);
    }
  };
}

/** The route's handler: the app's auth runtime, AUTH_BASE_URL and the OpenRouter key/model from the environment. */
export async function handleSearchWordsRequest(request: Request): Promise<Response> {
  let handler: (request: Request) => Promise<Response>;
  try {
    handler = createSearchWordsHandler({ runtime: getAuthRuntime(), baseURL: new URL(process.env.AUTH_BASE_URL!).origin, generator: aiChatFromEnv() });
  } catch (error) { return authErrorResponse(error); }
  return handler(request);
}
