// Owner 2026-12-09 (plan docs/plans/2026-12-09-sticky-product-photo-xl.md): on desktop the photo column stays on
// screen while a long variant list scrolls on the right; CSS-only (position: sticky), phones unchanged.
import assert from "node:assert/strict";
import { test } from "node:test";
import { componentFixture, nodes } from "../helpers/component-fixture.mjs";
import * as productVariants from "../../src/lib/cms/product-variants.js";
import * as variantSelection from "../../src/lib/catalog/variant-selection.ts";

test("product page: the gallery column is sticky from 1024 px only, aligned to the top of the grid row", () => {
  const fixture = componentFixture("src/components/ProductTop.tsx", { modules: {
    "@/components/product/ProductVariantContext": { useProductVariant: () => ({ selectedVariantId: undefined, setSelectedVariantId() {} }) },
    "@/lib/catalog/variant-selection": variantSelection,
    "@/lib/cart": { useCart: () => ({ add() {} }) },
    "@/lib/cms/product-variants": productVariants,
    "@/lib/compare/use-compare-selection": { useCompareSelection: () => ({ items: [], update() {} }) },
  } });
  const tree = fixture.render({ product: { id: "band", title: "QuickFit 22", price: 10, breadcrumb: [], gallery: [{ src: "/a.jpg" }], caseSizes: [], versions: [], colors: [] } });
  const photo = nodes(tree).find((n) => n.props?.sizes === "(max-width: 1024px) 100vw, 483px");
  assert.ok(photo, "main photo rendered");
  const gallery = nodes(tree).find((n) => /\blg:pr-\[46px\]/.test(n.props?.className ?? ""));
  assert.ok(gallery, "gallery column found");
  const cls = gallery.props.className.split(/\s+/);
  for (const c of ["lg:sticky", "lg:top-4", "lg:self-start"]) assert.ok(cls.includes(c), `gallery has ${c}`);
  assert.ok(!cls.includes("sticky"), "not sticky below 1024 px");
  assert.ok(nodes(gallery).includes(photo), "the main photo is inside the sticky column");
});
