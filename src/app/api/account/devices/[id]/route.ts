import { handleAccountRequest } from "../../../../../server/account/runtime.ts";

// 0040 (owner 2026-12-06): DELETE removes a device the customer added by hand (only their own).
export const runtime = "nodejs";
export const DELETE = handleAccountRequest;
