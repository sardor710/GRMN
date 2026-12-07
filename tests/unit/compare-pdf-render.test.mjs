// Plan 2026-12-01 (compare PDF) M2: the rendered PDF, read back with pdfjs — tailored columns, ₸ prices and the
// date line, no site chrome, Kazakh letters, a link to the same comparison on EVERY page, and the QR image on page 1 only
// (owner 2026-12-07: one small QR beside the photos, not a footer band on every page).
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildCompareRows } from "../../src/lib/compare/compare-items.ts";
import { buildPdfModel } from "../../src/lib/compare/pdf/model.ts";
import { loadPdfImage, normalizePdfImage } from "../../src/lib/compare/pdf/images.ts";
import { renderComparePdf, stopPdfWorker } from "../../src/lib/compare/pdf/render.ts";

const SITE = "https://garmin.2well.cloud";
const NOW = new Date("2026-12-01T09:00:00Z");
const LABELS = { title: "Product Comparison", pricesAsOf: "Prices as of 1 December 2026", footer: "View this comparison online", scan: "Scan to open" };

function item(n, groups) {
  return {
    productId: `p${n}`, sku: `S${n}`, name: `Forerunner ${n}`, image: "", price: { minor: String(n * 10000000) },
    variants: [], content: { specs: [], specGroups: groups },
  };
}
function specs(n, rows) {
  return [{ title: "General", items: Array.from({ length: rows }, (_, r) => ({ label: `Spec ${r}`, value: `Value ${r}-${n % 2}` })) }];
}
function model(count, { rows = 6, locale = "en" } = {}) {
  const items = Array.from({ length: count }, (_, i) => item(i + 1, specs(i + 1, rows)));
  return buildPdfModel({ items, groups: buildCompareRows(items.map((i) => i.content), "Specs"), locale, onlyDifferences: false, now: NOW, siteUrl: SITE });
}
async function photo() {
  return sharp({ create: { width: 400, height: 300, channels: 3, background: "#3366aa" } }).jpeg().toBuffer();
}

async function read(bytes) {
  const doc = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, isEvalSupported: false }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const text = (await page.getTextContent()).items.map((i) => i.str).join(" ");
    const links = (await page.getAnnotations()).filter((a) => a.subtype === "Link").map((a) => a.url);
    const ops = await page.getOperatorList();
    const images = ops.fnArray.filter((fn) => fn === OPS.paintImageXObject).length;
    pages.push({ text, links, images });
  }
  return pages;
}

test("two products: a valid PDF with exactly the two columns, ₸-free en price in KZT, date line, no site chrome", async () => {
  const m = model(2);
  const bytes = await renderComparePdf(m, LABELS, [await photo(), await photo()]);
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  const [first] = await read(bytes);
  assert.match(first.text, /Forerunner 1/);
  assert.match(first.text, /Forerunner 2/);
  assert.doesNotMatch(first.text, /Forerunner 3/);
  assert.match(first.text, /KZT 100,000\.00/);
  assert.match(first.text, /Prices as of 1 December 2026/);
  // The footer shows the readable page address; the link and QR carry the full one.
  assert.match(first.text, /garmin\.2well\.cloud\/en\/compare/);
  assert.doesNotMatch(first.text, /item=/);
  assert.doesNotMatch(first.text, /\$|Shop|Return to shopping|Add to|Show only differences/);
  // Two photos + the QR.
  assert.equal(first.images, 3);
});

test("five products with many rows: several pages, each with the link to the same comparison; the QR only on page 1", async () => {
  const m = model(5, { rows: 60 });
  assert.equal(m.orientation, "landscape");
  const pages = await read(await renderComparePdf(m, LABELS, [null, null, null, null, null]));
  assert.ok(pages.length >= 2, `pages: ${pages.length}`);
  for (const [i, page] of pages.entries()) {
    assert.ok(page.links.length >= 1 && page.links.every((url) => url === m.url), `page ${i + 1} links: ${page.links}`);
    assert.equal(page.images, i === 0 ? 1 : 0, `page ${i + 1}: the QR image on page 1 only (photos are grey boxes here)`);
    assert.match(page.text, new RegExp(`${i + 1} / ${pages.length}`));
  }
  assert.equal(m.url, `${SITE}/en/compare?item=p1~S1&item=p2~S2&item=p3~S3&item=p4~S4&item=p5~S5`);
});

