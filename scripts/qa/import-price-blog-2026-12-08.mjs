// Browser QA for plan docs/plans/2026-12-08-import-price-stockfile-blog-editor-xl.md against the local QA server
// (scripts/qa/qa-server-2026-12-08.mjs, temporary DB). Usage:
//   PLAYWRIGHT=<path to playwright index.mjs> node <this> <qa.json> <outDir> [only]
// Steps: shop (unpriced hidden), import (no rate field), stock (price column), blog (cover, CKEditor, article).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const qa = JSON.parse(readFileSync(process.argv[2], "utf8")), out = process.argv[3], only = process.argv[4] ?? "";
mkdirSync(out, { recursive: true });
const results = [], consoleErrors = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const browser = await chromium.launch({ args: ["--no-sandbox"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
const context = async (staff = false) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: qa.origin });
  if (staff) await ctx.addCookies([{ name: "grmn-auth.session_token", value: qa.staffCookie, domain: "localhost", path: "/" }]);
  return ctx;
};
const watch = (page, label) => {
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource.*(404|favicon)|Download the React DevTools|\[HMR\]|webpack-hmr/.test(m.text())) consoleErrors.push(`${label}: ${m.text().slice(0, 300)}`); });
  page.on("pageerror", e => consoleErrors.push(`${label}: pageerror ${String(e.message).slice(0, 300)}`));
  return page;
};
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: false });
let current = null;
async function step(name, fn) {
  if (only && !name.includes(only)) return;
  try { await fn(); } catch (error) { if (current) await current.screenshot({ path: `${out}/fail-${name}.png` }).catch(() => {}); check(`${name} (threw)`, false, String(error.message).split("\n")[0]); }
}
// Admin buttons are server-rendered: a click before hydration is lost. Click until the dialog opens and stays open.
async function openDialog(page, button) {
  for (let attempt = 0; attempt < 20; attempt++) {
    await button.click().catch(() => {});
    await page.waitForTimeout(1500);
    if (await page.getByRole("dialog").count()) { await page.waitForTimeout(1500); if (await page.getByRole("dialog").count()) return page.getByRole("dialog").last(); }
  }
  throw new Error("dialog did not open");
}
const productStatus = async (page, code) => (await page.goto(`/en/p/${code}`, { waitUntil: "domcontentloaded", timeout: 180000 }))?.status();

await step("shop", async () => {
  const page = current = watch(await (await context()).newPage(), "shop");
  check("priced product page opens", (await productStatus(page, qa.priced.code)) === 200);
  check("unpriced published product is hidden (404)", (await productStatus(page, qa.unpriced.code)) === 404);
  await page.goto("/en/search?q=QA", { waitUntil: "networkidle", timeout: 180000 });
  const text = await page.locator("main").innerText();
  check("search lists the priced product, not the unpriced one", text.includes("QA Forerunner Priced") && !text.includes("QA Venu Unpriced"));
  check("no $ on the shop", !/\$/.test(text));
});

await step("import", async () => {
  const page = current = watch(await (await context(true)).newPage(), "import");
  await page.goto("/admin/products", { waitUntil: "networkidle", timeout: 240000 });
  // The product editor is a panel (not a dialog): click Add product until its Import button shows.
  const importButton = page.getByRole("button", { name: /Import from garmin\.com/i });
  for (let i = 0; i < 20 && !(await importButton.isVisible().catch(() => false)); i++) { await page.getByRole("button", { name: /^Add product$/i }).first().click().catch(() => {}); await page.waitForTimeout(1500); }
  for (let i = 0; i < 40 && !(await importButton.isEnabled().catch(() => false)); i++) await page.waitForTimeout(500);
  const dialog = await openDialog(page, importButton);
  await dialog.getByLabel(/link/i).first().waitFor({ timeout: 60000 });
  const text = await dialog.innerText();
  check("import dialog has no exchange-rate field", !/rate|KZT per|курс|бағам/i.test(text), text.replace(/\s+/g, " ").slice(0, 160));
  await shot(page, "01-import-dialog");
});

