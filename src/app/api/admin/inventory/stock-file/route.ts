import { handleStockFileRequest } from "../../../../../server/inventory/runtime.ts";

// Staff stock file (F1): GET ?format=xlsx|csv[&template=1] downloads stock or the template (catalog:read);
// POST multipart mode=preview|apply uploads a stock file (catalog:write + inventory:write). PostgreSQL mode only.
export const runtime = "nodejs";
export async function GET(request: Request) {
  return handleStockFileRequest(request);
}
export async function POST(request: Request) {
  return handleStockFileRequest(request);
}
