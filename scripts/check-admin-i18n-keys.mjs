// Plan 2026-12-06 (advisor): every literal admin translation key used in code exists in messages/admin/en. A missing
// key renders as its raw path ("orders.list.title"), in English too, so the RU/KK walkthrough cannot catch it.
// Reads `const t = useTranslations("ns")` / `await getAdminTranslator("ns")` bindings per file, then `t("key")` /
// `t.rich("key")` / `t.has("key")` calls whose key is a plain string literal (template keys are skipped and listed).
// Usage: node scripts/check-admin-i18n-keys.mjs   (exit 1 on a missing key)
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const catalog = {};
for (const file of fs.readdirSync(path.join(root, "messages/admin/en"))) if (file.endsWith(".json")) catalog[file.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(root, "messages/admin/en", file), "utf8"));
const has = (key) => key.split(".").reduce((node, part) => (node && typeof node === "object" ? node[part] : undefined), catalog) !== undefined;

const files = [];
const walk = (dir) => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else if (/\.(tsx?|mjs)$/.test(entry.name)) files.push(full); } };
for (const dir of ["src/app/admin", "src/components/admin", "src/lib/admin"]) walk(path.join(root, dir));

const missing = [], dynamic = new Set();
let checked = 0;
for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  // Several components in one file reuse the name `t` for different namespaces: a call uses the nearest binding above it.
  const bindings = [...source.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getAdminTranslator)\(\s*["']([\w.]+)["']\s*\)/g)].map(m => ({ name: m[1], namespace: m[2], at: m.index }));
  for (const name of new Set(bindings.map(binding => binding.name))) {
    const calls = new RegExp(`(?<![\\w.])${name}(?:\\.(?:rich|markup|has|raw))?\\(\\s*(["'\`])((?:(?!\\1).)*)\\1`, "g");
    for (const match of source.matchAll(calls)) {
      const binding = bindings.filter(entry => entry.name === name && entry.at < match.index).at(-1);
      if (!binding || !catalog[binding.namespace.split(".")[0]]) continue; // before any binding, or a storefront namespace
      const key = match[2];
      if (match[1] === "`" && key.includes("${")) { dynamic.add(`${path.relative(root, file)}: ${binding.namespace}.${key}`); continue; }
      checked++;
      // Helpers that take `t` as a parameter may get a section-root translator: try the section root as well.
      if (!has(`${binding.namespace}.${key}`) && !has(`${binding.namespace.split(".")[0]}.${key}`)) missing.push(`${path.relative(root, file)}: ${binding.namespace}.${key}`);
    }
  }
}
console.log(`${checked} literal admin keys checked in ${files.length} files; ${missing.length} missing; ${dynamic.size} built at run time (not checked).`);
for (const line of missing) console.log("MISSING " + line);
if (process.argv.includes("--dynamic")) for (const line of dynamic) console.log("DYNAMIC " + line);
process.exit(missing.length ? 1 : 0);
