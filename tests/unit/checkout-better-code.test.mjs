// Owner 2026-11-27 (plan 2026-11-27-variant-photos-discounts-groups-xl, T7.5): a customer can enter another promo code,
// but it replaces the current one only when the order becomes cheaper; and promo-code refusals carry the amounts.
import assert from "node:assert/strict";
import test from "node:test";
import { createCheckoutClient, pickBetterQuote, quoteSavingsMinor, couponErrorKey } from "../../src/lib/checkout-client.ts";
import { CartRequestError } from "../../src/lib/cart-client.ts";

const K = amountMinor => ({ amountMinor: String(amountMinor), currency: "KZT" });
const quote = (total, discount = 0, campaigns = []) => ({ total: K(total), discount: K(discount), campaigns: campaigns.map(a => ({ code: "C", name: "C", amount: K(a) })) });

test("a new code replaces the current one only when the total is lower", () => {
  assert.equal(pickBetterQuote(null, quote(100)), "candidate");
  assert.equal(pickBetterQuote(quote(18000000), quote(17000000)), "candidate");
  assert.equal(pickBetterQuote(quote(17000000), quote(18000000)), "current");
  assert.equal(pickBetterQuote(quote(17000000), quote(17000000)), "current", "a tie keeps the code already applied");
});

test("savings add the code discount and the campaign savings", () => {
  assert.equal(quoteSavingsMinor(quote(0, 2000000, [500000, 250000])), "2750000");
  assert.equal(quoteSavingsMinor({ total: K(1), discount: K(0) }), "0", "quotes without campaigns (older servers) count the code only");
});

test("promo-code refusals map to message keys; COUPON_NOT_BETTER keeps the amounts from the server", async () => {
  const fetcher = async () => ({ ok: false, status: 409, json: async () => ({ error: { code: "COUPON_NOT_BETTER", message: "x", details: { currentDiscountMinor: "1000000", codeDiscountMinor: "800000" } } }) });
  const error = await createCheckoutClient(fetcher).quote({ cartVersion: 1, displayCurrency: "KZT", delivery: { kind: "saved", addressId: "a", version: 1 }, couponCode: "save8k" }).catch(e => e);
  assert.ok(error instanceof CartRequestError);
  assert.deepEqual(error.details, { currentDiscountMinor: "1000000", codeDiscountMinor: "800000" });
  assert.equal(couponErrorKey(error), "couponErrors.COUPON_NOT_BETTER");
  assert.equal(couponErrorKey(new CartRequestError(409, "COUPON_NOT_FOR_ACCOUNT", "x")), "couponErrors.COUPON_NOT_FOR_ACCOUNT");
  assert.equal(couponErrorKey(new CartRequestError(409, "COUPON_SIGN_IN_REQUIRED", "x")), "couponErrors.COUPON_SIGN_IN_REQUIRED");
  assert.equal(couponErrorKey(new CartRequestError(409, "CART_EMPTY", "x")), null);
  assert.equal(couponErrorKey(new Error("x")), null);
});

// Final review I1: a promo code refused when the order is placed (a campaign started, the customer left the group, …)
// needs a fresh review, not an endless retry of the same stale quote.
test("I1: promo-code refusals at placement lead to a new review", async () => {
  const { checkoutRecovery } = await import("../../src/lib/checkout-client.ts");
  for (const code of ["COUPON_NOT_BETTER", "COUPON_NOT_FOR_ACCOUNT", "COUPON_SIGN_IN_REQUIRED", "COUPON_MINIMUM_NOT_MET", "COUPON_NOT_APPLICABLE"])
    assert.equal(checkoutRecovery(new CartRequestError(409, code, "x")), "requote", code);
});
