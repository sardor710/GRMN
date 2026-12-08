// F1 stock file (plan 2026-12-04, Tasks 5–6): preview classifies rows without writing; apply writes only the
// listed SKUs through the stock ledger with the preview's on-hand as the conflict baseline; the HTTP route
// enforces permissions, origin and size, and downloads every SKU as .xlsx/.csv.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import ExcelJS from "exceljs";
import { startCatalogFixture, simpleCommand, nextSerial, config } from "./catalog-helpers.mjs";
import { previewStockFile, applyStockFile, parseStockFile, listStockRows, buildStockWorkbook } from "../../src/server/inventory/stock-file.ts";
import { createStockFileHTTP } from "../../src/server/inventory/stock-file-http.ts";
import { reconcileStock } from "../../src/server/inventory/service.ts";

let f;
before(async () => { f = await startCatalogFixture({ taxonomy: false }); }, { timeout: 180000 });
after(async () => { await f?.stop(); }, { timeout: 60000 });

const base = config.baseURL;
const variantOf = async key => (await f.q("SELECT v.id,v.sku FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.public_key=$1 AND v.is_default", [key])).rows[0];
const onHand = async id => (await f.q("SELECT on_hand,reserved FROM inventory_balances b JOIN stock_locations l ON l.id=b.location_id AND l.key='main' WHERE b.variant_id=$1", [id])).rows[0] ?? { on_hand: 0, reserved: 0 };
async function product(stock, sku) {
  const n = nextSerial();
  const saved = await f.catalog.saveProduct(f.admin, simpleCommand(n, { stock, ...(sku ? { sku } : {}) }));
  return { ...(await variantOf(saved.id)), name: saved.name };
}
const rows = list => list.map(([sku, qty], index) => ({ line: index + 2, sku, qty, raw: qty === null ? "x" : String(qty) }));
async function reserve(variantId, quantity) {
  const loc = (await f.q("SELECT id FROM stock_locations WHERE key='main'")).rows[0].id;
  await f.q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES(gen_random_uuid(),$1,$2,0,$3,'reserve',gen_random_uuid()::text,'synthetic:fixture')", [variantId, loc, quantity]);
}
async function variantWithoutBalance() {
  const a = await product(0);
  await f.q("DELETE FROM inventory_balances WHERE variant_id=$1", [a.id]);
  return a;
}

test("preview classifies changes, unchanged, unknown, invalid, duplicates and below-reserved, case-insensitively", async () => {
  const a = await product(5), b = await product(3), c = await product(9), d = await product(4), e = await product(6);
  await reserve(e.id, 4);
  const none = await variantWithoutBalance();
  const preview = await previewStockFile(f.database.pool, rows([
    [a.sku.toLowerCase(), 7], [b.sku, 3], ["NO-SUCH-SKU", 1], [c.sku, null], [d.sku, 1], [d.sku.toUpperCase(), 2], [e.sku, 2], [none.sku, 8], ["", 4],
  ]));
  assert.deepEqual(preview.changes.map(x => [x.sku, x.from, x.to]), [[a.sku, 5, 7], [none.sku, 0, 8]]);
  assert.equal(preview.changes[0].product, a.name);
  assert.equal(preview.changes[0].variantId, a.id);
  assert.equal(preview.unchanged, 1);
  assert.deepEqual(preview.unknown, ["NO-SUCH-SKU"]);
  assert.deepEqual(preview.invalid.map(x => [x.line, x.reason]), [[5, "qty must be a whole number, 0 or more"], [10, "Missing SKU"]]);
  assert.deepEqual(preview.duplicates, [d.sku]);
  assert.deepEqual(preview.belowReserved.map(x => [x.sku, x.reserved, x.to]), [[e.sku, 4, 2]]);
  // Nothing was written.
  assert.deepEqual([(await onHand(a.id)).on_hand, (await onHand(d.id)).on_hand], [5, 4]);
});

