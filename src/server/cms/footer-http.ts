import "server-only";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON, readAdminJSON } from "../auth/admin-service.ts";
import { requestURL } from "../auth/request-url.ts";
import type { FooterConfig } from "../../lib/footer/schema.ts";
import type { InfoPageService } from "./info-pages.ts";
import { builtinFooterBottom, builtinFooterColumns, legalPageDraft } from "./footer-builtin.ts";

// /api/admin/footer and /api/admin/info-pages (plan M2). Permission content:write is checked by the services; this
// adapter checks origin, method, query keys and body size.
//   GET    footer                  {config: {version, columns|null, legal?, copyright?, showPayments?}, builtin: {columns, legal, copyright}}
//   GET    footer?legalDraft=terms {draft}  the built-in text of a legal page as editable HTML (terms, privacy, offer, payment, about, contact, shipping-returns)
//   PUT    footer                  {version, columns|null}  columns null = back to the built-in footer
//   GET    info-pages              {items}            GET info-pages?id=<uuid>  {page}
//   POST   info-pages              create (no id)     PATCH info-pages  update (id + version)
//   DELETE info-pages?id=&version=   archive; also removes footer items (answers with the new footer when it changed)
const BODY_MAX = 4 * 1024 * 1024; // a trilingual 400 000-character body is about 1.2 MB
const bad = (message = "Invalid or unknown fields"): never => { throw new AuthFailure("INVALID_INPUT", 400, message); };
function query(url: URL, allowed: readonly string[]): Record<string, string> {
  const result: Record<string, string> = Object.create(null);
  for (const [key, value] of url.searchParams) { if (!allowed.includes(key) || Object.hasOwn(result, key)) bad(); result[key] = value; }
  return result;
}
interface FooterServiceLike { get(headers: Headers): Promise<FooterConfig>; save(headers: Headers, raw: unknown): Promise<FooterConfig> }

function check(request: Request, baseURL: string, path: string): URL {
  const url = requestURL(request, baseURL);
  if (url.origin !== baseURL || url.pathname.replace(/\/$/, "") !== path) bad();
  if (request.method !== "GET" && request.method !== "HEAD" && request.headers.get("origin") !== baseURL) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
  return url;
}
const notAllowed = (): never => { throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed"); };

export function createFooterHTTP({ service, baseURL }: { service: FooterServiceLike; baseURL: string }) {
  return async function handleFooter(request: Request): Promise<Response> {
    try {
      const url = check(request, baseURL, "/api/admin/footer");
      const { legalDraft } = query(url, ["legalDraft"]);
      if (request.method === "GET" && legalDraft !== undefined) {
        const config = await service.get(request.headers); // content:write, same as the editor
        void config;
        const draft = legalPageDraft(legalDraft);
        if (!draft) throw new AuthFailure("NOT_FOUND", 404, "There is no built-in page with that address");
        return adminJSON({ draft });
      }
      if (legalDraft !== undefined) bad();
      if (request.method === "GET") return adminJSON({ config: await service.get(request.headers), builtin: { columns: builtinFooterColumns(), ...builtinFooterBottom() } });
      if (request.method === "PUT") return adminJSON({ config: await service.save(request.headers, await readAdminJSON(request, true, BODY_MAX)) });
      return notAllowed();
    } catch (error) { return authErrorResponse(error); }
  };
}

export function createInfoPagesHTTP({ service, baseURL }: { service: InfoPageService; baseURL: string }) {
  return async function handleInfoPages(request: Request): Promise<Response> {
    try {
      const url = check(request, baseURL, "/api/admin/info-pages");
      const method = request.method;
      if (method === "GET") {
        const { id } = query(url, ["id"]);
        return id === undefined ? adminJSON(await service.list(request.headers)) : adminJSON({ page: await service.get(request.headers, id) });
      }
      if (method === "POST" || method === "PATCH") {
        query(url, []);
        const body = await readAdminJSON(request, true, BODY_MAX);
        if (!body || typeof body !== "object" || Array.isArray(body)) bad();
        const hasId = "id" in (body as object);
        if (method === "POST" && hasId) bad("A new page gets a server-generated id");
        if (method === "PATCH" && !hasId) bad("Missing page id");
        return adminJSON({ page: await service.save(request.headers, body) }, method === "POST" ? 201 : 200);
      }
      if (method === "DELETE") {
        const { id, version } = query(url, ["id", "version"]);
        if (!id || !version || !/^[1-9][0-9]{0,9}$/.test(version)) bad();
        return adminJSON(await service.remove(request.headers, id, Number(version)));
      }
      return notAllowed();
    } catch (error) { return authErrorResponse(error); }
  };
}