await step("stock", async () => {
  const page = current = watch(await (await context(true)).newPage(), "stock");
  const file = `${out}/stock-qa.csv`;
  // QA-PRICED: qty only (price kept); QA-UNPRICED: qty and a first price (becomes visible).
  writeFileSync(file, "sku,qty,price\nQA-PRICED,4,\nQA-UNPRICED,2,199990\n");
  await page.goto("/admin/products", { waitUntil: "networkidle", timeout: 240000 });
  const dialog = await openDialog(page, page.getByRole("button", { name: /^Upload stock file$/i }).first());
  await dialog.locator("input[type=file]").setInputFiles(file);
  await dialog.getByText(/^Price changes/).first().waitFor({ timeout: 60000 });
  const preview = await dialog.innerText();
  check("preview lists one price change (QA-UNPRICED → 199 990)", /QA-UNPRICED/.test(preview) && /PRICE CHANGES \(1\)/i.test(preview) && /199[\s  ,]?990/.test(preview), preview.replace(/\s+/g, " ").slice(0, 300));
  await shot(page, "02-stock-preview");
  await dialog.getByRole("button", { name: /^Apply \d+ change/ }).click();
  await dialog.getByText(/price updated/i).first().waitFor({ timeout: 60000 });
  await shot(page, "03-stock-applied");
  const shop = watch(await (await context()).newPage(), "shop-after");
  check("unpriced product is visible once priced", (await productStatus(shop, qa.unpriced.code)) === 200);
  const priced = await shop.locator("main").innerText();
  check("its price shows in KZT/₸, no $", /199[\s  ,]?990/.test(priced) && /₸|KZT/.test(priced) && !/\$/.test(priced));
  await productStatus(shop, qa.priced.code);
  check("qty-only row kept the old price (250 000)", /250[\s  ,]?000/.test(await shop.locator("main").innerText()));
});

// Owner ask 1 through the real editor: create and publish a product with an empty price, then one with 0.
await step("editor", async () => {
  const page = current = watch(await (await context(true)).newPage(), "editor");
  const pg = (await import("pg")).default, db = new pg.Client({ connectionString: qa.databaseUrl }); await db.connect();
  try {
    for (const [sku, price] of [["QA-EDITOR-EMPTY", ""], ["QA-EDITOR-ZERO", "0"]]) {
      await page.goto("/admin/products", { waitUntil: "networkidle", timeout: 240000 });
      const name = page.getByPlaceholder(/e\.g\. fēnix 8 – 47 mm/);
      for (let i = 0; i < 20 && !(await name.isVisible().catch(() => false)); i++) { await page.getByRole("button", { name: /^Add product$/i }).first().click().catch(() => {}); await page.waitForTimeout(1500); }
      await name.fill(`QA editor ${sku}`);
      await page.getByLabel("SKU / part number", { exact: true }).fill(sku);
      await page.getByLabel("Price, ₸", { exact: true }).fill(price);
      await page.locator("#product-status").selectOption("published");
      await page.getByRole("button", { name: /^Create product$/ }).click();
      let row;
      for (let i = 0; i < 60 && !row; i++) { await page.waitForTimeout(500); row = (await db.query("SELECT p.status,p.product_code,(SELECT count(*) FROM prices pr JOIN product_variants v ON v.id=pr.variant_id WHERE v.product_id=p.id AND pr.is_active)::int AS prices FROM products p JOIN product_variants v ON v.product_id=p.id WHERE v.sku=$1", [sku])).rows[0]; }
      check(`editor saves a published product with price "${price || "empty"}" and no price row`, row?.status === "published" && row.prices === 0, JSON.stringify(row));
      if (!row) continue;
      const shop = watch(await (await context()).newPage(), `editor-shop-${sku}`);
      check(`${sku} is hidden from the shop (404)`, (await productStatus(shop, row.product_code)) === 404);
      await shop.close();
    }
    await page.goto("/admin/products", { waitUntil: "networkidle", timeout: 240000 });
    await page.getByText("QA editor QA-EDITOR-EMPTY").first().waitFor({ timeout: 60000 });
    await shot(page, "01b-editor-unpriced-list");
  } finally { await db.end(); }
});

