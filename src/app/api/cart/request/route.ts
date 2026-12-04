import { handleCartRequest } from "../../../../server/cart/runtime.ts";

// 0037 (owner 2026-12-04): request-only models — POST /api/cart/request sends a request; POST /api/cart/offer puts a
// staff offer (72 h payment link) into the session's or guest's cart at the agreed price.
export const runtime = "nodejs";
export const POST = handleCartRequest;
