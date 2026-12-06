import { handleAdminRequest } from "../../../../../server/auth/admin-runtime.ts";

// Owner 2026-12-06: one client's orders and purchased models with serials (Admin ▸ Clients). PostgreSQL mode only.
export const runtime = "nodejs";
export async function GET(request: Request) {
  return handleAdminRequest("client-history", request);
}