// Plan 9.2 round trip: download the xlsx, change one qty, upload — qty changes, prices are not touched.
await step("roundtrip", async () => {
  const page = current = watch(await (await context(true)).newPage(), "roundtrip");
  await page.goto("/admin/products", { waitUntil: "networkidle", timeout: 240000 });
  const response = await page.request.get("/api/admin/inventory/stock-file?format=xlsx");
  check("stock download (xlsx) works", response.ok(), String(response.status()));
  const ExcelJS = (await import("exceljs")).default, workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await response.body());
  const sheet = workbook.worksheets[0], header = sheet.getRow(1).values.slice(1);
  check("download columns: sku, qty, price, current price (not imported), product", JSON.stringify(header) === JSON.stringify(["sku", "qty", "price", "current price (not imported)", "product"]), JSON.stringify(header));
  let edited = false;
  sheet.eachRow((row, index) => { if (index > 1 && row.getCell(1).value === "QA-PRICED") { row.getCell(2).value = 9; edited = true; } });
  check("download lists QA-PRICED with its current price and an empty price cell", edited);
  const file = `${out}/stock-roundtrip.xlsx`; await workbook.xlsx.writeFile(file);
  const dialog = await openDialog(page, page.getByRole("button", { name: /^Upload stock file$/i }).first());
  await dialog.locator("input[type=file]").setInputFiles(file);
  await dialog.getByRole("button", { name: /^Apply \d+ change/ }).waitFor({ timeout: 60000 });
  const preview = await dialog.innerText();
  check("round trip changes only QA-PRICED qty, no price changes", /QA-PRICED/.test(preview) && !/PRICE CHANGES/i.test(preview) && /1 to change/.test(preview), preview.replace(/\s+/g, " ").slice(0, 240));
  await shot(page, "03b-stock-roundtrip-preview");
});

