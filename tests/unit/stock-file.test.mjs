// F1 stock file: parsing staff spreadsheets (.csv / .xlsx) and building the download/template files.
import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { parseStockFile, buildStockWorkbook, MAX_STOCK_FILE_ROWS } from "../../src/server/inventory/stock-file.ts";

const enc = text => new TextEncoder().encode(text);
const pick = rows => rows.map(({ line, sku, qty }) => ({ line, sku, qty }));

async function xlsx(rows, { textSku = false } = {}) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Stock");
  for (const row of rows) sheet.addRow(row);
  if (textSku) sheet.getColumn(1).numFmt = "@";
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

test("csv with comma separators", async () => {
  const parsed = await parseStockFile(enc("sku,qty\r\nAB-1,7\r\nab-2,0\r\n"), "stock.csv");
  assert.equal(parsed.error, undefined);
  assert.deepEqual(pick(parsed.rows), [{ line: 2, sku: "AB-1", qty: 7 }, { line: 3, sku: "ab-2", qty: 0 }]);
});

test("csv saved by Excel: BOM, semicolons, quotes, a product column", async () => {
  const parsed = await parseStockFile(enc("﻿SKU;Qty;Product\n\"AB;1\";\"12\";\"Watch \"\"X\"\"\"\nAB-2;3;Other\n"), "stock.csv");
  assert.equal(parsed.error, undefined);
  assert.deepEqual(pick(parsed.rows), [{ line: 2, sku: "AB;1", qty: 12 }, { line: 3, sku: "AB-2", qty: 3 }]);
});

test("header aliases in Russian and English", async () => {
  for (const header of ["артикул;кол-во", "Артикул;Количество", "sku;quantity", "SKU;QTY"]) {
    const parsed = await parseStockFile(enc(`${header}\nX1;4\n`), "a.csv");
    assert.equal(parsed.error, undefined, header);
    assert.deepEqual(pick(parsed.rows), [{ line: 2, sku: "X1", qty: 4 }], header);
  }
});

test("missing columns, empty file and unknown file type are errors", async () => {
  assert.match((await parseStockFile(enc("name,amount\nX,1\n"), "a.csv")).error, /sku/i);
  assert.match((await parseStockFile(enc(""), "a.csv")).error, /empty|sku/i);
  assert.match((await parseStockFile(enc("sku,qty\n"), "a.txt")).error, /csv|xlsx/i);
  assert.match((await parseStockFile(enc("not a zip"), "a.xlsx")).error, /read/i);
});

test("empty rows are skipped; line numbers stay the spreadsheet's", async () => {
  const parsed = await parseStockFile(enc("sku,qty\n\nA,1\n , \nB,2\n"), "a.csv");
  assert.deepEqual(pick(parsed.rows), [{ line: 3, sku: "A", qty: 1 }, { line: 5, sku: "B", qty: 2 }]);
});

test("qty: whole numbers only; 7.0 is 7; negatives, text and fractions are null with the raw value kept", async () => {
  const parsed = await parseStockFile(enc("sku,qty\nA,7\nB,7.0\nC,-1\nD,abc\nE,1.5\nF,\nG, 9 \nH,3000000000\n"), "a.csv");
  assert.deepEqual(parsed.rows.map(r => [r.sku, r.qty, r.raw]), [
    ["A", 7, "7"], ["B", 7, "7.0"], ["C", null, "-1"], ["D", null, "abc"], ["E", null, "1.5"], ["F", null, ""], ["G", 9, "9"], ["H", null, "3000000000"],
  ]);
});

test("more than the row limit is an error", async () => {
  const lines = ["sku,qty"];
  for (let i = 0; i <= MAX_STOCK_FILE_ROWS; i++) lines.push(`S${i},1`);
  assert.equal(MAX_STOCK_FILE_ROWS, 5000);
  assert.match((await parseStockFile(enc(lines.join("\n")), "a.csv")).error, /5[ ,]?000/);
  lines.pop();
  const ok = await parseStockFile(enc(lines.join("\n")), "a.csv");
  assert.equal(ok.error, undefined);
  assert.equal(ok.rows.length, 5000);
});

test("xlsx: header aliases, numeric SKU cells kept as digit text, numeric qty", async () => {
  const bytes = await xlsx([["Артикул", "Кол-во", "Product"], [123, 5, "Watch"], ["AB-1", 7.0, "Band"], [null, null, null], ["AB-2", "abc", ""]]);
  const parsed = await parseStockFile(bytes, "Stock.XLSX");
  assert.equal(parsed.error, undefined);
  assert.deepEqual(parsed.rows.map(r => [r.line, r.sku, r.qty, r.raw]), [[2, "123", 5, "5"], [3, "AB-1", 7, "7"], [5, "AB-2", null, "abc"]]);
});

