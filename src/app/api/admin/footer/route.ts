import { handleAdminRequest } from "../../../../server/auth/admin-runtime.ts";

// Admin footer builder config (plan M2): GET and PUT {version, columns|null}.
export const runtime = "nodejs";
export async function GET(request: Request) { return handleAdminRequest("footer", request); }
export async function PUT(request: Request) { return handleAdminRequest("footer", request); }
