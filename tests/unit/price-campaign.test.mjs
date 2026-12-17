// Plan 2026-11-27 T5.2: while an automatic campaign is active, every storefront price shows the struck-through base
// price and a square sale-cyan badge: "−5%" for a percentage campaign, "Save 10 000 ₸" for a fixed one. Never a "$".
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { catalogCardView } from "../../src/lib/public-catalog.ts";
import { campaignPercent } from "../../src/lib/money.ts";
import * as variantSelection from "../../src/lib/catalog/variant-selection.ts";
import * as commerceVariantModel from "../../src/lib/cms/commerce-variant-model.js";
import * as productVariants from "../../src/lib/cms/product-variants.js";
import { componentFixture, nodeText, nodes } from "../helpers/component-fixture.mjs";

const priceModules = { "@/lib/utils": { cn: (...c) => c.filter(Boolean).join(" ") } };
const plain = value => value.replace(/[  ]/g, " ").replace(/\s+/g, " ").trim();
const percentCampaign = { code: "BLACKFRIDAY", name: "Black Friday", kind: "percentage", percentBps: 500, savingMinor: "100000" };
const fixedCampaign = { code: "SPRING", name: "Spring", kind: "fixed", percentBps: null, savingMinor: "1000000" };
// Price's inner badge component is a local function: render it here as React would.
const expandAll = tree => {
  if (Array.isArray(tree)) return tree.map(expandAll);
  if (!tree || typeof tree !== "object") return tree;
  if (typeof tree.type === "function") return expandAll(tree.type(tree.props));
  return tree.props && "children" in tree.props ? { ...tree, props: { ...tree.props, children: expandAll(tree.props.children) } } : tree;
};
const badgeOf = tree => nodes(expandAll(tree)).find(n => n.props && "data-price-campaign" in n.props);

test("campaignPercent prints basis points without float noise, with the locale's decimal sign", () => {
  assert.equal(campaignPercent(500, "en"), "5");
  assert.equal(campaignPercent(750, "en"), "7.5");
  assert.equal(campaignPercent(1234, "en"), "12.34");
  assert.equal(campaignPercent(750, "ru"), "7,5");
  assert.equal(campaignPercent(750, "kk"), "7,5");
  assert.equal(campaignPercent(10000, "ru"), "100");
});

test("Price with a percentage campaign: struck base price, then a square cyan '−5%' badge with black text", () => {
  const fixture = componentFixture("src/components/ui/price.tsx", { modules: priceModules });
  for (const size of ["card", "pdp", "inline"]) {
    const tree = expandAll(fixture.render({ size, locale: "en", amount: { minor: "1900000" }, compareAt: { minor: "2000000" }, campaign: percentCampaign }));
    const original = nodes(tree).find(n => n.props && "data-price-original" in n.props);
    assert.ok(original, size + ": the base price is shown");
    assert.equal(plain(nodeText(original)), "KZT 20,000.00");
    const badge = badgeOf(tree);
    assert.ok(badge, size + ": campaign badge rendered");
    assert.equal(plain(nodeText(badge)), "−5%");
    assert.match(badge.props.className, /bg-garmin-candy-blue/);
    assert.match(badge.props.className, /text-black/);
    assert.match(badge.props.className, /rounded-none/);
    assert.doesNotMatch(nodeText(tree), /\$/);
  }
});

test("Price with a fixed campaign: 'Save <amount>' in tenge, formatted like every store price", () => {
  const fixture = componentFixture("src/components/ui/price.tsx", { modules: priceModules });
  const tree = fixture.render({ size: "card", locale: "en", amount: { minor: "1000000" }, compareAt: { minor: "2000000" }, campaign: fixedCampaign });
  assert.equal(plain(nodeText(badgeOf(tree))), "Save KZT 10,000.00");
  assert.doesNotMatch(nodeText(tree), /\$/);
});

test("Price without a campaign renders no campaign badge", () => {
  const fixture = componentFixture("src/components/ui/price.tsx", { modules: priceModules });
  assert.equal(badgeOf(fixture.render({ size: "card", locale: "en", amount: { minor: "1900000" }, compareAt: { minor: "2000000" } })), undefined);
});

