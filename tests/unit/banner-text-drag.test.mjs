// Owner 2026-12-12: text on a banner picture can be dragged anywhere on the picture. The maths that keeps it inside the
// picture, and the stylesheet rules the editor and the storefront share (text sizes, full screen, free position).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const position = () => import("../../src/components/admin/product-editor/banner-text-position.ts");
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const banner = { left: 100, top: 50, width: 800, height: 400 };

test("a dragged block stays inside the picture, in percent of the banner", async () => {
  const { clampPosition } = await position();
  assert.deepEqual(clampPosition(300, 150, banner, { width: 200, height: 100 }), { left: 25, top: 25 });
  assert.deepEqual(clampPosition(-500, -500, banner, { width: 200, height: 100 }), { left: 0, top: 0 });
  // never past the right/bottom edge: 100% minus the block's own size
  assert.deepEqual(clampPosition(5000, 5000, banner, { width: 200, height: 100 }), { left: 75, top: 75 });
  // never more than the sanitizer keeps (95%), even for a tiny block
  assert.deepEqual(clampPosition(5000, 5000, banner, { width: 1, height: 1 }), { left: 95, top: 95 });
});

test("the handle sits in the block's corner until it is moved, then hangs off the corner", async () => {
  const { handleOrigin, HANDLE } = await position();
  assert.deepEqual(handleOrigin(false), { x: 8, y: 8 });
  assert.deepEqual(handleOrigin(true), { x: -12, y: -12 });
  assert.equal(HANDLE, 24);
});

test("banner text sizes follow the banner's own width in the editor and the window on the storefront", () => {
  const store = read("src/components/product/CmsOverview.module.css");
  assert.match(store, /font-size:\s*calc\(var\(--ts\) \* 1\.6 \* var\(--ov-vw, 1vw\)\);/);
  assert.match(store, /font-size:\s*calc\(var\(--ts\) \* 1\.6 \* var\(--ov-vw, 1vw\) \/ 3\);/);
  const editor = read("src/components/admin/product-editor/OverviewEditor.module.css");
  assert.match(editor, /\.surface :global\(\.ov-banner\),\s*\.surface :global\(\.ov-headline\) \{[^}]*container-type:\s*inline-size;[^}]*--ov-vw:\s*1cqw;/);
});

test("full screen fills the screen instead of an A4 sheet", () => {
  const editor = read("src/components/admin/product-editor/OverviewEditor.module.css");
  const sheet = editor.slice(editor.indexOf(".ck-fullscreen__main-wrapper"));
  assert.match(sheet, /width:\s*100%;\s*max-width:\s*none;/);
  assert.match(sheet, /\.ck-fullscreen__sidebar\) \{ display: none; \}/);
});

test("a free banner text is positioned by its inline left/top and the phone layout ignores it", () => {
  const store = read("src/components/product/CmsOverview.module.css");
  assert.match(store, /\.ov-banner-text\.ov-free\) \{\s*inset:\s*auto;\s*width:\s*35%;\s*padding:\s*0;/);
  assert.match(store, /@media \(max-width: 767px\)[\s\S]*\.ov-banner-text\.ov-free\) \{ top: 0 !important; left: 0 !important; width: 100%;/);
});
