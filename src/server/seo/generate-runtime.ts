import "server-only";
import { z } from "zod";
import { getAuthRuntime } from "../auth/runtime.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse, type createAuthFoundation } from "../auth/http.ts";
import { adminJSON, readAdminJSON } from "../auth/admin-service.ts";
import { requirePermission, requireStaffPrincipal } from "../auth/principal.ts";
import { requestURL } from "../auth/request-url.ts";
import { aiChatFromEnv, isDailyLimitError, type ChatFunction } from "../i18n/machine-translate.ts";

// POST /api/admin/seo-generate { kind, name, description?, category?, specs?, locale? } → { seoTitle, seoDescription,
// focusKeywords, model } (owner 2026-12-12: Claude Haiku 5.5 writes the SEO meta and keywords). The editor's current
// record goes in; nothing is saved here. Same origin; staff with catalog:write (product) or content:write (blog).
export const MAX_SEO_BODY_BYTES = 32 * 1024;
const text = (max: number) => z.string().max(max);
const body = z.object({
  kind: z.enum(["product", "blog"]),
  name: text(300).trim().min(1, "Give it a name first"),
  description: text(4000).nullish(),
  category: text(200).nullish(),
  specs: z.array(z.object({ label: text(100), value: text(200) }).strict()).max(12).default([]),
  locale: z.enum(["en", "ru", "kk"]).default("en"),
}).strict();
const answer = z.object({ seoTitle: z.string(), seoDescription: z.string(), focusKeywords: z.array(z.string()) });

const LANGUAGE = { en: "English", ru: "Russian", kk: "Kazakh (Kazakh Cyrillic alphabet only)" } as const;
type AuthRuntime = ReturnType<typeof createAuthFoundation>;
export interface SeoGenerator { chat: ChatFunction; model: string }

/** Cuts at a word boundary so a title or description never ends mid-word. */
export function fit(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1), space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : clean.slice(0, max)).replace(/[\s,;:–-]+$/, "");
}

export function normalizeSeo(raw: unknown): { seoTitle: string; seoDescription: string; focusKeywords: string[] } | null {
  const parsed = answer.safeParse(raw);
  if (!parsed.success) return null;
  const seen = new Set<string>(), keywords: string[] = [];
  for (const item of parsed.data.focusKeywords) {
    const keyword = item.replace(/\s+/g, " ").trim().slice(0, 60), key = keyword.toLowerCase();
    if (keyword && !seen.has(key)) { seen.add(key); keywords.push(keyword); }
    if (keywords.length === 8) break;
  }
  const seoTitle = fit(parsed.data.seoTitle, 60), seoDescription = fit(parsed.data.seoDescription, 160);
  return seoTitle && seoDescription && keywords.length ? { seoTitle, seoDescription, focusKeywords: keywords } : null;
}

export function seoMessages(input: z.infer<typeof body>) {
  const system = `You write search-engine metadata for an online store that sells official Garmin products in Kazakhstan. Write in ${LANGUAGE[input.locale]}. ` +
    "Keep brand and product names, model numbers, units and numbers unchanged. Be accurate: use only facts present in the input, never invent features, prices or claims. " +
    "seoTitle: at most 60 characters, the product or article name first. seoDescription: 120 to 160 characters, natural and useful for a shopper, ending on a whole sentence. " +
    "focusKeywords: 5 to 8 distinct search phrases people would type, most important first. " +
    'Answer with one JSON object only: {"seoTitle": string, "seoDescription": string, "focusKeywords": string[]}.';
  const user = JSON.stringify({ kind: input.kind, name: input.name, category: input.category ?? null, description: input.description ?? null, specs: input.specs });
  return [{ role: "system" as const, content: system }, { role: "user" as const, content: user }];
}

export function createSeoHandler(deps: { runtime: AuthRuntime; baseURL: string; generator: SeoGenerator | null }) {
  return async function handle(request: Request): Promise<Response> {
    try {
      const { runtime, baseURL, generator } = deps;
      if (request.method !== "POST") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
      if (requestURL(request, baseURL).origin !== baseURL || request.headers.get("origin") !== baseURL) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
      await requireStaffPrincipal(runtime, request.headers);
      const parsed = body.safeParse(await readAdminJSON(request, false, MAX_SEO_BODY_BYTES));
      if (!parsed.success) throw new AuthFailure("INVALID_INPUT", 400, "Send { kind, name, description, category, specs }");
      await requirePermission(runtime, request.headers, parsed.data.kind === "product" ? "catalog:write" : "content:write");
      if (!generator) throw new AuthFailure("DEPENDENCY_UNAVAILABLE", 503, "AI SEO is not configured (ANTHROPIC_API_KEY or OPENROUTER_API_KEY)");
      let content: string;
      try { content = await generator.chat(seoMessages(parsed.data)); }
      catch (error) {
        if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw error;
        if (isDailyLimitError(error)) throw error;
        throw new Error("AI service unavailable");
      }
      let raw: unknown = null;
      try { const json = content.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, ""); raw = JSON.parse(json.slice(json.indexOf("{"), json.lastIndexOf("}") + 1)); } catch { /* handled below */ }
      const result = normalizeSeo(raw);
      if (!result) return adminJSON({ error: { code: "SEO_UNPARSABLE", message: "The AI answer could not be read. Press Auto-Generate again." } }, 502);
      return adminJSON({ ...result, model: generator.model });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return adminJSON({ error: { code: "DEPENDENCY_UNAVAILABLE", message: "The AI service took too long. Press Auto-Generate again." } }, 503);
      if (isDailyLimitError(error)) return adminJSON({ error: { code: "RATE_LIMITED", message: `${(error as Error).message}.` } }, 429);
      if (error instanceof Error && /^AI service/.test(error.message)) return adminJSON({ error: { code: "DEPENDENCY_UNAVAILABLE", message: "The AI service is unavailable. Try again in a minute." } }, 503);
      return authErrorResponse(error);
    }
  };
}

export async function handleSeoRequest(request: Request): Promise<Response> {
  let handler: (request: Request) => Promise<Response>;
  try { handler = createSeoHandler({ runtime: getAuthRuntime(), baseURL: new URL(process.env.AUTH_BASE_URL!).origin, generator: aiChatFromEnv() }); }
  catch (error) { return authErrorResponse(error); }
  return handler(request);
}