test("a numeric SKU cell (0123 typed as 123) matches the single stored SKU with the same digits", async () => {
  const serial = String(nextSerial()).padStart(4, "0");
  const zero = await product(2, `00${serial}91`);
  const twinA = await product(1, `0${serial}92`), twinB = await product(1, `00${serial}92`);
  const preview = await previewStockFile(f.database.pool, rows([[`${Number(serial)}91`, 6], [`${Number(serial)}92`, 5]]));
  assert.deepEqual(preview.changes.map(x => [x.sku, x.fileSku, x.from, x.to]), [[zero.sku, `${Number(serial)}91`, 2, 6]]);
  assert.deepEqual(preview.unknown, [`${Number(serial)}92`]); // two stored SKUs match: never guessed
  assert.ok(twinA && twinB);
  // An xlsx where Excel stored the SKU as a number still reaches it.
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("S");
  sheet.addRow(["sku", "qty"]); sheet.addRow([Number(`${serial}91`), 6]);
  const parsed = await parseStockFile(new Uint8Array(await workbook.xlsx.writeBuffer()), "stock.xlsx");
  assert.deepEqual((await previewStockFile(f.database.pool, parsed.rows)).changes.map(x => x.sku), [zero.sku]);
});

test("apply changes 2 of 3 listed SKUs, leaves the third and unlisted SKUs alone, and records the ledger and audit", async () => {
  const a = await product(5), b = await product(3), c = await product(9), unlisted = await product(11);
  const file = rows([[a.sku, 1], [b.sku.toLowerCase(), 30], [c.sku, 9]]);
  const result = await applyStockFile(f.database.pool, file, f.adminId);
  assert.equal(result.applied, 2);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual([(await onHand(a.id)).on_hand, (await onHand(b.id)).on_hand, (await onHand(c.id)).on_hand, (await onHand(unlisted.id)).on_hand], [1, 30, 9, 11]);
  const moves = (await f.q("SELECT variant_id,delta_on_hand,source_reference,actor_user_id FROM stock_movements WHERE source_reference=$1 ORDER BY delta_on_hand", [`stock-file:${result.runId}`])).rows;
  assert.deepEqual(moves.map(m => [m.variant_id, m.delta_on_hand, m.actor_user_id]), [[a.id, -4, f.adminId], [b.id, 27, f.adminId]]);
  assert.match(moves[0].source_reference, /^stock-file:[0-9a-f-]{36}$/);
  const audit = (await f.q("SELECT actor_user_id,redacted_changes FROM audit_events WHERE action='inventory.stock_file_applied' AND target_id=$1", [result.runId])).rows;
  assert.equal(audit.length, 1);
  assert.equal(audit[0].redacted_changes.applied, 2);
  // The ledger matches the balances (the earlier synthetic reserve fixture has no reservation lines, so it is left out).
  const touched = new Set([a.id, b.id, c.id, unlisted.id]);
  assert.deepEqual((await reconcileStock(f.database.pool)).drift.filter(d => touched.has(d.variantId)), []);
});

test("duplicates are never applied; a stale preview baseline is a conflict, not an overwrite", async () => {
  const a = await product(5), b = await product(3), c = await product(4);
  const file = rows([[a.sku, 8], [b.sku, 6], [b.sku, 7], [c.sku, 4]]);
  const preview = await previewStockFile(f.database.pool, file);
  const expected = Object.fromEntries(preview.changes.map(x => [x.variantId, x.from]));
  // A sale lands between preview and apply; c moves too, so it would now be a change the staff member never saw.
  await setStock(a.id, 2);
  await setStock(c.id, 1);
  const result = await applyStockFile(f.database.pool, file, f.adminId, expected);
  assert.equal(result.applied, 0);
  assert.deepEqual(result.conflicts.sort(), [a.sku, c.sku].sort());
  assert.deepEqual([(await onHand(a.id)).on_hand, (await onHand(b.id)).on_hand, (await onHand(c.id)).on_hand], [2, 3, 1]);
});

async function setStock(variantId, value) {
  const { setStockFromSource } = await import("../../src/server/inventory/service.ts");
  const client = await f.database.pool.connect();
  try { await client.query("BEGIN"); await setStockFromSource(client, { variantId, onHand: value, sourceReference: "synthetic:sale" }); await client.query("COMMIT"); }
  finally { client.release(); }
}

function multipart(fields, headers = f.admin, origin = base) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return new Request(base + "/api/admin/inventory/stock-file", { method: "POST", headers: new Headers([...headers, ["origin", origin]]), body: form });
}
const csvFile = (text, name = "stock.csv") => new File([text], name, { type: "text/csv" });

