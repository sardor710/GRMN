// Desktop mega menu QA (plan 2026-12-04 F3 / A5).
// Usage: node scripts/qa/menu-gap.mjs <baseUrl> <screenshotDir>
// For every top menu item that opens a mega menu, at 1366x768 and 1920x1080:
//   - hover it, assert the panel bottom <= viewportHeight - 100 and the veil is shown;
//   - move the pointer onto the veil, assert the panel is gone within 400 ms.
// Playwright is loaded from /home/nick/tools/browser (never installed into this repo).
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire("/home/nick/tools/browser/package.json");
const { chromium } = require("playwright");

const [baseUrl, outDir] = process.argv.slice(2);
if (!baseUrl || !outDir) {
  console.error("usage: node scripts/qa/menu-gap.mjs <baseUrl> <screenshotDir>");
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

const VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
];
const NAV = 'header nav[aria-label] > ul > li';
const PANEL = 'header [role="region"]';
const VEIL = "header [data-mega-veil]";

const failures = [];
const results = [];
const browser = await chromium.launch();
try {
  for (const viewport of VIEWPORTS) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(baseUrl, { waitUntil: "networkidle", timeout: 120000 });
    const triggers = page.locator(`${NAV} > button[aria-expanded]`);
    const count = await triggers.count();
    if (count === 0) failures.push(`${viewport.width}x${viewport.height}: no mega menu triggers found`);
    for (let i = 0; i < count; i++) {
      const trigger = triggers.nth(i);
      const label = (await trigger.innerText()).trim();
      const tag = `${viewport.width}x${viewport.height} #${i} "${label}"`;
      // Start from neutral ground (logo area) so each hover is a fresh open.
      await page.mouse.move(5, 5);
      await page.waitForTimeout(300);
      await trigger.hover();
      const panel = page.locator(PANEL);
      await panel.waitFor({ state: "visible", timeout: 2000 });
      await page.waitForTimeout(150);
      const box = await panel.boundingBox();
      const metrics = await panel.evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, overflowY: getComputedStyle(el).overflowY }));
      const veilBox = await page.locator(VEIL).boundingBox();
      const bottom = box ? box.y + box.height : Infinity;
      const limit = viewport.height - 100;
      const shot = path.join(outDir, `menu-${viewport.width}x${viewport.height}-${i}.png`);
      await page.screenshot({ path: shot });
      const row = { tag, panelTop: box?.y, panelBottom: Math.round(bottom), limit, scrolls: metrics.scrollHeight > metrics.clientHeight, overflowY: metrics.overflowY, veil: Boolean(veilBox), shot };
      if (!(bottom <= limit)) failures.push(`${tag}: panel bottom ${bottom} > ${limit}`);
      if (!veilBox) failures.push(`${tag}: veil not visible`);

      // Move onto the veil, below the panel and inside the free gap.
      if (veilBox) {
        const y = Math.min(viewport.height - 20, Math.round(bottom + 40));
        const t0 = Date.now();
        await page.mouse.move(viewport.width / 2, y, { steps: 4 });
        let gone = false;
        try {
          await panel.waitFor({ state: "detached", timeout: 400 });
          gone = true;
        } catch {
          gone = false;
        }
        row.closeMs = Date.now() - t0;
        row.closedOnVeil = gone;
        if (!gone) failures.push(`${tag}: panel still open 400 ms after pointer entered the veil`);
        if (await page.locator(VEIL).count()) failures.push(`${tag}: veil still present after close`);
      }
      results.push(row);
    }
    if (errors.length) failures.push(`${viewport.width}x${viewport.height}: page errors: ${errors.slice(0, 3).join(" | ")}`);
    await page.close();
  }
} finally {
  await browser.close();
}

for (const row of results) console.log(JSON.stringify(row));
if (failures.length) {
  console.error(`FAIL (${failures.length})\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`PASS: ${results.length} menu checks`);
