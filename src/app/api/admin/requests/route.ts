import { handleRequestsRequest } from "../../../../server/requests/runtime.ts";

// Request-only models (owner 2026-12-04): staff list requests, make 72 h offers, decline. PostgreSQL mode only.
export const runtime = "nodejs";
export async function GET(request: Request) { return handleRequestsRequest(request); }
export async function POST(request: Request) { return handleRequestsRequest(request); }
