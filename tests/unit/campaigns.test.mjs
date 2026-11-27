// Owner 2026-11-27 (plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md, T3.1): automatic discount campaigns.
// One campaign per item: the largest saving in tenge wins, campaigns never stack, ties go to the lowest id.
import assert from "node:assert/strict";
import test from "node:test";
import { bestCampaign, targetMatches } from "../../src/server/pricing/campaigns.ts";

const campaign = (over) => ({ id: "c1", version: 1, code: "spring5", name: "Spring", kind: "percentage", fixedMinor: null, bps: 500,
  scope: "all", variantIds: new Set(), productIds: new Set(), categoryIds: new Set(), ...over });
const line = { variantId: "v1", productId: "p1", categories: ["cat-child"] };

test("percent vs fixed: the larger tenge saving wins", () => {
  const pct = campaign({ id: "a", bps: 500 }); // 5% of 200 000 ₸ = 10 000 ₸
  const fixed = campaign({ id: "b", kind: "fixed", fixedMinor: 1500000n, bps: null }); // 15 000 ₸
  const best = bestCampaign([pct, fixed], line, 20000000n);
  assert.equal(best.campaign.id, "b");
  assert.equal(best.offMinor, 1500000n);
});

test("campaigns never stack, even when flagged stackable", () => {
  const a = campaign({ id: "a", bps: 500, stackable: true }), b = campaign({ id: "b", bps: 300, stackable: true });
  assert.equal(bestCampaign([a, b], line, 20000000n).offMinor, 1000000n);
});

test("ties go to the lowest id, and a fixed saving is capped at the price", () => {
  assert.equal(bestCampaign([campaign({ id: "z" }), campaign({ id: "a" })], line, 20000000n).campaign.id, "a");
  const huge = campaign({ kind: "fixed", fixedMinor: 99999999999n, bps: null });
  assert.equal(bestCampaign([huge], line, 5000n).offMinor, 5000n);
});

test("scope: variants match a linked SKU or a linked whole product; categories match the expanded ids", () => {
  assert.equal(targetMatches({ scope: "variants", variantIds: new Set(["v1"]), productIds: new Set(), categoryIds: new Set() }, line), true);
  assert.equal(targetMatches({ scope: "variants", variantIds: new Set(), productIds: new Set(["p1"]), categoryIds: new Set() }, line), true);
  assert.equal(targetMatches({ scope: "variants", variantIds: new Set(["v2"]), productIds: new Set(["p2"]), categoryIds: new Set() }, line), false);
  assert.equal(targetMatches({ scope: "categories", variantIds: new Set(), productIds: new Set(), categoryIds: new Set(["cat-child"]) }, line), true);
  assert.equal(targetMatches({ scope: "categories", variantIds: new Set(), productIds: new Set(), categoryIds: new Set(["other"]) }, line), false);
  assert.equal(bestCampaign([campaign({ scope: "variants", variantIds: new Set(["v9"]) })], line, 10000n), null);
});
