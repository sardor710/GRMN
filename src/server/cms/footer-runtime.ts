import "server-only";
import { getDatabase } from "../db/client.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { cmsBackend } from "./source.ts";
import { authorizeCMS } from "./runtime.ts";
import { createFooterService, resolveFooterWithBottom } from "./footer.ts";
import type { FooterLocale, ResolvedFooterBottom, ResolvedFooterColumn } from "../../lib/footer/schema.ts";
import { createInfoPageService } from "./info-pages.ts";
import { createFooterHTTP, createInfoPagesHTTP } from "./footer-http.ts";

// Footer and info-page admin APIs exist only in PostgreSQL mode (like the catalog API).
function context() {
  if (cmsBackend() !== "postgres") throw new AuthFailure("NOT_IMPLEMENTED", 501, "The footer builder requires the PostgreSQL backend");
  return { pool: getDatabase().pool, authorize: authorizeCMS, baseURL: new URL(process.env.AUTH_BASE_URL!).origin };
}
export async function handleFooterRequest(request: Request): Promise<Response> {
  try { const c = context(); return await createFooterHTTP({ service: createFooterService(c), baseURL: c.baseURL })(request); } catch (error) { return authErrorResponse(error); }
}
export async function handleInfoPagesRequest(request: Request): Promise<Response> {
  try { const c = context(); return await createInfoPagesHTTP({ service: createInfoPageService(c), baseURL: c.baseURL })(request); } catch (error) { return authErrorResponse(error); }
}

export type StorefrontFooter = { columns: ResolvedFooterColumn[] | null } & ResolvedFooterBottom;
const BUILTIN: StorefrontFooter = { columns: null, legal: null, copyright: null, showPayments: true };

/** The configured footer for the storefront; null fields keep the built-in parts (legacy backend, no config, database trouble). */
export async function getStorefrontFooter(locale: FooterLocale): Promise<StorefrontFooter> {
  if (cmsBackend() !== "postgres") return BUILTIN;
  try { return await resolveFooterWithBottom(locale, getDatabase().pool); }
  catch (error) { console.error("footer: using the built-in footer,", error instanceof Error ? error.message : error); return BUILTIN; }
}