test("xlsx: formula results and rich text cells are read by value", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("S");
  sheet.addRow(["sku", "qty"]);
  sheet.addRow([{ richText: [{ text: "AB" }, { text: "-9" }] }, { formula: "2+3", result: 5 }]);
  const parsed = await parseStockFile(new Uint8Array(await workbook.xlsx.writeBuffer()), "a.xlsx");
  assert.deepEqual(pick(parsed.rows), [{ line: 2, sku: "AB-9", qty: 5 }]);
});

// The sku/qty/price layout (template, or a file staff write themselves); the download's own layout is tested below.
test("round trip: build then parse gives the same rows (qty and price), in both formats", async () => {
  const rows = [{ sku: "0123", qty: 4, price: 129990.5 }, { sku: "-DASH", qty: 0, price: null }, { sku: "Ёж-1", qty: 12, price: 5000 }];
  for (const format of ["csv", "xlsx"]) {
    const bytes = await buildStockWorkbook(rows, format);
    assert.ok(bytes instanceof Uint8Array);
    const parsed = await parseStockFile(bytes, `stock.${format}`);
    assert.equal(parsed.error, undefined, format);
    // An empty price cell (a variant without a price) reads back as "keep" (undefined), never as a price.
    assert.deepEqual(parsed.rows.map(r => ({ sku: r.sku, qty: r.qty, price: r.price })), rows.map(r => ({ sku: r.sku, qty: r.qty, price: r.price ?? undefined })), format);
  }
});

test("csv download neutralises formulas and has a BOM; columns are sku, qty, price (empty), current price, product; the template has sku, qty, price", async () => {
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await buildStockWorkbook([{ sku: "A", qty: 1, price: 2500, product: "=HYPERLINK(1)" }], "csv"));
  assert.ok(text.startsWith("﻿\"sku\",\"qty\",\"price\",\"current price (not imported)\",\"product\"\r\n"), text.slice(0, 80));
  assert.ok(text.includes("\"'=HYPERLINK(1)\""));
  assert.ok(text.includes("\"A\",\"1\",\"\",\"2500\","), text);
  const template = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await buildStockWorkbook([{ sku: "EXAMPLE-SKU", qty: 7, price: 12990 }], "csv"));
  assert.equal(template, "﻿\"sku\",\"qty\",\"price\"\r\n\"EXAMPLE-SKU\",\"7\",\"12990\"\r\n");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await buildStockWorkbook([{ sku: "0123", qty: 7, price: null }], "xlsx")));
  const sheet = workbook.worksheets[0];
  assert.deepEqual(sheet.getRow(1).values.slice(1), ["sku", "qty", "price"]);
  assert.equal(sheet.getCell("A2").value, "0123");
  assert.equal(sheet.getCell("B2").value, 7);
  assert.equal(sheet.getCell("C2").value, null, "no price: empty cell");
});

// 2026-12-08 (owner): the file carries prices too. Empty price = keep the price, empty qty = keep the stock.
test("price column: aliases, tenge with up to 2 decimals, Excel spellings; empty = keep; 0, negative, 3 decimals and text are invalid", async () => {
  for (const header of ["sku;qty;price", "Артикул;Кол-во;Цена", "SKU;QTY;Баға", "sku;qty;Price, ₸"]) {
    const parsed = await parseStockFile(enc(`${header}\nX1;4;12990\n`), "a.csv");
    assert.equal(parsed.error, undefined, header);
    assert.deepEqual(parsed.rows.map(r => [r.sku, r.qty, r.price]), [["X1", 4, 12990]], header);
  }
  const parsed = await parseStockFile(enc("sku;qty;price\nA;1;12 990\nB;2;12990.0\nC;3;\"12,990\"\nD;4; 12 990 ₸\nE;5;0\nF;6;-5\nG;7;12.5\nH;8;abc\nI;9;\nJ;1;12 990,50\nK;1;1.005\nL;1;\"1,250.5\"\n"), "a.csv");
  assert.deepEqual(parsed.rows.map(r => [r.sku, r.qty, r.price, r.priceRaw]), [
    ["A", 1, 12990, "12 990"], ["B", 2, 12990, "12990.0"], ["C", 3, 12990, "12,990"], ["D", 4, 12990, "12 990 ₸"],
    ["E", 5, null, "0"], ["F", 6, null, "-5"], ["G", 7, 12.5, "12.5"], ["H", 8, null, "abc"], ["I", 9, undefined, undefined],
    ["J", 1, 12990.5, "12 990,50"], ["K", 1, null, "1.005"], ["L", 1, 1250.5, "1,250.5"],
  ]);
});

