import { handleAdminRequest } from "../../../../server/auth/admin-runtime.ts";

export const runtime = "nodejs";
export async function GET(request: Request) {
  return handleAdminRequest("client-activity", request);
}