test("Kazakh text keeps its letters", async () => {
  const m = model(2, { locale: "kk" });
  m.groups[0].title = "Қосымша ақпарат";
  m.columns[0].name = "Әдемі сағат Үлгі";
  const [first] = await read(await renderComparePdf(m, { ...LABELS, title: "Өнімдерді салыстыру" }, [null, null]));
  for (const word of ["Қосымша", "Әдемі", "Өнімдерді", "₸"]) assert.ok(first.text.includes(word), `${word} in ${first.text.slice(0, 200)}`);
});

test("photos: webp becomes jpeg, a missing photo gives null, paths cannot leave public/", async () => {
  const webp = await sharp({ create: { width: 50, height: 50, channels: 4, background: "#00000000" } }).webp().toBuffer();
  const out = await normalizePdfImage(webp);
  assert.ok(out && out[0] === 0xff && out[1] === 0xd8, "jpeg");
  assert.equal(await loadPdfImage("/images/does-not-exist.jpg", "http://127.0.0.1:9"), null);
  assert.equal(await loadPdfImage("/../package.json", "http://127.0.0.1:9"), null);
  assert.equal(await loadPdfImage("", "http://127.0.0.1:9"), null);
});

test("photos: a malformed path never throws", async () => {
  assert.equal(await loadPdfImage("/images/100%.jpg", "http://127.0.0.1:9"), null);
  assert.equal(await loadPdfImage("/uploads/%E0%A4%A.webp", "http://127.0.0.1:9"), null);
  assert.equal(await loadPdfImage("/uploads/../../etc/passwd", "http://127.0.0.1:9"), null);
});

test("photos: /uploads/... is read from UPLOAD_DIR on disk, without any network fetch", async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const dir = await mkdtemp(path.join(tmpdir(), "pdf-uploads-"));
  const saved = process.env.UPLOAD_DIR;
  try {
    await mkdir(path.join(dir, "products", "x"), { recursive: true });
    await writeFile(path.join(dir, "products", "x", "a.webp"), await sharp({ create: { width: 40, height: 40, channels: 3, background: "#ff0000" } }).webp().toBuffer());
    process.env.UPLOAD_DIR = dir;
    // Origin is unreachable (port 9): only the disk read can succeed.
    const out = await loadPdfImage("/uploads/products/x/a.webp", "http://127.0.0.1:9");
    assert.ok(out && out[0] === 0xff && out[1] === 0xd8, "jpeg from disk");
  } finally {
    if (saved === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = saved;
    await rm(dir, { recursive: true, force: true });
  }
});

test("the render runs in a worker thread: the main event loop keeps ticking", async () => {
  const m = model(5, { rows: 80 });
  let ticks = 0;
  const timer = setInterval(() => { ticks += 1; }, 10);
  const started = performance.now();
  const bytes = await renderComparePdf(m, LABELS, [null, null, null, null, null]);
  clearInterval(timer);
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  const expected = Math.floor((performance.now() - started) / 10);
  // Measured: the same layout in the main thread lets ~3 of 131 ticks through; in the worker ~130 of 167.
  assert.ok(ticks >= expected * 0.5, `${ticks} of ${expected} 10 ms ticks ran during the render`);
});

test("an aborted render rejects, stops the worker, and the next render still works", async () => {
  const controller = new AbortController();
  const slow = renderComparePdf(model(5, { rows: 200 }), LABELS, [null, null, null, null, null], { signal: controller.signal });
  setTimeout(() => controller.abort(new Error("deadline")), 50);
  await assert.rejects(slow, /deadline/);
  const bytes = await renderComparePdf(model(2), LABELS, [null, null]);
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  await assert.rejects(renderComparePdf(model(2), LABELS, [null, null], { signal: AbortSignal.abort(new Error("already")) }), /already/);
});

test("a render started the moment another is aborted is not failed by the old worker's exit", async () => {
  for (let round = 0; round < 3; round++) {
    const controller = new AbortController();
    const slow = renderComparePdf(model(5, { rows: 200 }), LABELS, [null, null, null, null, null], { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 30));
    controller.abort(new Error("deadline"));
    // Posted before the old worker has finished terminating (as the gate does when it frees the slot).
    const next = renderComparePdf(model(2), LABELS, [null, null]);
    await assert.rejects(slow, /deadline/);
    const bytes = await next;
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  }
});

test("an abort that arrives while the QR code is being made still cancels the render", async () => {
  const controller = new AbortController();
  const render = renderComparePdf(model(2), LABELS, [null, null], { signal: controller.signal });
  controller.abort(new Error("early")); // synchronously: renderComparePdf is still awaiting the QR code
  await assert.rejects(render, /early/);
});

test.after(() => stopPdfWorker());