test("HTTP: download stock and template as csv/xlsx with catalog:read; bad params are refused", async () => {
  const http = createStockFileHTTP({ pool: f.database.pool, authorize: f.authorize, baseURL: base });
  const a = await product(13);
  const csv = await http(new Request(base + "/api/admin/inventory/stock-file?format=csv", { headers: f.catalogEditor.headers }));
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(csv.headers.get("content-disposition"), /attachment; filename="stock-\d{4}-\d{2}-\d{2}\.csv"/);
  const parsed = await parseStockFile(new Uint8Array(await csv.arrayBuffer()), "x.csv");
  assert.equal(parsed.rows.find(r => r.sku === a.sku).qty, 13);
  const xlsx = await http(new Request(base + "/api/admin/inventory/stock-file?format=xlsx", { headers: f.admin }));
  assert.equal(xlsx.status, 200);
  assert.match(xlsx.headers.get("content-type"), /spreadsheetml/);
  assert.equal((await parseStockFile(new Uint8Array(await xlsx.arrayBuffer()), "x.xlsx")).rows.find(r => r.sku === a.sku).qty, 13);
  const template = await http(new Request(base + "/api/admin/inventory/stock-file?format=csv&template=1", { headers: f.admin }));
  assert.equal(new TextDecoder().decode(await template.arrayBuffer()), "\"sku\",\"qty\",\"price\"\r\n\"EXAMPLE-SKU\",\"7\",\"12990\"\r\n");
  assert.match(template.headers.get("content-disposition"), /stock-template\.csv/);
  assert.equal((await http(new Request(base + "/api/admin/inventory/stock-file?format=pdf", { headers: f.admin }))).status, 400);
  assert.equal((await http(new Request(base + "/api/admin/inventory/stock-file?format=csv&x=1", { headers: f.admin }))).status, 400);
  assert.equal((await http(new Request(base + "/api/admin/inventory/stock-file?format=csv", { headers: f.reader.headers }))).status, 403);
});

test("HTTP: upload preview, then apply with the preview baseline; permissions, origin and size are enforced", async () => {
  const http = createStockFileHTTP({ pool: f.database.pool, authorize: f.authorize, baseURL: base });
  const a = await product(5), b = await product(3);
  const text = `﻿sku;qty;product\n${a.sku};12;Ignored\n${b.sku};3;\nNOPE-1;2;\n`;
  const previewResponse = await http(multipart({ mode: "preview", file: csvFile(text) }));
  assert.equal(previewResponse.status, 200);
  const { preview, rows: count } = await previewResponse.json();
  assert.equal(count, 3);
  assert.deepEqual(preview.changes.map(x => [x.sku, x.from, x.to]), [[a.sku, 5, 12]]);
  assert.deepEqual(preview.unknown, ["NOPE-1"]);
  assert.equal((await onHand(a.id)).on_hand, 5);
  const expected = JSON.stringify(Object.fromEntries(preview.changes.map(x => [x.variantId, x.from])));
  // Applying needs inventory:write: the catalog editor is refused and nothing changes.
  assert.equal((await http(multipart({ mode: "apply", file: csvFile(text), expected }, f.catalogEditor.headers))).status, 403);
  assert.equal((await http(multipart({ mode: "apply", file: csvFile(text), expected }, f.admin, "https://evil.example"))).status, 403);
  assert.equal((await onHand(a.id)).on_hand, 5);
  const applied = await http(multipart({ mode: "apply", file: csvFile(text), expected }));
  assert.equal(applied.status, 200);
  const body = await applied.json();
  assert.equal(body.applied, 1);
  assert.deepEqual(body.conflicts, []);
  assert.equal((await onHand(a.id)).on_hand, 12);
  // Bad input.
  assert.equal((await http(multipart({ mode: "preview", file: csvFile("name,amount\nx,1\n") }))).status, 400);
  assert.equal((await http(multipart({ mode: "nope", file: csvFile(text) }))).status, 400);
  assert.equal((await http(multipart({ mode: "preview" }))).status, 400);
  assert.equal((await http(multipart({ mode: "apply", file: csvFile(text), expected: "{bad" }))).status, 400);
  assert.equal((await http(multipart({ mode: "preview", file: csvFile(text, "stock.pdf") }))).status, 400);
  const big = csvFile("sku,qty\n" + "x".repeat(2 * 1024 * 1024 + 10));
  assert.equal((await http(multipart({ mode: "preview", file: big }))).status, 413);
  assert.equal((await http(new Request(base + "/api/admin/inventory/stock-file", { method: "DELETE", headers: new Headers([...f.admin, ["origin", base]]) }))).status, 405);
});

