// Plan 2026-12-06 (advisor): proves that opening a product in the main editor and saving it unchanged does not alter
// its stored RU/KK translations. For every product with product_translations: load the editor payload (as the GET
// does), build the editor's save command from it (formFromPayload → buildCommand, as the browser does), run the real
// writeProduct inside a transaction, diff product_translations before/after, then ROLLBACK. Nothing is written.
// Usage (read-only in effect): DATABASE_URL=… node --conditions=react-server scripts/qa/translation-roundtrip.mjs
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { loadEditorProduct } from "../../src/server/cms/catalog-read.ts";
import { writeProduct } from "../../src/server/cms/catalog-write.ts";
import { formFromPayload, buildCommand } from "../../src/components/admin/product-editor/editor-state.ts";

// The app's own client (its type parsers make bigint versions numbers, as in the real save path).
const database = createDatabase(parseServerEnv({ DATABASE_URL: process.env.DATABASE_URL, DATABASE_POOL_MAX: "2" }));
const pool = database.pool;
const staff = (await pool.query("SELECT u.id FROM users u JOIN staff_role_assignments a ON a.user_id=u.id LIMIT 1").catch(() => ({ rows: [] }))).rows[0]?.id
  ?? (await pool.query("SELECT id FROM users ORDER BY created_at LIMIT 1")).rows[0].id;
const principal = { userId: staff, permissions: ["catalog:read", "catalog:write", "inventory:write"], staff: true };

function diff(a, b, path = "", out = []) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  const objects = a && b && typeof a === "object" && typeof b === "object";
  if (!objects) { out.push(path || "(root)"); return out; }
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[key], b[key], path ? `${path}.${key}` : key, out);
  return out;
}

const ids = (await pool.query("SELECT DISTINCT p.id,p.name FROM products p JOIN product_translations t ON t.product_id=p.id ORDER BY p.name")).rows;
let clean = 0, specsOnly = 0, changed = 0, failed = 0;
const report = [], notes = [];
for (const { id, name } of ids) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const read = async () => (await client.query("SELECT jsonb_object_agg(locale,content) AS t FROM product_translations WHERE product_id=$1", [id])).rows[0].t ?? {};
    const before = await read();
    const payload = JSON.parse(JSON.stringify(await loadEditorProduct(client, id)));
    const command = buildCommand(payload, formFromPayload(payload), false);
    // PUT /api/admin/catalog/products/:key adds `id: key` to the body (catalog-http.ts), so the same is done here.
    await writeProduct(client, { principal, requireInventory: async () => undefined }, { ...command, id: payload.id });
    const after = await read();
    const paths = diff(before, after);
    // Expected: a flat legacy `specs` overlay moves to `specGroups` (same texts, laid out as the English groups).
    const unexpected = paths.filter(path => !/^(ru|kk)\.(specs|specGroups)(\.|$)/.test(path));
    // …and the move keeps every spec text: the multiset of RU/KK spec labels/values is the same before and after.
    const specTexts = (overlay) => { const out = []; const walk = node => { if (Array.isArray(node)) node.forEach(walk); else if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) { if ((k === "label" || k === "value" || k === "title") && typeof v === "string" && v.trim()) out.push(v); else walk(v); } }; walk(overlay?.specs); walk(overlay?.specGroups); return out.sort(); };
    for (const locale of ["ru", "kk"]) {
      // Distinct texts: a stored overlay can hold the same text in both the flat list and the groups (old editor).
      const kept = new Set(specTexts(after[locale]));
      const lost = [...new Set(specTexts(before[locale]))].filter(text => !kept.has(text));
      const dup = before[locale]?.specs && before[locale]?.specGroups ? " (had both specs and specGroups)" : "";
      if (dup && !lost.length) notes.push(`${name} ${locale}${dup}`);
      // The flat list the storefront reads must come back with the same texts on the same rows (or only gain rows).
      const flatBefore = before[locale]?.specs ?? [], flatAfter = after[locale]?.specs ?? [];
      const moved = flatBefore.map((row, i) => JSON.stringify(row ?? {}) === JSON.stringify(flatAfter[i] ?? {}) || !row || !Object.keys(row).length ? null : i).filter(i => i !== null);
      if (moved.length) unexpected.push(`${locale}: flat specs rows changed at ${moved.slice(0, 5).join(",")}`);
      if (lost.length) unexpected.push(`${locale}: spec texts lost: ${[...new Set(lost)].slice(0, 3).join(" | ")}`);
    }
    if (!paths.length) clean++; else if (!unexpected.length) specsOnly++; else { changed++; report.push({ name, unexpected: unexpected.slice(0, 8) }); }
  } catch (error) {
    failed++; report.push({ name, error: String(error.message ?? error).slice(0, 200) });
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
  }
}
console.log(JSON.stringify({ products: ids.length, unchanged: clean, specsLayoutOnly: specsOnly, changed, failed }, null, 2));
for (const line of report.slice(0, 40)) console.log(JSON.stringify(line));
for (const note of notes.slice(0, 20)) console.log("note:", note);
await database.close();
process.exit(changed || failed ? 1 : 0);
