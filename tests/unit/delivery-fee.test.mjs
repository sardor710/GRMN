// Plan 2026-12-04 F2 (owner): fixed-fee products are charged their fee per unit, summed; free products ride along free.
// A cart of only free products keeps the store rule: free from the minimum, otherwise the store delivery fee.
import test from "node:test";
import assert from "node:assert/strict";
import { deliveryCharge } from "../../src/server/pricing/delivery.ts";

const base = { pickup: false, goods: 10000000n, freeFrom: 5000000n, bandAmount: 150000n };
const fixed = (feeMinor, quantity = 1) => ({ mode: "fixed", feeMinor, quantity });
const free = (quantity = 1) => ({ mode: "free", feeMinor: null, quantity });

test("fixed fee counts per unit and free lines add nothing", () => {
  assert.equal(deliveryCharge([fixed(300000n, 2), free()], base), 600000n);
});
test("two fixed-fee products are summed", () => {
  assert.equal(deliveryCharge([fixed(300000n), fixed(500000n)], base), 800000n);
});
test("fixed fees apply even above the free-delivery minimum", () => {
  assert.equal(deliveryCharge([fixed(300000n)], { ...base, goods: 99000000n }), 300000n);
});
test("free-only cart at or above the minimum ships free", () => {
  assert.equal(deliveryCharge([free(3)], { ...base, goods: 5000000n }), 0n);
});
test("free-only cart below the minimum pays the store fee", () => {
  assert.equal(deliveryCharge([free()], { ...base, goods: 4999900n }), 150000n);
});
test("free-only cart with no minimum configured pays the store fee", () => {
  assert.equal(deliveryCharge([free()], { ...base, freeFrom: null }), 150000n);
});
test("pickup is always free", () => {
  assert.equal(deliveryCharge([fixed(300000n, 4), free()], { ...base, pickup: true }), 0n);
});
