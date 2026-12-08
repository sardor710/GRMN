import "server-only";
import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import type { Pool, PoolClient } from "pg";
import { AuthFailure } from "../auth/config.ts";
import { csvCell } from "../reports/exports.ts";
import { MAIN_LOCATION_KEY, setStockFromSource } from "./service.ts";

// F1 (plan 2026-12-04). Staff download every SKU's on-hand quantity at `main` as .xlsx/.csv, edit `qty`
// (the new absolute on-hand amount) and upload it back. Upload is a preview first; Apply writes each
// change through the stock ledger (setStockFromSource) with the on-hand the preview showed as the
// baseline, so a sale or restock in between is reported as a conflict instead of overwritten. SKUs not
// listed in the file never change. Error rows (unknown SKU, bad qty, duplicate SKU, below reserved)
// are skipped and reported, never guessed.

export const MAX_STOCK_FILE_ROWS = 5000;
export const MAX_STOCK_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ON_HAND = 2_000_000_000;
const TOO_MANY = `The file has more than ${MAX_STOCK_FILE_ROWS.toLocaleString("en-US")} rows. Split it into smaller files.`;

/**
 * One data row. `qty` null is a bad or missing qty, unless `keepQty` (the file has a price column and the qty cell
 * is empty: leave the stock alone). `price` (whole tenge): undefined = no price column or an empty cell (keep the
 * price), null = an invalid price (`priceRaw` keeps what was typed). 2026-12-08 (owner): prices in the stock file.
 */
export interface StockFileRow { line: number; sku: string; qty: number | null; raw: string; keepQty?: true; price?: number | null; priceRaw?: string }
export interface StockFileParse { rows: StockFileRow[]; error?: string }
/** A download row; `price` is whole tenge (null = the variant has no price: an empty cell). */
export interface StockWorkbookRow { sku: string; qty: number; price?: number | null; product?: string }
export type StockFileFormat = "xlsx" | "csv";

export interface StockChange { variantId: string; sku: string; fileSku?: string; product: string; from: number; to: number }
export interface StockFilePreview {
  changes: StockChange[];
  priceChanges: StockPriceChange[];
  unchanged: number;
  unknown: string[];
  invalid: { line: number; sku: string; raw: string; reason: string }[];
  duplicates: string[];
  belowReserved: { variantId: string; sku: string; reserved: number; to: number }[];
}
/** A price change from the file (minor units as decimal strings; `fromMinor` null = the variant had no price). */
export interface StockPriceChange { variantId: string; sku: string; fileSku?: string; product: string; fromMinor: string | null; toMinor: string; clearsCompareAt: boolean }
export interface StockFileApplyResult { runId: string; applied: number; pricesApplied: number; conflicts: string[] }

const SKU_HEADERS = new Set(["sku", "артикул"]);
const QTY_HEADERS = new Set(["qty", "quantity", "кол-во", "количество"]);
const PRICE_HEADERS = new Set(["price", "цена", "баға"]);
/** Largest tenge amount accepted from the file (ten digits, like the editor). */
const MAX_PRICE_TENGE = 9_999_999_999;
// The formula guard csvCell adds on export (leading apostrophe before = + - @ etc.) is removed on import.
const GUARDED = /^'(?=[\s ]*[=+\-@＝＋－＠]|[\t\r\n])/;
// "Price, ₸", "Цена (тг)", "price kzt" → "price": a trailing currency note is ignored.
const normalizeHeader = (value: string) => value.replace(/^﻿/, "").trim().toLowerCase().replace(/[\s,]*\(?\s*(₸|kzt|тг|тенге|теңге)\s*\)?$/u, "").trim();

function parseQty(value: string | number | null): { qty: number | null; raw: string } {
  if (typeof value === "number") return { qty: Number.isInteger(value) && value >= 0 && value <= MAX_ON_HAND ? value : null, raw: String(value) };
  const raw = (value ?? "").trim();
  if (!/^\d+(\.0+)?$/.test(raw)) return { qty: null, raw };
  const qty = Number(raw.split(".")[0]);
  return { qty: qty <= MAX_ON_HAND ? qty : null, raw };
}