// 2026-12-08 (owner): the stock file carries prices. Empty price = keep the price; empty qty = keep the stock.
const priceOf = async id => (await f.q("SELECT amount_minor::text AS amount,compare_at_minor::text AS compare FROM prices WHERE variant_id=$1 AND is_active AND market='default'", [id])).rows[0] ?? null;
const versionOf = async id => (await f.q("SELECT p.version FROM products p JOIN product_variants v ON v.product_id=p.id WHERE v.id=$1", [id])).rows[0].version;
async function priced(stock, price, compare) {
  const n = nextSerial();
  const saved = await f.catalog.saveProduct(f.admin, simpleCommand(n, { stock, price, ...(compare ? { originalPrice: compare } : {}) }));
  return { ...(await variantOf(saved.id)), name: saved.name, key: saved.id };
}
const line = (sku, qty, price, extra = {}) => ({ line: 2, sku, qty: qty ?? null, raw: qty === null || qty === undefined ? "" : String(qty), ...(qty === null || qty === undefined ? { keepQty: true } : {}), ...(price === undefined ? {} : { price, priceRaw: String(price) }), ...extra });

test("price round trip: download, upload unchanged → no qty and no price changes (incl. tiyn and unpriced)", async () => {
  const a = await priced(4, "12990"), b = await priced(0, "12500.5");
  const none = await priced(2, null);
  const workbookRows = (await listStockRows(f.database.pool)).filter(r => [a.sku, b.sku, none.sku].includes(r.sku));
  const bySku = Object.fromEntries(workbookRows.map(r => [r.sku, [r.qty, r.price]]));
  assert.deepEqual(bySku, { [a.sku]: [4, 12990], [b.sku]: [0, 12500.5], [none.sku]: [2, null] });
  for (const format of ["csv", "xlsx"]) {
    const parsed = await parseStockFile(await buildStockWorkbook(workbookRows, format), `s.${format}`);
    const preview = await previewStockFile(f.database.pool, parsed.rows);
    assert.deepEqual([preview.changes.length, preview.priceChanges.length, preview.invalid.length, preview.unchanged], [0, 0, 0, 3], format);
  }
});