test("price column: an empty qty keeps the stock; a row with neither qty nor price is skipped", async () => {
  const parsed = await parseStockFile(enc("sku,qty,price\nA,,5000\nB,,\nC,3,\n"), "a.csv");
  assert.deepEqual(parsed.rows.map(r => [r.sku, r.qty, r.keepQty ?? false, r.price]), [["A", null, true, 5000], ["C", 3, false, undefined]]);
  // Without a price column an empty qty is still a missing qty (older files keep their meaning).
  const old = await parseStockFile(enc("sku,qty\nA,\n"), "a.csv");
  assert.deepEqual(old.rows.map(r => [r.sku, r.qty, r.keepQty ?? false, r.price]), [["A", null, false, undefined]]);
});

test("xlsx: a numeric price cell is read as tenge; 12990.5 is fine, 12990.555 is not", async () => {
  const bytes = await xlsx([["sku", "qty", "price"], ["A", 1, 12990], ["B", 2, 12990.5], ["C", null, 700], ["D", 1, 12990.555]]);
  const parsed = await parseStockFile(bytes, "a.xlsx");
  assert.deepEqual(parsed.rows.map(r => [r.sku, r.qty, r.keepQty ?? false, r.price]), [["A", 1, false, 12990], ["B", 2, false, 12990.5], ["C", null, true, 700], ["D", 1, false, null]]);
});

test("a CSV saved by Russian-locale Excel (Windows-1251) still finds the Cyrillic headers", async () => {
  const cp1251 = { "а": 0xe0, "р": 0xf0, "т": 0xf2, "и": 0xe8, "к": 0xea, "у": 0xf3, "л": 0xeb, "о": 0xee, "-": 0x2d, "в": 0xe2, ";": 0x3b, "\n": 0x0a };
  const text = "артикул;кол-во\n";
  const bytes = Uint8Array.from([...[...text].map(ch => cp1251[ch]), ...new TextEncoder().encode("X1;4\n")]);
  const parsed = await parseStockFile(bytes, "a.csv");
  assert.equal(parsed.error, undefined);
  assert.deepEqual(pick(parsed.rows), [{ line: 2, sku: "X1", qty: 4 }]);
});

test("xlsx with more rows than the limit is an error even when some rows are blank", async () => {
  const data = [["sku", "qty"], ...Array.from({ length: 5 }, () => [" ", " "])];
  for (let i = 0; i < MAX_STOCK_FILE_ROWS + 1; i++) data.push([`S${i}`, 1]);
  assert.match((await parseStockFile(await xlsx(data), "a.xlsx")).error, /5[ ,]?000/);
});

// Review 2026-12-08: float prices with tiyn (19.99 * 100 is not an integer in floating point) are valid.
test("xlsx number prices with 2 decimals parse (19.99, 4.35, 0.29)", async () => {
  const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet("Stock");
  sheet.addRow(["sku", "qty", "price"]); sheet.addRow(["A", 1, 19.99]); sheet.addRow(["B", 2, 4.35]); sheet.addRow(["C", 3, 0.29]);
  const parsed = await parseStockFile(new Uint8Array(await workbook.xlsx.writeBuffer()), "stock.xlsx");
  assert.deepEqual(parsed.rows.map(row => row.price), [19.99, 4.35, 0.29]);
});

// Review 2026-12-08: the download must not carry prices back in. Its `price` column is empty; the current price is
// shown in a column the upload ignores, so download → edit qty → upload changes qty only.
test("the downloaded file round-trips as qty-only rows; its current price column is ignored", async () => {
  const file = await buildStockWorkbook([{ sku: "A", qty: 5, price: 12990.5, product: "Watch" }, { sku: "B", qty: 1, price: null, product: "Band" }], "xlsx");
  const parsed = await parseStockFile(file, "stock.xlsx");
  assert.deepEqual(parsed.rows.map(row => [row.sku, row.qty, row.price ?? null]), [["A", 5, null], ["B", 1, null]]);
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(file);
  const values = workbook.worksheets[0].getRow(2).values.slice(1);
  assert.deepEqual(values.slice(0, 2), ["A", 5]); assert.equal(values[3], 12990.5);
});
