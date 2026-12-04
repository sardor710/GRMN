import { handleSearchRequest } from "../../../server/search/runtime.ts";

// Smart search (plan 2026-12-04 M3): public, rate-limited product search for the header predictions.
// GET handlers are dynamic by default in Next 16; the handler sets Cache-Control itself.
export const runtime = "nodejs";
export const GET = handleSearchRequest;
