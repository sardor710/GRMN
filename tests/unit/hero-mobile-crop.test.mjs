import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { normalizeMobileCrop, validateHomepageConfig } from "../../src/lib/cms/homepage-schema.js";
import { sanitizeHomepageInput } from "../../src/lib/cms/content-input.js";
import { localizeHomepage } from "../../src/i18n/translate-record.js";

const CSS = fs.readFileSync("src/components/home/HomeHero.module.css", "utf8");

function loadHero() {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync("src/components/home/HomeHero.tsx", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const jsx = (type, props) => ({ type, props });
  const styles = new Proxy({}, { get: (_, key) => String(key) });
  new Function("require", "exports", code)(target => {
    if (target === "react") return { useState: value => [value, () => {}], useRef: value => ({ current: value }), useCallback: fn => fn, useEffect: () => {} };
    if (target === "react/jsx-runtime") return { jsx, jsxs: jsx };
    if (target === "next-intl") return { useTranslations: () => key => key };
    if (target.includes("useLocalizeHref")) return { useLocalizeHref: () => href => href };
    if (target.includes("homepage-content")) return { homeHeroSlides: [] };
    if (target.endsWith(".module.css")) return { default: styles, __esModule: true };
    return {};
  }, exports);
  return exports.HomeHero;
}

function walk(node, out = []) {
  if (Array.isArray(node)) { node.forEach(n => walk(n, out)); return out; }
  if (!node || typeof node !== "object") return out;
  out.push(node);
  walk(node.props?.children, out);
  return out;
}
const banner = (extra = {}) => ({ id: "b1", key: "b1", title: "T", subtitle: "S", image: "/uploads/homepage/wide.webp", href: "/", active: true, order: 1, ...extra });
const slideOf = tree => walk(tree).find(n => n.props?.className === "slide");

test("clamps 150 to 100 and zoom 9 to 3", () => {
  assert.deepEqual(normalizeMobileCrop({ x: 150, y: -20, zoom: 9 }), { x: 100, y: 0, zoom: 3 });
  assert.deepEqual(normalizeMobileCrop({ x: 10, y: 10, zoom: 0.1 }), { x: 10, y: 10, zoom: 0.5 });
  assert.deepEqual(normalizeMobileCrop({ x: 33.3333, y: 66.666, zoom: 1.23456 }), { x: 33.33, y: 66.67, zoom: 1.23 });
});

test("NaN and strings become undefined", () => {
  for (const input of [undefined, null, "50", 5, [], {}, { x: NaN, y: 50, zoom: 1 }, { x: "50", y: 50, zoom: 1 }, { x: 50, y: Infinity, zoom: 1 }, { x: 50, y: 50 }])
    assert.equal(normalizeMobileCrop(input), undefined);
});

test("banner without mobileCrop round-trips unchanged", () => {
  const config = { heroBanners: [banner()], carousels: [], promoTiles: [], storyTiles: [], categoryTiles: [] };
  const result = sanitizeHomepageInput(structuredClone(config));
  assert.equal(result.ok, true);
  assert.deepEqual(result.config.heroBanners, config.heroBanners);
  assert.ok(!("mobileCrop" in result.config.heroBanners[0]));
});

test("default-crop banner (50,50,1) is stored", () => {
  const config = { heroBanners: [banner({ mobileCrop: { x: 50, y: 50, zoom: 1 } })], carousels: [], promoTiles: [], storyTiles: [], categoryTiles: [] };
  assert.deepEqual(sanitizeHomepageInput(config).config.heroBanners[0].mobileCrop, { x: 50, y: 50, zoom: 1 });
});

test("validation rejects a garbage mobileCrop", () => {
  const config = { heroBanners: [banner({ mobileCrop: { x: "a", y: 1, zoom: 1 } })], carousels: [] };
  assert.equal(validateHomepageConfig(config).isValid, false);
});

test("mobileCrop survives sanitizeHomepageInput and localizeHomepage and reaches HomeHero props", () => {
  const config = { heroBanners: [banner({ mobileCrop: { x: 150, y: 20, zoom: 2 } })], carousels: [], promoTiles: [], storyTiles: [], categoryTiles: [] };
  const saved = sanitizeHomepageInput(config).config;
  assert.deepEqual(saved.heroBanners[0].mobileCrop, { x: 100, y: 20, zoom: 2 });
  for (const locale of ["en", "ru", "kk"]) {
    const localized = localizeHomepage(saved, locale);
    assert.deepEqual(localized.heroBanners[0].mobileCrop, { x: 100, y: 20, zoom: 2 });
  }
  const Hero = loadHero();
  const slide = slideOf(Hero({ banners: localizeHomepage(saved, "ru").heroBanners }));
  assert.equal(slide.props.style["--crop-x"], "100%");
});

test("slide without crop has no crop variables", () => {
  const slide = slideOf(loadHero()({ banners: [banner()] }));
  assert.equal(slide.props.style, undefined);
  assert.equal(slide.props["data-mobile-crop"], undefined);
});

test("slide with crop sets the three variables with units", () => {
  const slide = slideOf(loadHero()({ banners: [banner({ mobileCrop: { x: 30, y: 70, zoom: 1.5 } })] }));
  assert.deepEqual(slide.props.style, { "--crop-x": "30%", "--crop-y": "70%", "--crop-zoom": "1.5" });
  assert.equal(slide.props["data-mobile-crop"], "");
});

test("seeded /homepage/hero/ slides ignore the crop", () => {
  const slide = slideOf(loadHero()({ banners: [banner({ image: "/homepage/hero/fenix9-1-D.jpg", mobileCrop: { x: 30, y: 70, zoom: 1.5 } })] }));
  assert.equal(slide.props.style, undefined);
  assert.equal(slide.props["data-mobile-crop"], undefined);
});

// Geometry of the CSS formula: the image box is height = zoom*H (width auto, min-width = zoom*W), so its
// rendered width is max(zoom*H*A, zoom*W) for an image of aspect A in a W x H picture box.
function visibleSourceFraction(zoom, { W, H, A }) {
  const rendered = Math.max(zoom * H * A, zoom * W);
  return Math.min(1, W / rendered);
}
test("zoom 0.5 exposes more source width than zoom 1 and zoom 2 less", () => {
  const box = { W: 440, H: 440 * 17 / 16, A: 3200 / 910 };
  const [low, one, high] = [0.5, 1, 2].map(z => visibleSourceFraction(z, box));
  assert.ok(low > one && one > high, `${low} ${one} ${high}`);
  assert.ok(Math.abs(one - box.W / (box.H * box.A)) < 1e-9, "zoom 1 equals cover");
});

test("crop rules live only inside the max-width: 640px media block", () => {
  const start = CSS.indexOf("@media (max-width: 640px)");
  assert.ok(start >= 0);
  const end = (() => { let d = 0; for (let i = CSS.indexOf("{", start); i < CSS.length; i++) { if (CSS[i] === "{") d++; if (CSS[i] === "}" && --d === 0) return i; } })();
  const outside = CSS.slice(0, start) + CSS.slice(end + 1);
  assert.ok(!/mobile-crop|--crop-/.test(outside), "crop selectors/variables outside 640px block");
  assert.ok(/--crop-zoom/.test(CSS.slice(start, end)));
});
