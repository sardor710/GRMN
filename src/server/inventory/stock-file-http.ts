import "server-only";
import type { Pool } from "pg";
import type { Permission, Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";
import { authErrorResponse } from "../auth/http.ts";
import { adminJSON } from "../auth/admin-service.ts";
import { requestURL } from "../auth/request-url.ts";
import { applyStockFile, buildStockWorkbook, listStockRows, MAX_STOCK_FILE_BYTES, MAX_STOCK_FILE_ROWS, parseStockFile, previewStockFile, type StockFileFormat } from "./stock-file.ts";

// /api/admin/inventory/stock-file (F1).
// GET ?format=xlsx|csv[&template=1] downloads every SKU's on-hand at `main` (catalog:read), or the template.
// POST multipart {mode: preview|apply, file, expected?, expectedPrices?} (catalog:write + inventory:write): preview
// never writes; apply writes stock through the ledger with `expected` (variantId → on-hand shown in the preview)
// and prices with `expectedPrices` (variantId → minor units shown, null = none) as the baselines.
const PATH = "/api/admin/inventory/stock-file";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MULTIPART_OVERHEAD = 64 * 1024;
const CONTENT_TYPES: Record<StockFileFormat, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const bad = (message = "Invalid or unknown fields"): never => { throw new AuthFailure("INVALID_INPUT", 400, message); };
const tooLarge = (): never => { throw new AuthFailure("INVALID_INPUT", 413, "The file is larger than 2 MB"); };

async function readBody(request: Request, max: number): Promise<Uint8Array> {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > max)) { await request.body?.cancel().catch(() => {}); tooLarge(); }
  const reader = request.body?.getReader();
  if (!reader) return bad("A file is required");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > max) { await reader.cancel().catch(() => {}); tooLarge(); }
      chunks.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks);
}

function parseExpected(value: FormDataEntryValue | null): Record<string, number> | undefined {
  if (value === null) return undefined;
  if (typeof value !== "string") return bad();
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return bad(); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return bad();
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length > MAX_STOCK_FILE_ROWS) bad();
  for (const [key, count] of entries) if (!UUID.test(key) || typeof count !== "number" || !Number.isInteger(count) || count < 0) bad();
  return Object.fromEntries(entries) as Record<string, number>;
}

// variantId → price (minor units) the preview showed, or null when the variant had none.
function parseExpectedPrices(value: FormDataEntryValue | null): Record<string, string | null> | undefined {
  if (value === null) return undefined;
  if (typeof value !== "string") return bad();
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return bad(); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return bad();
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length > MAX_STOCK_FILE_ROWS) bad();
  for (const [key, minor] of entries) if (!UUID.test(key) || (minor !== null && (typeof minor !== "string" || !/^(0|[1-9][0-9]{0,15})$/.test(minor)))) bad();
  return Object.fromEntries(entries) as Record<string, string | null>;
}

export function createStockFileHTTP(input: { pool: Pool; authorize: (headers: Headers, permission: Permission) => Promise<Principal>; baseURL: string }) {
  const { pool, authorize, baseURL } = input;
  return async function handleStockFile(request: Request): Promise<Response> {
    try {
      const url = requestURL(request, baseURL);
      if (url.origin !== baseURL || url.pathname !== PATH) bad();
      const params = [...url.searchParams];
      if (new Set(params.map(([key]) => key)).size !== params.length) bad();
      const query = Object.fromEntries(params);
      if (request.method === "GET") {
        const keys = Object.keys(query);
        if (!keys.every(key => key === "format" || key === "template")) bad();
        if (query.format !== "csv" && query.format !== "xlsx") bad();
        if (query.template !== undefined && query.template !== "1") bad();
        const format = query.format as StockFileFormat, template = query.template === "1";
        await authorize(request.headers, "catalog:read");
        const rows = template ? [{ sku: "EXAMPLE-SKU", qty: 7, price: 12990 }] : await listStockRows(pool);
        const bytes = await buildStockWorkbook(rows, format);
        const name = template ? `stock-template.${format}` : `stock-${new Date().toISOString().slice(0, 10)}.${format}`;
        return new Response(new Uint8Array(bytes), { headers: {
          "Content-Type": CONTENT_TYPES[format], "Content-Disposition": `attachment; filename="${name}"`,
          "Cache-Control": "no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff",
        } });
      }
      if (request.method !== "POST") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
      if (request.headers.get("origin") !== baseURL) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
      if (params.length) bad();
      await authorize(request.headers, "catalog:write");
      const principal = await authorize(request.headers, "inventory:write");
      const contentType = request.headers.get("content-type") ?? "";
      if (!/^multipart\/form-data;/i.test(contentType)) bad("A multipart upload is required");
      const body = await readBody(request, MAX_STOCK_FILE_BYTES + MULTIPART_OVERHEAD);
      let form: FormData;
      try { form = await new Response(body as BodyInit, { headers: { "content-type": contentType } }).formData(); } catch { return bad("The upload could not be read"); }
      const mode = form.get("mode"), file = form.get("file");
      if (mode !== "preview" && mode !== "apply") bad();
      if (!file || typeof file === "string") return bad("A file is required");
      if (file.size > MAX_STOCK_FILE_BYTES) tooLarge();
      const parsed = await parseStockFile(new Uint8Array(await file.arrayBuffer()), file.name);
      if (parsed.error) bad(parsed.error);
      if (mode === "preview") return adminJSON({ rows: parsed.rows.length, preview: await previewStockFile(pool, parsed.rows) });
      return adminJSON(await applyStockFile(pool, parsed.rows, principal.userId, parseExpected(form.get("expected")), parseExpectedPrices(form.get("expectedPrices"))));
    } catch (error) { return authErrorResponse(error); }
  };
}
