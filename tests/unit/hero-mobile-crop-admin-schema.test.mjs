import assert from "node:assert/strict";
import { test } from "node:test";
import { homepageInput } from "../../src/server/auth/admin-schemas.ts";

const banner = (extra = {}) => ({ id: "a", key: "a", title: "A", subtitle: "", image: "/a.jpg", href: "/", active: true, order: 1, ...extra });
const config = (b) => ({ heroBanners: [b], carousels: [], promoTiles: [], storyTiles: [], categoryTiles: [] });

test("admin save accepts a hero banner with mobileCrop", () => {
  const parsed = homepageInput.safeParse(config(banner({ mobileCrop: { x: 30, y: 70, zoom: 1.5 } })));
  assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
  assert.deepEqual(parsed.data.heroBanners[0].mobileCrop, { x: 30, y: 70, zoom: 1.5 });
});

test("admin save accepts a banner without mobileCrop", () => {
  assert.equal(homepageInput.safeParse(config(banner())).success, true);
});

test("admin save rejects unknown mobileCrop fields and non-numbers", () => {
  assert.equal(homepageInput.safeParse(config(banner({ mobileCrop: { x: 1, y: 1, zoom: 1, extra: 1 } }))).success, false);
  assert.equal(homepageInput.safeParse(config(banner({ mobileCrop: { x: "1", y: 1, zoom: 1 } }))).success, false);
});
