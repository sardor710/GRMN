import { handleAccountRequest } from "../../../../server/account/runtime.ts";

// Session-owned account API; identity comes only from the auth session cookie.
// 0040 (owner 2026-12-06): POST adds a device by hand.
export const runtime = "nodejs";
export const GET = handleAccountRequest;
export const POST = handleAccountRequest;
