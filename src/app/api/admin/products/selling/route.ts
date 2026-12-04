import { handleSellingRequest } from "../../../../../server/catalog/selling-runtime.ts";

// Product selling settings (owner 2026-12-04): delivery line, variant pre-order and request-only. PostgreSQL mode only.
export const runtime = "nodejs";
export async function GET(request: Request) { return handleSellingRequest(request); }
export async function POST(request: Request) { return handleSellingRequest(request); }