// Tenge above 0 with at most 2 decimals (prices in the editor may have tiyn). Excel and staff write 12990,
// 12 990, 12,990, 12990.0, "12 990 ₸" or 12 990,50; 0, a negative, 3 decimals or text is invalid (null). A comma
// followed by groups of exactly 3 digits is a thousands separator; any other comma is a decimal mark.
function parsePrice(value: string | number): number | null {
  // Floats: 19.99 * 100 is 1998.9999…, so compare with a tolerance instead of exact equality.
  if (typeof value === "number") return Number.isFinite(value) && value > 0 && value <= MAX_PRICE_TENGE && Math.abs(Math.round(value * 100) - value * 100) < 1e-6 ? Math.round(value * 100) / 100 : null;
  let text = value.replace(/[\s\u00a0\u202f]/g, "").replace(/(₸|kzt|тг|тенге|теңге)$/iu, "");
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(text)) text = text.replace(/,/g, "");
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const tenge = Number(`${match[1]}.${match[2] ?? "0"}`);
  return tenge > 0 && tenge <= MAX_PRICE_TENGE ? tenge : null;
}

/** Tenge (at most 2 decimals) → minor units as a decimal string, exact. */
export const tengeToMinor = (tenge: number): string => String(Math.round(tenge * 100));

// Header row = the first non-empty record; data rows follow. Records are [line, cells].
function rowsFromRecords(records: [number, (string | number | null)[]][]): StockFileParse {
  const cellText = (value: string | number | null | undefined) => (value === null || value === undefined ? "" : String(value).trim());
  const nonEmpty = records.filter(([, cells]) => cells.some(cell => cellText(cell) !== ""));
  if (!nonEmpty.length) return { rows: [], error: "The file is empty. It needs a header row with sku and qty columns." };
  const header = nonEmpty[0][1].map(cell => normalizeHeader(cellText(cell)));
  const skuAt = header.findIndex(name => SKU_HEADERS.has(name)), qtyAt = header.findIndex(name => QTY_HEADERS.has(name)), priceAt = header.findIndex(name => PRICE_HEADERS.has(name));
  if (skuAt < 0 || qtyAt < 0) return { rows: [], error: "The file needs a header row with sku and qty columns." };
  const data = nonEmpty.slice(1);
  if (data.length > MAX_STOCK_FILE_ROWS) return { rows: [], error: TOO_MANY };
  const rows: StockFileRow[] = [];
  for (const [line, cells] of data) {
    const sku = cellText(cells[skuAt]);
    const qtyCell = cells[qtyAt] ?? null, priceCell = priceAt < 0 ? null : cells[priceAt] ?? null;
    const qtyEmpty = cellText(qtyCell) === "", priceText = cellText(priceCell);
    if (!sku && qtyEmpty && priceText === "") continue; // a row with only a product name or other columns
    // With a price column, a row whose qty and price are both empty changes nothing: skipped.
    if (priceAt >= 0 && sku && qtyEmpty && priceText === "") continue;
    const row: StockFileRow = { line, sku, ...parseQty(typeof qtyCell === "number" ? qtyCell : cellText(qtyCell)) };
    if (priceAt >= 0 && qtyEmpty) row.keepQty = true;
    if (priceText !== "") { row.price = parsePrice(typeof priceCell === "number" ? priceCell : priceText); row.priceRaw = priceText; }
    rows.push(row);
  }
  return { rows };
}

function parseCSV(text: string): [number, string[]][] {
  text = text.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const outside = firstLine.replace(/"[^"]*"/g, "");
  const delimiter = (outside.match(/;/g)?.length ?? 0) > (outside.match(/,/g)?.length ?? 0) ? ";" : (outside.match(/\t/g)?.length ?? 0) > (outside.match(/,/g)?.length ?? 0) ? "\t" : ",";
  const records: [number, string[]][] = [];
  let line = 1, start = 1, cells: string[] = [], cell = "", quoted = false, i = 0;
  const pushCell = () => { cells.push(cell.replace(GUARDED, "")); cell = ""; };
  const pushRecord = () => { pushCell(); records.push([start, cells]); cells = []; start = line; };
  while (i < text.length) {
    const char = text[i];
    if (quoted) {
      if (char === "\"" && text[i + 1] === "\"") { cell += "\""; i += 2; continue; }
      if (char === "\"") { quoted = false; i++; continue; }
      if (char === "\n") line++;
      cell += char; i++; continue;
    }
    if (char === "\"" && cell.trim() === "") { cell = ""; quoted = true; i++; continue; }
    if (char === delimiter) { pushCell(); i++; continue; }
    if (char === "\r" && text[i + 1] === "\n") { i++; continue; }
    if (char === "\n" || char === "\r") { line++; pushRecord(); i++; continue; }
    cell += char; i++;
  }
  if (cell !== "" || cells.length) pushRecord();
  return records;
}