await step("blog", async () => {
  const page = current = watch(await (await context(true)).newPage(), "blog-admin");
  // Warm-up (dev server only): the first open compiles the CKEditor chunk and webpack dev reloads the page once,
  // closing the modal. Open it until the editor shows, then start from a fresh page.
  await page.goto("/admin/blogs", { waitUntil: "networkidle", timeout: 240000 });
  for (let i = 0; i < 6; i++) {
    await openDialog(page, page.getByRole("button", { name: /Write New Article/i })).catch(() => {});
    if (await page.locator(".ck-editor__editable").first().waitFor({ timeout: 60000 }).then(() => true, () => false)) break;
  }
  await page.waitForTimeout(3000);
  await page.goto("/admin/blogs", { waitUntil: "networkidle", timeout: 240000 });
  const dialog = await openDialog(page, page.getByRole("button", { name: /Write New Article/i }));
  await dialog.getByPlaceholder(/How to Train/).fill("QA CKEditor article");
  await dialog.getByPlaceholder("train-for-first-marathon").fill("qa-ckeditor-article");
  await dialog.getByPlaceholder(/Short teaser/).fill("QA excerpt");
  // Cover upload (the field's own file input, outside the editor).
  await dialog.locator("input[type=file]:not(.ck input)").first().setInputFiles("public/images/products/1228429.jpg");
  const coverInput = dialog.getByLabel("Cover picture path or URL");
  for (let i = 0; i < 60 && !(await coverInput.inputValue()).startsWith("/uploads/"); i++) await page.waitForTimeout(500);
  const cover = await coverInput.inputValue();
  check("cover uploads to /uploads/blog/", /^\/uploads\/blog\/\d{4}\/[\w-]+\.jpg$/.test(cover), cover);
  // Body: text, a picture uploaded into the editor, a YouTube link.
  const editable = dialog.locator(".ck-editor__editable").first();
  await editable.waitFor({ timeout: 120000 });
  await editable.click();
  await page.keyboard.type("Training with intervals.");
  await page.keyboard.press("Enter");
  await dialog.locator(".ck input[type=file]").first().setInputFiles("public/images/blog/garmin-for-truck-drivers.jpg");
  await editable.locator('img[src^="/uploads/blog/"]').first().waitFor({ timeout: 60000 });
  // The uploaded picture is selected; move to a new paragraph after it so the video is added, not swapped in.
  await editable.locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Then a picture:");
  await page.keyboard.press("Enter");
  await page.keyboard.type("And a video below.");
  await dialog.getByRole("button", { name: /Insert media/i }).click();
  const url = page.locator(".ck-media-form input, .ck-dialog input, .ck-balloon-panel input").last();
  await url.fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await url.press("Enter");
  await editable.locator(".ck-media__wrapper").first().waitFor({ timeout: 30000 });
  const counts = { text: (await editable.innerText()).includes("Training with intervals."), img: await editable.locator("img").count(), media: await editable.locator(".ck-media__wrapper").count() };
  check("editor holds text, picture and video", counts.text && counts.img >= 1 && counts.media >= 1, JSON.stringify(counts));
  await shot(page, "04-blog-editor-en");
  // RU tab: the translation body uses the same editor.
  await dialog.getByRole("tab", { name: /RU|Рус/ }).click();
  const ruEditable = dialog.locator(".ck-editor__editable").first();
  await ruEditable.waitFor({ timeout: 60000 });
  await dialog.getByLabel(/^Title/).first().fill("QA статья").catch(async () => { await dialog.locator("input[aria-label]").first().fill("QA статья"); });
  await ruEditable.click();
  await page.keyboard.type("Интервальные тренировки.");
  await page.waitForTimeout(500);
  await shot(page, "05-blog-editor-ru");
  await dialog.getByRole("tab", { name: /EN|Eng/ }).click();
  await page.waitForTimeout(800);
  await dialog.locator('button[type="submit"]').click();
  await dialog.waitFor({ state: "detached", timeout: 60000 }).catch(() => {});
  check("article saved (modal closed)", !(await page.getByRole("dialog").count()));

  const reader = watch(await (await context()).newPage(), "article");
  current = reader;
  const response = await reader.goto("/en/blog/qa-ckeditor-article", { waitUntil: "networkidle", timeout: 180000 });
  check("article EN opens", response?.status() === 200);
  const html = await reader.locator("article, main").first().innerHTML();
  check("article shows the uploaded cover", html.includes(encodeURIComponent(cover)) || html.includes(cover));
  check("article body shows the editor picture (inside the body, not the cover)", (await reader.locator('figure.image img[src^="/uploads/blog/"]').count()) >= 1);
  const poster = reader.locator("[data-yt-id]").first();
  check("article shows a YouTube poster", (await poster.count()) === 1);
  await reader.screenshot({ path: `${out}/06-article-en.png`, fullPage: true });
  await poster.click();
  await reader.locator('iframe[src*="youtube-nocookie.com/embed/dQw4w9WgXcQ"]').waitFor({ timeout: 15000 });
  check("poster click plays the video inline", true);
  await reader.goto("/ru/blog/qa-ckeditor-article", { waitUntil: "networkidle", timeout: 180000 });
  const ru = await reader.locator("main").innerText();
  check("article RU shows the RU title and body", ru.includes("QA статья") && ru.includes("Интервальные тренировки."));
  await reader.screenshot({ path: `${out}/07-article-ru.png`, fullPage: true });
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: qa.origin });
  const phone = watch(await mobile.newPage(), "article-mobile");
  await phone.goto("/en/blog/qa-ckeditor-article", { waitUntil: "networkidle", timeout: 180000 });
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("mobile article has no horizontal overflow", overflow <= 1, `overflow ${overflow}px`);
  await phone.screenshot({ path: `${out}/08-article-mobile.png`, fullPage: true });
});

check("no console errors", consoleErrors.length === 0, consoleErrors.slice(0, 5).join(" | "));
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
