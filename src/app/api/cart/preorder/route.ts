import { handleCartRequest } from "../../../../server/cart/runtime.ts";

// 0039 (owner 2026-12-06): the Pre-order button — the shopper's own pre-order cart now holds just this product.
export const runtime = "nodejs";
export const POST = handleCartRequest;
