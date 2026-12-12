// Owner 2026-12-12: after one save in the admin CKEditor a product overview fell apart: every picture became
// <figure class="image"> (24px margins, an empty figure where the hidden desktop/mobile picture is, banners
// pulled apart) and a text-less banner lost its .ov-banner wrapper (pictures at natural width with side borders,
// desktop and phone picture both shown). The storefront CSS must treat that markup like the imported markup.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../../src/components/product/CmsOverview.module.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (selector) => css.split("}").map((block) => block.trim()).find((block) => block.split("{")[0].split(",").some((part) => part.trim() === selector));

test("a figure around a desktop or phone banner picture takes no box", () => {
  for (const selector of [
    ".overview :global(figure.image:has(> img.ov-desktop))",
    ".overview :global(figure.image:has(> img.ov-mobile))",
    ".overview :global(.ov-banner > figure.image)",
  ]) assert.match(rule(selector) ?? "", /display:\s*contents/, selector);
});

test("banner pictures fill the width with or without the figure and without the .ov-banner wrapper", () => {
  for (const selector of [".overview :global(img.ov-desktop)", ".overview :global(figure.image img.ov-mobile)"]) {
    const body = rule(selector) ?? "";
    assert.match(body, /width:\s*100%/, selector);
    assert.match(body, /margin:\s*0/, selector);
  }
});

test("the phone picture is hidden on wide screens and the desktop picture on phones, wherever they sit", () => {
  assert.match(css, /\.overview :global\(img\.ov-mobile\),\s*\.overview :global\(figure\.image img\.ov-mobile\) \{ display: none; \}/);
  const phones = css.slice(css.indexOf("@media (max-width: 767px)"));
  assert.match(phones, /\.overview :global\(img\.ov-desktop\)[^}]*display:\s*none/);
  assert.match(phones, /\.overview :global\(img\.ov-mobile\)[^}]*display:\s*block/);
});
