// Admin Products -> All SKUs paging (live bug 9): going forward 1->15 showed every SKU once, going
// back 15->1 repeated some and skipped others once a status edit had bumped products.updated_at, and a
// cleared search left the list on the last page. This drives the REAL listSkus (SQL building, cursor
// encode/decode) against a fake pg client that executes the ORDER BY + keyset cursor it is given over an
// in-memory table, and the real client paging-state helper.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { listSkus } from "../../src/server/cms/catalog-read.ts";
import { pagingFor } from "../../src/lib/admin/catalog-paging.ts";

const TOTAL = 721, LIMIT = 50;
let seed = 7;
const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const stamp = (n) => `2026-12-01T10:${String(Math.floor(n / 1000) % 60).padStart(2, "0")}:00.${String(n % 1000000).padStart(6, "0")}Z`;

function seedTable() {
  const products = [], variants = [];
  let clock = 1000;
  for (let p = 0; variants.length < TOTAL; p++) {
    // Every third product shares the previous product's timestamp, so ties are exercised too.
    const product = { id: randomUUID(), updated: stamp(p % 3 === 0 && products.length ? clock : (clock += 7)) };
    products.push(product);
    for (let k = 0; k < 1 + (p % 3) && variants.length < TOTAL; k++)
      variants.push({ id: randomUUID(), sku: `010-${String(10000 + variants.length * 13 % 90000).padStart(5, "0")}-${String(k).padStart(2, "0")}`, product });
  }
  return { products, variants, clock: () => (clock += 7) };
}

const FIELDS = { "p.updated_at": (r) => r.product.updated, "p.id": (r) => r.product.id, "v.sku": (r) => r.sku, "v.id": (r) => r.id };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Executes the ORDER BY it is given and treats every bind param before LIMIT as the keyset cursor, in key order. */
function fakeClient(table) {
  return {
    async query(sql, values) {
      if (/count\(\*\)/.test(sql)) return { rows: [{ n: String(table.variants.length) }] };
      const keys = sql.match(/ORDER BY ([^()]+?) LIMIT \$\d+\s*$/)[1].split(",").map((part) => {
        const expr = part.replace(/ COLLATE "C"| DESC/g, "").trim();
        assert.ok(FIELDS[expr], `unexpected ORDER BY key ${expr}`);
        return { get: FIELDS[expr], desc: part.endsWith("DESC") };
      });
      const order = (a, b) => { for (const k of keys) { const c = cmp(k.get(a), k.get(b)); if (c) return k.desc ? -c : c; } return 0; };
      const after = values.slice(0, -1), limit = values.at(-1);
      let rows = [...table.variants].sort(order);
      if (after.length) {
        assert.equal(after.length, keys.length, "cursor must carry exactly the ORDER BY keys");
        const probe = Object.fromEntries(keys.map((k, i) => [i, after[i]]));
        rows = rows.filter((row) => { for (let i = 0; i < keys.length; i++) { const c = cmp(keys[i].get(row), probe[i]); if (c) return keys[i].desc ? c < 0 : c > 0; } return false; });
      }
      return { rows: rows.slice(0, limit).map((r) => ({ id: r.id, product_id: r.product.id, sku: r.sku, name: null, status: "active", is_default: false, public_key: "k", product_name: "P", product_status: "published", product_version: 1, updated: r.product.updated, amount: null, compare: null, on_hand: 1, reserved: 0, options: null, thumbnail: null })) };
    },
  };
}

const edit = (table, count) => { // a status edit bumps products.updated_at, exactly like the live trigger
  for (let i = 0; i < count; i++) table.products[rand(table.products.length)].updated = stamp(table.clock());
};

async function walk(client, cursors, mutate) {
  const seen = [];
  for (let page = 0; ; page++) {
    const result = await listSkus(client, { limit: LIMIT, ...(cursors[page] ? { cursor: cursors[page] } : {}) });
    seen.push(...result.items.map((item) => item.variantId));
    if (!result.nextCursor) return { seen, pages: page + 1, cursors };
    cursors[page + 1] = result.nextCursor;
    mutate(page);
  }
}

test("All SKUs: 721 distinct SKUs forward and backward with status edits between pages", async () => {
  const table = seedTable(), client = fakeClient(table), everyId = new Set(table.variants.map((v) => v.id));
  assert.equal(everyId.size, TOTAL);
  const forward = await walk(client, [undefined], () => edit(table, 6));
  assert.equal(forward.pages, 15);
  assert.equal(forward.seen.length, TOTAL, "forward: row count");
  assert.deepEqual(new Set(forward.seen), everyId, "forward: each SKU exactly once");
  // Backward: page 15 -> 1 re-fetched through the cursors the client remembered, edits in between.
  const back = [];
  for (let page = forward.pages - 1; page >= 0; page--) {
    edit(table, 6);
    back.push(...(await listSkus(client, { limit: LIMIT, ...(forward.cursors[page] ? { cursor: forward.cursors[page] } : {}) })).items.map((item) => item.variantId));
  }
  assert.equal(back.length, TOTAL, "backward: row count");
  assert.equal(new Set(back).size, TOTAL, "backward: no SKU twice");
  assert.deepEqual(new Set(back), everyId, "backward: no SKU skipped");
});

test("cursor is rejected when the filter changes (stale cursor never reused across searches)", async () => {
  const table = seedTable(), client = fakeClient(table);
  const first = await listSkus(client, { limit: LIMIT });
  await assert.rejects(listSkus(client, { limit: LIMIT, search: "010", cursor: first.nextCursor }), /cursor/i);
});

test("paging state resets to page 1 whenever the filter scope changes, even back to an earlier scope", () => {
  const pageThree = { scope: "A", cursor: "c3", history: [undefined, "c2"] };
  assert.equal(pagingFor(pageThree, "A"), pageThree, "same scope keeps position");
  const cleared = pagingFor(pagingFor(pageThree, "B"), "A");
  assert.deepEqual(cleared, { scope: "A", history: [] }, "A -> B -> A starts at page 1, not page 3");
  assert.deepEqual(pagingFor(pageThree, "B"), { scope: "B", history: [] });
});