type XlsxValue = ExcelJS.CellValue;
function xlsxCell(value: XlsxValue): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "string") return value;
  if (typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString();
  if ("richText" in value) return value.richText.map(part => part.text).join("");
  if ("result" in value) return value.result === undefined ? null : xlsxCell(value.result as XlsxValue);
  if ("text" in value && typeof value.text === "string") return value.text;
  return null;
}

async function parseXlsx(bytes: Uint8Array): Promise<StockFileParse> {
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(Buffer.from(bytes) as unknown as Parameters<typeof workbook.xlsx.load>[0]); }
  catch { return { rows: [], error: "The .xlsx file could not be read. Save it again from Excel and retry." }; }
  const sheet = workbook.worksheets[0];
  if (!sheet) return { rows: [], error: "The file is empty. It needs a header row with sku and qty columns." };
  const records: [number, (string | number | null)[]][] = [];
  let tooMany = false;
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (tooMany) return;
    const values: (string | number | null)[] = [];
    row.eachCell({ includeEmpty: true }, (cell, column) => { values[column - 1] = xlsxCell(cell.value); });
    records.push([rowNumber, Array.from(values, value => value ?? null)]);
    if (records.length > MAX_STOCK_FILE_ROWS + 1) tooMany = true;
  });
  if (tooMany) return { rows: [], error: TOO_MANY };
  return rowsFromRecords(records);
}

// "CSV UTF-8" is read as UTF-8; a plain "CSV" saved by Russian-locale Excel is Windows-1251.
function decodeCSV(bytes: Uint8Array): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder("windows-1251").decode(bytes); }
}

/** Reads a staff stock file (.csv or .xlsx). Rows carry the spreadsheet line number; bad qty is `null`. */
export async function parseStockFile(bytes: Uint8Array, filename: string): Promise<StockFileParse> {
  const extension = /\.([a-z0-9]+)$/i.exec(filename.trim())?.[1]?.toLowerCase();
  if (extension === "csv") return rowsFromRecords(parseCSV(decodeCSV(bytes)));
  if (extension === "xlsx") return parseXlsx(bytes);
  return { rows: [], error: "Upload a .csv or .xlsx file." };
}

/**
 * Builds the download (sku, qty, price, current price, product) or template (sku, qty, price) file. CSV cells go
 * through csvCell. In the download the `price` column is left empty on purpose: a downloaded file that is edited
 * for qty and uploaded later must not write back prices that someone changed in the editor meanwhile. The
 * `current price` column is for reading only (the upload ignores it); type a price into `price` to change it.
 */