test("RU and KK carry the campaign badge copy, with no '$' and no test/demo wording", () => {
  for (const locale of ["en", "ru", "kk"]) {
    const messages = JSON.parse(fs.readFileSync(new URL(`../../messages/${locale}.json`, import.meta.url), "utf8"));
    assert.match(messages.Price?.campaignSave ?? "", /\{amount\}/, locale);
    assert.match(messages.Price?.campaignPercent ?? "", /\{percent\}/, locale);
    assert.doesNotMatch(JSON.stringify(messages.Price), /\$|test|demo|тест|демо/i, locale);
  }
  const layout = fs.readFileSync(new URL("../../src/i18n/client-namespaces.ts", import.meta.url), "utf8");
  assert.match(layout, /"Price"/, "the Price namespace reaches client components");
});

test("a catalog card keeps the campaign and the card shows the badge", () => {
  const view = catalogCardView({ id: "i", publicKey: "k", name: "Venu 4", description: "", image: null, badge: null, availability: "available", price: { selling: { amountMinor: "1900000", currency: "KZT" }, compareAt: { amountMinor: "2000000", currency: "KZT" }, usdEquivalent: null, campaign: percentCampaign } }, "KZT", "en-US");
  assert.deepEqual(view.campaign, percentCampaign);
  const card = componentFixture("src/components/ProductCard.tsx", { modules: { "next/image": { default: () => null }, "@/i18n/navigation": { Link: props => ({ type: "a", props }) } } });
  const tree = card.render({ product: { ...view, image: "" } });
  assert.equal(plain(nodeText(badgeOf(tree))), "−5%");
});

test("the product page shows the campaign badge instead of the generic Sale pill and Save text", () => {
  const variantModules = { "@/components/product/ProductVariantContext": { useProductVariant: () => ({ selectedVariantId: "a", setSelectedVariantId() {} }) }, "@/lib/catalog/variant-selection": variantSelection };
  const fixture = componentFixture("src/components/ProductTop.tsx", { modules: { ...variantModules, "@/lib/cart": { useCart: () => ({ add() {} }) }, "@/lib/public-catalog": { minorToMajor: v => (BigInt(v) / 100n) + "." + String(BigInt(v) % 100n).padStart(2, "0"), catalogPriceLabel: () => "label" }, "@/lib/cms/commerce-variant-model": commerceVariantModel, "@/lib/cms/product-variants": productVariants } });
  const commerce = { selectedVariantId: "a", variants: [{ id: "a", sku: "A", name: "Base", options: {}, availability: "available", price: { selling: { amountMinor: "1900000", currency: "KZT" }, compareAt: { amountMinor: "2000000", currency: "KZT" }, usdEquivalent: null, campaign: percentCampaign }, gallery: [] }] };
  const tree = fixture.render({ product: { id: "p", title: "Model", price: "19000.00", priceLabel: "label", currency: "KZT", purchasable: false, breadcrumb: [], gallery: [], caseSizes: [], versions: [], colors: [], commerce } });
  const price = nodes(tree).find(n => n.props?.["data-price"] === "pdp");
  assert.equal(plain(nodeText(price)), "KZT 20,000.00 −5% KZT 19,000.00");
  assert.doesNotMatch(plain(nodeText(tree)), /\bSale\b/, "no generic Sale pill next to the campaign badge");
});

test("compare columns and accessory tiles pass the campaign to <Price>", () => {
  const resolve = fs.readFileSync(new URL("../../src/lib/compare/resolve.ts", import.meta.url), "utf8");
  assert.match(resolve, /campaign/);
  const page = fs.readFileSync(new URL("../../src/app/[lang]/compare/page.tsx", import.meta.url), "utf8");
  assert.match(page, /campaign/);
  for (const file of ["src/components/CompareTool.tsx", "src/components/product/ProductAccessories.tsx"])
    assert.match(fs.readFileSync(new URL("../../" + file, import.meta.url), "utf8"), /<Price[^>]*campaign=/, file);
});
