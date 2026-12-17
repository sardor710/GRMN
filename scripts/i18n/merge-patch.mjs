// Merges translation patches into messages/{en,ru,kk}.json under a lock (safe for parallel editors).
// Patch file: { "en": { "Namespace": { "key": "text", "group": { "key": "text" } } }, "ru": {...}, "kk": {...} }
// Usage: node scripts/i18n/merge-patch.mjs patch1.json [patch2.json ...]
// Fails (writing nothing) when the three locales of a patch differ in keys or ICU placeholders, when a value is
// empty, or when a key already exists with a different value (pass --overwrite to replace it).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanMessage } from "../../src/i18n/messages-check.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LOCALES = ["en", "ru", "kk"];
const lockDir = path.join(ROOT, "messages/.merge.lock");
const overwrite = process.argv.includes("--overwrite");
const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));

const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function flat(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj ?? {})) { const p = prefix ? `${prefix}.${k}` : k; if (isObj(v)) flat(v, p, out); else out[p] = v; }
  return out;
}
function setDeep(target, dotted, value) {
  const parts = dotted.split(".");
  let node = target;
  for (const part of parts.slice(0, -1)) { if (!isObj(node[part])) node[part] = {}; node = node[part]; }
  node[parts.at(-1)] = value;
}
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function lock() {
  for (let i = 0; i < 600; i++) { try { fs.mkdirSync(lockDir); return; } catch { sleep(100); } }
  throw new Error("could not get messages lock");
}

const patches = files.map((file) => JSON.parse(fs.readFileSync(file, "utf8")));
const problems = [];
for (const [i, patch] of patches.entries()) {
  const f = LOCALES.map((l) => flat(patch[l]));
  const keys = new Set(f.flatMap((x) => Object.keys(x)));
  for (const key of keys) {
    for (const [li, l] of LOCALES.entries()) {
      const v = f[li][key];
      if (typeof v !== "string" || !v.trim()) { problems.push(`${files[i]}: ${l} missing/empty ${key}`); continue; }
      const scan = scanMessage(v);
      if (!scan) problems.push(`${files[i]}: ${l} bad ICU ${key}`);
      else if (li > 0) {
        const base = scanMessage(f[0][key] ?? "");
        if (base && ([...base.args].sort().join() !== [...scan.args].sort().join())) problems.push(`${files[i]}: ${l} placeholders differ ${key}`);
      }
    }
  }
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }

lock();
try {
  const catalogs = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, `messages/${l}.json`), "utf8"))]));
  const existing = Object.fromEntries(LOCALES.map((l) => [l, flat(catalogs[l])]));
  const conflicts = [];
  let added = 0;
  for (const [i, patch] of patches.entries()) {
    for (const l of LOCALES) {
      for (const [key, value] of Object.entries(flat(patch[l]))) {
        if (key in existing[l] && existing[l][key] !== value && !overwrite) conflicts.push(`${files[i]}: ${l} ${key} already exists with a different value`);
        else if (!(key in existing[l])) added += l === "en" ? 1 : 0;
        if (!conflicts.length || overwrite) { setDeep(catalogs[l], key, value); existing[l][key] = value; }
      }
    }
  }
  if (conflicts.length) { console.error(conflicts.join("\n")); process.exitCode = 1; }
  else {
    for (const l of LOCALES) fs.writeFileSync(path.join(ROOT, `messages/${l}.json`), `${JSON.stringify(catalogs[l], null, 2)}\n`);
    console.log(`merged ${files.length} patch(es), ${added} new keys`);
  }
} finally { fs.rmSync(lockDir, { recursive: true, force: true }); }