export const CURRENT_PRICE_HEADER = "current price (not imported)";
export async function buildStockWorkbook(rows: StockWorkbookRow[], format: StockFileFormat): Promise<Uint8Array> {
  const withProduct = rows.some(row => row.product !== undefined);
  const header = withProduct ? ["sku", "qty", "price", CURRENT_PRICE_HEADER, "product"] : ["sku", "qty", "price"];
  const values = rows.map(row => {
    const price = row.price ?? null;
    return withProduct ? [row.sku, row.qty, null, price, row.product ?? ""] : [row.sku, row.qty, price];
  });
  if (format === "csv") {
    const text = "﻿" + [header, ...values].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
    return new TextEncoder().encode(text);
  }
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Stock");
  sheet.columns = [{ key: "sku", width: 24 }, { key: "qty", width: 10 }, { key: "price", width: 14 }, ...(withProduct ? [{ key: "current", width: 26 }, { key: "product", width: 48 }] : [])];
  sheet.getColumn(1).numFmt = "@"; // SKUs stay text in Excel: 0123 is not turned into 123
  sheet.addRow(header).font = { bold: true };
  for (const row of values) sheet.addRow(row);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

interface VariantStock { id: string; sku: string; product: string; on_hand: number; reserved: number; price_minor: string | null; compare_minor: string | null }
// The price is the active KZT price of the default market (the one the editor and the storefront use).
const stockSelect = `SELECT v.id,v.sku,p.name AS product,COALESCE(b.on_hand,0)::int AS on_hand,COALESCE(b.reserved,0)::int AS reserved,
  pr.amount_minor::text AS price_minor,pr.compare_at_minor::text AS compare_minor
  FROM product_variants v JOIN products p ON p.id=v.product_id
  LEFT JOIN stock_locations l ON l.key=$1
  LEFT JOIN inventory_balances b ON b.variant_id=v.id AND b.location_id=l.id
  LEFT JOIN prices pr ON pr.variant_id=v.id AND pr.is_active AND pr.currency='KZT' AND pr.market='default'
  WHERE v.status<>'archived'`;
const PRICE_INVALID = "price must be a number above 0 (at most 2 decimals)";

/** Every non-archived SKU with its on-hand at `main` (0 when there is no balance yet) and price (tenge; null = none), for the download. */
export async function listStockRows(client: Pool | PoolClient): Promise<StockWorkbookRow[]> {
  const rows = (await client.query<VariantStock>(`${stockSelect} ORDER BY p.name,v.sku`, [MAIN_LOCATION_KEY])).rows;
  // A 0 KZT row (request-only models) is no price for staff: the cell stays empty.
  return rows.map(row => ({ sku: row.sku, qty: row.on_hand, price: row.price_minor && row.price_minor !== "0" ? Number(row.price_minor) / 100 : null, product: row.product }));
}

const stripZeros = (digits: string) => digits.replace(/^0+/, "");

/**
 * Classifies parsed rows against the catalog without writing anything. SKU match is case-insensitive.
 * A digits-only SKU with no exact match (Excel turned 0123 into 123) matches the one stored SKU whose
 * digits are equal once leading zeros are stripped, and is unknown when none or several match.
 */
export async function previewStockFile(client: Pool | PoolClient, rows: StockFileRow[]): Promise<StockFilePreview> {
  const preview: StockFilePreview = { changes: [], priceChanges: [], unchanged: 0, unknown: [], invalid: [], duplicates: [], belowReserved: [] };
  const keys = [...new Set(rows.filter(row => row.sku).map(row => row.sku.toLowerCase()))];
  const exact = new Map<string, VariantStock>();
  for (const row of (await client.query<VariantStock>(`${stockSelect} AND lower(v.sku)=ANY($2::text[])`, [MAIN_LOCATION_KEY, keys])).rows) exact.set(row.sku.toLowerCase(), row);
  const numeric = [...new Set(keys.filter(key => !exact.has(key) && /^\d+$/.test(key)).map(stripZeros))];
  const byDigits = new Map<string, VariantStock[]>();
  if (numeric.length) {
    for (const row of (await client.query<VariantStock>(`${stockSelect} AND v.sku ~ '^[0-9]+$' AND ltrim(v.sku,'0')=ANY($2::text[])`, [MAIN_LOCATION_KEY, numeric])).rows) {
      const list = byDigits.get(stripZeros(row.sku)) ?? [];
      list.push(row); byDigits.set(stripZeros(row.sku), list);
    }
  }
  const resolve = (sku: string): VariantStock | undefined => {
    const key = sku.toLowerCase();
    const found = exact.get(key);
    if (found || !/^\d+$/.test(key)) return found;
    const candidates = byDigits.get(stripZeros(key)) ?? [];
    return candidates.length === 1 ? candidates[0] : undefined;
  };

  // A SKU (or one stored variant reached through two spellings) listed twice is never applied.
  const resolved = rows.map(row => ({ row, variant: row.sku ? resolve(row.sku) : undefined }));
  const counts = new Map<string, number>();
  const keyOf = (entry: (typeof resolved)[number]) => entry.variant ? `v:${entry.variant.id}` : `s:${entry.row.sku.toLowerCase()}`;
  for (const entry of resolved) if (entry.row.sku) counts.set(keyOf(entry), (counts.get(keyOf(entry)) ?? 0) + 1);
  const unknown = new Set<string>(), duplicates = new Set<string>();
  for (const entry of resolved) {
    const { row, variant } = entry;
    if (!row.sku) { preview.invalid.push({ line: row.line, sku: "", raw: row.raw, reason: "Missing SKU" }); continue; }
    if ((counts.get(keyOf(entry)) ?? 0) > 1) { duplicates.add(variant?.sku ?? row.sku); continue; }
    // A row with any problem is skipped whole (its qty and its price), so staff fix it and upload again.
    if (row.qty === null && !row.keepQty) { preview.invalid.push({ line: row.line, sku: row.sku, raw: row.raw, reason: row.raw === "" ? "Missing qty" : "qty must be a whole number, 0 or more" }); continue; }
    if (row.price === null) { preview.invalid.push({ line: row.line, sku: row.sku, raw: row.priceRaw ?? "", reason: PRICE_INVALID }); continue; }
    if (!variant) { unknown.add(row.sku); continue; }
    if (row.qty !== null && row.qty < variant.reserved) { preview.belowReserved.push({ variantId: variant.id, sku: variant.sku, reserved: variant.reserved, to: row.qty }); continue; }
    const fileSku = variant.sku !== row.sku ? { fileSku: row.sku } : {};
    const qtyChanges = row.qty !== null && row.qty !== variant.on_hand;
    const toMinor = row.price === undefined ? null : tengeToMinor(row.price);
    const priceChanges = toMinor !== null && toMinor !== variant.price_minor;
    if (!qtyChanges && !priceChanges) { preview.unchanged++; continue; }
    if (qtyChanges) preview.changes.push({ variantId: variant.id, sku: variant.sku, ...fileSku, product: variant.product, from: variant.on_hand, to: row.qty! });
    if (priceChanges) preview.priceChanges.push({ variantId: variant.id, sku: variant.sku, ...fileSku, product: variant.product, fromMinor: variant.price_minor, toMinor: toMinor!,
      clearsCompareAt: variant.compare_minor !== null && BigInt(variant.compare_minor) < BigInt(toMinor!) });
  }
  preview.unknown = [...unknown];
  preview.duplicates = [...duplicates];
  return preview;
}

const CONFLICT_CODES = new Set(["STOCK_CONFLICT", "INSUFFICIENT_STOCK"]);
const CONFLICT_CONSTRAINTS = new Set(["stock_movements_dedupe_key_unique", "inventory_balances_counts_valid"]);

/**
 * Applies the file's changes, one transaction per SKU, all under source reference `stock-file:<runId>`.
 * `expected` (variantId → on-hand the staff member saw in the preview) is the conflict baseline: a SKU whose
 * stock moved since, or that is a change now but was not one in the preview, is reported, not written.
 * Without `expected`, the baseline is a fresh preview. `expectedPrices` (variantId → price in minor units the
 * preview showed, null = none) is the same baseline for prices. One audit event records the run.
 */
export async function applyStockFile(pool: Pool, rows: StockFileRow[], actorUserId: string, expected?: Record<string, number>, expectedPrices?: Record<string, string | null>): Promise<StockFileApplyResult> {
  const runId = randomUUID(), sourceReference = `stock-file:${runId}`;
  const preview = await previewStockFile(pool, rows);
  const result: StockFileApplyResult = { runId, applied: 0, pricesApplied: 0, conflicts: [] };
  const applied: { sku: string; from: number; to: number }[] = [];
  const pricesApplied: { sku: string; fromMinor: string | null; toMinor: string; clearedCompareAt: boolean }[] = [];
  // A change the staff member saw that is now below the reserved quantity is a conflict, not a silent skip.
  if (expected) for (const below of preview.belowReserved) if (below.variantId in expected) result.conflicts.push(below.sku);
  try {
    for (const change of preview.changes) {
      const baseline = expected ? expected[change.variantId] : change.from;
      if (baseline === undefined || !Number.isInteger(baseline) || baseline < 0) { result.conflicts.push(change.sku); continue; }
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        const moved = await setStockFromSource(client, { variantId: change.variantId, onHand: change.to, sourceReference, actorUserId, expectedOnHand: baseline, label: change.sku });
        await client.query("COMMIT");
        if (moved.movementId) { result.applied++; applied.push({ sku: change.sku, from: change.from, to: change.to }); }
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { broken = true; }
        const code = error instanceof AuthFailure ? error.code : undefined, constraint = (error as { constraint?: string } | null)?.constraint;
        if ((code && CONFLICT_CODES.has(code)) || (constraint && CONFLICT_CONSTRAINTS.has(constraint))) result.conflicts.push(change.sku);
        else throw error;
      } finally { client.release(broken); }
    }
    // 2026-12-08: prices, one transaction per SKU. The active default-market KZT price is updated in place
    // (version+1) or created; a compare-at below the new price is cleared (prices_amounts_valid); the product
    // version is bumped so an editor holding the old price gets a version conflict instead of writing it back.
    for (const change of preview.priceChanges) {
      const baseline = expectedPrices ? (change.variantId in expectedPrices ? expectedPrices[change.variantId] : undefined) : change.fromMinor;
      if (baseline === undefined) { result.conflicts.push(change.sku); continue; }
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        // Same lock order as the product editor (product, then variant, then price), so the two cannot deadlock.
        await client.query("SELECT p.id FROM products p JOIN product_variants v ON v.product_id=p.id WHERE v.id=$1 FOR UPDATE OF p", [change.variantId]);
        await client.query("SELECT id FROM product_variants WHERE id=$1 FOR UPDATE", [change.variantId]);
        const current = (await client.query<{ id: string; amount: string; compare: string | null }>("SELECT id,amount_minor::text AS amount,compare_at_minor::text AS compare FROM prices WHERE variant_id=$1 AND market='default' AND currency='KZT' AND is_active FOR UPDATE", [change.variantId])).rows[0];
        if ((current?.amount ?? null) !== baseline) { await client.query("ROLLBACK"); result.conflicts.push(change.sku); continue; }
        const clears = current?.compare != null && BigInt(current.compare) < BigInt(change.toMinor);
        if (current) await client.query("UPDATE prices SET amount_minor=$2,compare_at_minor=$3,version=version+1,updated_at=clock_timestamp() WHERE id=$1", [current.id, change.toMinor, clears ? null : current.compare]);
        else await client.query("INSERT INTO prices(id,variant_id,market,amount_minor) VALUES($1,$2,'default',$3)", [randomUUID(), change.variantId, change.toMinor]);
        await client.query("UPDATE products SET version=version+1,updated_at=now() WHERE id=(SELECT product_id FROM product_variants WHERE id=$1)", [change.variantId]);
        await client.query("COMMIT");
        result.pricesApplied++;
        pricesApplied.push({ sku: change.sku, fromMinor: change.fromMinor, toMinor: change.toMinor, clearedCompareAt: clears });
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { broken = true; }
        // Another writer created the active price at the same moment (prices_active_unique): a conflict.
        if ((error as { constraint?: string } | null)?.constraint === "prices_active_unique") result.conflicts.push(change.sku);
        else throw error;
      } finally { client.release(broken); }
    }
  } finally {
    await pool.query("INSERT INTO audit_events(id,actor_user_id,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,$2,'inventory.stock_file_applied','stock_file',$3,$4,$5)",
      [randomUUID(), actorUserId, runId, sourceReference, JSON.stringify({ runId, sourceReference, applied: result.applied, pricesApplied: result.pricesApplied, conflicts: result.conflicts.slice(0, 500), changes: applied.slice(0, 500), prices: pricesApplied.slice(0, 500), unchanged: preview.unchanged, unknown: preview.unknown.length, invalid: preview.invalid.length, duplicates: preview.duplicates.length, belowReserved: preview.belowReserved.length })]);
  }
  return result;
}