test("price rows: qty-only keeps the price, price-only keeps the stock, both change both; bad price skips the row", async () => {
  const qtyOnly = await priced(5, "1000"), priceOnly = await priced(5, "1000"), both = await priced(5, "1000"), bad = await priced(5, "1000"), fresh = await priced(3, null);
  const file = [line(qtyOnly.sku, 7), line(priceOnly.sku, null, 2000), line(both.sku, 9, 3000), line(bad.sku, 8, null, { priceRaw: "0" }), line(fresh.sku, null, 4500)];
  const preview = await previewStockFile(f.database.pool, file);
  assert.deepEqual(preview.changes.map(c => [c.sku, c.from, c.to]), [[qtyOnly.sku, 5, 7], [both.sku, 5, 9]]);
  assert.deepEqual(preview.priceChanges.map(c => [c.sku, c.fromMinor, c.toMinor, c.clearsCompareAt]), [[priceOnly.sku, "100000", "200000", false], [both.sku, "100000", "300000", false], [fresh.sku, null, "450000", false]]);
  assert.deepEqual(preview.invalid.map(i => [i.sku, i.reason]), [[bad.sku, "price must be a number above 0 (at most 2 decimals)"]]);
  const versionBefore = await versionOf(priceOnly.id);
  const result = await applyStockFile(f.database.pool, file, f.adminId,
    Object.fromEntries(preview.changes.map(c => [c.variantId, c.from])), Object.fromEntries(preview.priceChanges.map(c => [c.variantId, c.fromMinor])));
  assert.deepEqual([result.applied, result.pricesApplied, result.conflicts], [2, 3, []]);
  assert.deepEqual([(await onHand(qtyOnly.id)).on_hand, (await onHand(priceOnly.id)).on_hand, (await onHand(both.id)).on_hand, (await onHand(bad.id)).on_hand, (await onHand(fresh.id)).on_hand], [7, 5, 9, 5, 3]);
  assert.deepEqual([(await priceOf(qtyOnly.id)).amount, (await priceOf(priceOnly.id)).amount, (await priceOf(both.id)).amount, (await priceOf(bad.id)).amount, (await priceOf(fresh.id)).amount], ["100000", "200000", "300000", "100000", "450000"]);
  assert.ok(await versionOf(priceOnly.id) > versionBefore, "a price change bumps the product version (a stale editor gets a conflict)");
  const audit = (await f.q("SELECT redacted_changes FROM audit_events WHERE action='inventory.stock_file_applied' AND target_id=$1", [result.runId])).rows[0].redacted_changes;
  assert.equal(audit.pricesApplied, 3);
  // The newly priced product is on the shop now, at the file's price.
  const { createCatalogService } = await import("../../src/server/catalog/service.ts");
  const detail = await createCatalogService({ pool: f.database.pool }).getProductByPublicKey(fresh.key, "default", "KZT");
  assert.equal(detail?.price?.selling?.amountMinor ?? detail?.variants?.[0]?.price?.selling?.amountMinor, "450000");
});

test("a price above the old (compare-at) price clears it; a price below keeps it", async () => {
  const up = await priced(1, "1000", "1500"), down = await priced(1, "1000", "1500");
  const file = [line(up.sku, null, 2000), line(down.sku, null, 900)];
  const preview = await previewStockFile(f.database.pool, file);
  assert.deepEqual(preview.priceChanges.map(c => [c.sku, c.clearsCompareAt]), [[up.sku, true], [down.sku, false]]);
  await applyStockFile(f.database.pool, file, f.adminId, {}, Object.fromEntries(preview.priceChanges.map(c => [c.variantId, c.fromMinor])));
  assert.deepEqual(await priceOf(up.id), { amount: "200000", compare: null });
  assert.deepEqual(await priceOf(down.id), { amount: "90000", compare: "150000" });
});

test("a price changed between preview and apply is a conflict, not an overwrite", async () => {
  const a = await priced(1, "1000");
  const file = [line(a.sku, null, 2000)];
  const preview = await previewStockFile(f.database.pool, file);
  await f.q("UPDATE prices SET amount_minor=150000 WHERE variant_id=$1 AND is_active", [a.id]);
  const result = await applyStockFile(f.database.pool, file, f.adminId, {}, Object.fromEntries(preview.priceChanges.map(c => [c.variantId, c.fromMinor])));
  assert.deepEqual([result.pricesApplied, result.conflicts], [0, [a.sku]]);
  assert.equal((await priceOf(a.id)).amount, "150000");
});

test("HTTP: a price-only upload applies with expectedPrices; malformed expectedPrices is refused", async () => {
  const http = createStockFileHTTP({ pool: f.database.pool, authorize: f.authorize, baseURL: base });
  const a = await priced(4, "1000");
  const text = `sku;qty;price\n${a.sku};;2 500\n`;
  const { preview } = await (await http(multipart({ mode: "preview", file: csvFile(text) }))).json();
  assert.deepEqual(preview.priceChanges.map(c => [c.sku, c.toMinor]), [[a.sku, "250000"]]);
  const expectedPrices = JSON.stringify(Object.fromEntries(preview.priceChanges.map(c => [c.variantId, c.fromMinor])));
  assert.equal((await http(multipart({ mode: "apply", file: csvFile(text), expected: "{}", expectedPrices: "{bad" }))).status, 400);
  const applied = await http(multipart({ mode: "apply", file: csvFile(text), expected: "{}", expectedPrices }));
  assert.equal(applied.status, 200);
  assert.equal((await applied.json()).pricesApplied, 1);
  assert.deepEqual([(await priceOf(a.id)).amount, (await onHand(a.id)).on_hand], ["250000", 4]);
});
