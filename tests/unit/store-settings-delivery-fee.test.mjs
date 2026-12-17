// Owner 2026-12-17 (live bug 1): Settings ▸ Delivery edits the delivery fee next to the free-delivery minimum.
// The fee is sent only when it changed; an invalid fee is refused with a message and nothing is sent.
import test from "node:test";
import assert from "node:assert/strict";
import { componentFixture, nodes, nodeText } from "../helpers/component-fixture.mjs";

const FILE = "src/app/admin/settings/_components/StoreSettingsScreen.tsx";
const settings = (version, deliveryFeeMinor = "150000") => ({
  version, storeName: "Saved store", contactEmail: "shop@example.invalid", supportPhone: null, baseCurrency: "KZT", usdDisplayEnabled: false, exchangeRate: null,
  freeShippingThresholdMinor: null, deliveryFeeMinor, maintenanceMode: false, paymentMode: "demo", seoTitle: null, seoDescription: null,
  manualPayment: { instructions: "Saved instructions", holdHours: 48 }, demoCheckout: { enabled: true, forcedOff: false },
});

async function loaded(initial) {
  const puts = [];
  const fixture = componentFixture(FILE, {
    fetcher: async (_url, options = {}) => {
      if (options.method === "PUT") { const body = JSON.parse(options.body); puts.push(body); return { ok: true, status: 200, json: async () => settings(body.expectedVersion + 1, body.deliveryFeeMinor ?? initial) }; }
      return { ok: true, status: 200, json: async () => settings(7, initial) };
    },
  });
  fixture.render();
  fixture.effects[0]();
  for (let i = 0; i < 5; i++) await fixture.flush();
  return { fixture, puts };
}
const feeInput = tree => nodes(tree).find(node => node.props?.name === "deliveryFee");
const saveButton = tree => nodes(tree).find(node => node.type === "button" && nodeText(node) === "Save delivery");

test("the fee field shows the saved fee, and saving a changed fee sends it in minor units", async () => {
  const { fixture, puts } = await loaded("150000");
  let tree = fixture.render();
  assert.equal(feeInput(tree).props.value, "1500");
  feeInput(tree).props.onChange({ target: { value: "2000.5" } });
  tree = fixture.render();
  await saveButton(tree).props.onClick();
  for (let i = 0; i < 5; i++) await fixture.flush();
  assert.deepEqual(puts, [{ expectedVersion: 7, freeShippingThresholdMinor: null, deliveryFeeMinor: "200050" }]);
  assert.match(nodeText(fixture.render()), /Delivery fee saved/);
});

test("an unchanged fee is not sent, so the minimum alone keeps its own message", async () => {
  const { fixture, puts } = await loaded("150000");
  await saveButton(fixture.render()).props.onClick();
  for (let i = 0; i < 5; i++) await fixture.flush();
  assert.deepEqual(puts, [{ expectedVersion: 7, freeShippingThresholdMinor: null }]);
});

test("an invalid fee is refused with a message and nothing is sent", async () => {
  const { fixture, puts } = await loaded("150000");
  let tree = fixture.render();
  feeInput(tree).props.onChange({ target: { value: "abc" } });
  tree = fixture.render();
  await saveButton(tree).props.onClick();
  for (let i = 0; i < 5; i++) await fixture.flush();
  assert.deepEqual(puts, []);
  assert.match(nodeText(fixture.render()), /Enter the delivery fee in ₸/);
});

test("with no delivery band the fee field is disabled", async () => {
  const { fixture } = await loaded(null);
  assert.equal(feeInput(fixture.render()).props.disabled, true);
});
