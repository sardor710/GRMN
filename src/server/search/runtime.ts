import "server-only";
import type { SearchLocale, SearchResponse } from "../../contracts/search.ts";
import { searchIndex, type SearchIndex } from "../../lib/search/engine.ts";
import { AuthFailure } from "../auth/config.ts";
import { trustedClientAddress } from "../operations/rate-limit.ts";
import { getSearchIndex } from "./index-store.ts";

// Smart search M3 (plan 2026-12-04, T3.3): public GET /api/search?q=&lang=&limit=.
// - q: at most 100 characters. It is NOT trimmed before the engine: a trailing space tells the engine the last word
//   is finished ("forerunner 97" still prefix-matches 970, "forerunner 97 " does not). Blank q → 200 empty, without
//   touching the index (so it never waits on, or fails with, a warming index).
// - lang: en | ru | kk (default en), else 400. limit: integer 1–48 (default 6; the header asks 6, the live results page 48), else 400.
// - Rate limit: 120 requests per minute per trusted client address, in this process's memory (no database write per
//   keystroke). Without a trusted proxy (development) there is no client identity and the limit is skipped, as in
//   src/server/operations/rate-limit.ts.
// - 200 responses: Cache-Control public, max-age=30. Every response: Server-Timing search;dur=<ms>. No PII is read
//   or returned; errors use the shared { error: { code, message } } shape.

const MAX_QUERY = 100;
const DEFAULT_LIMIT = 6;
const MAX_LIMIT = 48;
const PER_CLIENT_PER_MINUTE = 120;
const WINDOW_MS = 60_000;
const MAX_TRACKED_CLIENTS = 10_000;
const LOCALES: readonly SearchLocale[] = ["en", "ru", "kk"];

interface Options {
  getIndex?: () => Promise<SearchIndex>;
  env?: Readonly<Record<string, string | undefined>>;
  now?: () => number;
}

const invalid = (message: string): never => {
  throw new AuthFailure("INVALID_INPUT", 400, message);
};

function parseLocale(value: string | null): SearchLocale {
  if (value === null || value === "") return "en";
  return (LOCALES as readonly string[]).includes(value) ? (value as SearchLocale) : invalid("lang must be en, ru or kk");
}

function parseLimit(value: string | null): number {
  if (value === null || value === "") return DEFAULT_LIMIT;
  const limit = /^\d{1,2}$/.test(value) ? Number(value) : NaN;
  return limit >= 1 && limit <= MAX_LIMIT ? limit : invalid(`limit must be an integer from 1 to ${MAX_LIMIT}`);
}

/** The shared error shape (as authErrorResponse), without pulling the auth stack into this public route. */
function errorResponse(failure: AuthFailure): Response {
  const response = Response.json({ error: { code: failure.code, message: failure.message } }, { status: failure.status, headers: { "Cache-Control": "no-store" } });
  if (failure.retryAfter) response.headers.set("Retry-After", String(failure.retryAfter));
  return response;
}

export function createSearchHandler({ getIndex = getSearchIndex, env = process.env, now = Date.now }: Options = {}) {
  // Fixed one-minute windows per client address.
  const windows = new Map<string, { start: number; hits: number }>();

  function limit(headers: Headers): void {
    const address = trustedClientAddress(headers, env);
    if (!address) return;
    const at = now();
    let window = windows.get(address);
    if (!window || at - window.start >= WINDOW_MS) {
      if (!window && windows.size >= MAX_TRACKED_CLIENTS) {
        for (const [key, value] of windows) if (at - value.start >= WINDOW_MS) windows.delete(key);
        // Still full of live windows: drop the oldest entries rather than grow without bound.
        for (const key of windows.keys()) {
          if (windows.size < MAX_TRACKED_CLIENTS) break;
          windows.delete(key);
        }
      }
      window = { start: at, hits: 0 };
      windows.delete(address);
      windows.set(address, window);
    }
    if (++window.hits > PER_CLIENT_PER_MINUTE) {
      throw new AuthFailure("RATE_LIMITED", 429, "Too many searches; try again shortly", Math.max(1, Math.ceil((window.start + WINDOW_MS - at) / 1000)));
    }
  }

  return async function handleSearch(request: Request): Promise<Response> {
    const started = performance.now();
    let response: Response;
    try {
      limit(request.headers);
      const params = new URL(request.url).searchParams;
      const locale = parseLocale(params.get("lang"));
      const max = parseLimit(params.get("limit"));
      const raw = (params.get("q") ?? "").slice(0, MAX_QUERY);
      const result: SearchResponse = raw.trim() ? searchIndex(await getIndex(), raw, locale, max) : { query: "", hits: [], completions: [], categories: [] };
      response = Response.json(result, { headers: { "Cache-Control": "public, max-age=30" } });
    } catch (error) {
      if (!(error instanceof AuthFailure)) console.error("Search request failed unexpectedly");
      response = errorResponse(error instanceof AuthFailure ? error : new AuthFailure("SEARCH_UNAVAILABLE", 503, "Search is unavailable"));
    }
    response.headers.set("Server-Timing", `search;dur=${(performance.now() - started).toFixed(1)}`);
    return response;
  };
}

let handler: ReturnType<typeof createSearchHandler> | undefined;

export async function handleSearchRequest(request: Request): Promise<Response> {
  handler ??= createSearchHandler();
  return handler(request);
}
