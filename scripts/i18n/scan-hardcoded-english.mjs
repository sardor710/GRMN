// Finds hard-coded customer-facing English in .ts/.tsx sources (AST based). Used by
// tests/unit/no-hardcoded-english.test.mjs and as a CLI:  node scripts/i18n/scan-hardcoded-english.mjs [--admin] [--raw] [--json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Directories (relative to repo root) that never reach customers, or are intentionally English. */
const EXCLUDED_DIRS = [
  "src/components/admin", "src/components/traffic", "src/components/analytics", "src/components/seo",
  "src/app/admin", "src/app/api", "src/lib/admin", "src/lib/analytics", "src/lib/seo", "src/lib/cms",
  "src/lib/import", "src/lib/export", "src/lib/access", "src/lib/catalog", "src/lib/search", "src/lib/media",
  "src/lib/legal", "src/lib/rich-text", "src/lib/compare", "src/lib/overview", "src/server", "src/contracts", "src/types",
];
const SCAN_ROOTS = ["src/components", "src/app/[lang]", "src/lib", "src/hooks"];
/** M7 admin pass: staff-facing trees. Never reached by the storefront scan (those directories stay excluded there). */
const ADMIN_ROOTS = [
  "src/components/admin", "src/app/admin", "src/lib/admin", "src/components/traffic", "src/components/analytics", "src/components/seo",
  "src/hooks/useAdminCollection.ts", "src/hooks/useCatalogList.ts",
  // admin-facing client libraries that live outside the admin directories
  "src/lib/admin-collection.ts", "src/lib/admin-seo-actions.ts", "src/lib/dashboard-access.ts", "src/lib/staff-auth-recovery.ts", "src/lib/seo",
  "src/lib/footer", "src/lib/cms/order-filters.ts", "src/lib/cms/order-lifecycle.ts",
];

const ATTRS = new Set(["placeholder", "aria-label", "aria-description", "aria-placeholder", "aria-roledescription", "title", "alt", "label", "description", "heading", "subtitle", "caption"]);
const PROPS = new Set(["label", "title", "text", "description", "heading", "subtitle", "caption", "placeholder", "alt", "ariaLabel", "message", "error", "question", "answer", "summary", "cta", "tagline", "eyebrow", "headline", "body", "hint", "helper", "note", "badge", "buttonLabel", "linkText"]);
const CALLS = new Set(["alert", "confirm", "setError", "setMessage", "setNotice", "setStatus", "setFeedback", "toast", "setErrorMessage", "setFormError"]);

/** Prose-like English: has a run of 3+ latin letters and looks like words, not an identifier, URL or token. */
export function looksLikeEnglish(raw) {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text || !/[A-Za-z]{2,}/.test(text)) return false;
  if (/^(https?:|\/|#|\.|mailto:|tel:|data:)/.test(text)) return false;
  if (/^[a-z0-9_.:/-]+$/.test(text) && !text.includes(" ")) return false; // kebab / snake / dotted ids, css
  if (/^[a-z]+([A-Z][a-z0-9]*)+$/.test(text)) return false; // camelCase id
  if (/^[A-Z0-9_]+$/.test(text) && !text.includes(" ")) return text.length > 12 ? false : false; // CONSTANT
  if (/^[\p{L}\d\s.,'’&+\-–—/()%:!?|•·]*$/u.test(text) === false && !/[A-Za-z]{3,}/.test(text)) return false;
  if (/[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/.test(text)) return false; // already localized
  if (/^[^A-Za-z]*$/.test(text)) return false;
  if (!text.includes(" ") && !/^[A-Z][a-zA-Zēé'’-]{2,}$/.test(text)) return false; // a lone lowercase word is almost always a token
  return true;
}

function isExcluded(rel) {
  return EXCLUDED_DIRS.some((dir) => rel === dir || rel.startsWith(`${dir}/`)) || /\.(test|spec)\.tsx?$/.test(rel) || rel.endsWith(".d.ts");
}

function isTestFile(rel) {
  return /\.(test|spec)\.tsx?$/.test(rel) || rel.endsWith(".d.ts");
}

function walk(dir, out, admin = false) {
  if (!fs.existsSync(dir)) return;
  const skip = (rel) => (admin ? isTestFile(rel) : isExcluded(rel));
  if (fs.statSync(dir).isFile()) {
    const rel = path.relative(ROOT, dir).split(path.sep).join("/");
    if (/\.(ts|tsx)$/.test(rel) && !skip(rel)) out.push(rel);
    return;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full).split(path.sep).join("/");
    if (entry.isDirectory()) { if (!skip(rel)) walk(full, out, admin); }
    else if (/\.(ts|tsx)$/.test(entry.name) && !skip(rel)) out.push(rel);
  }
}

function stringOf(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

/** Every string literal reachable through ternaries / || / ?? / parentheses / template heads. */
function literalsIn(node, out = []) {
  if (!node) return out;
  const text = stringOf(node);
  if (text !== null) { out.push({ text, node }); return out; }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return literalsIn(node.expression, out);
  if (ts.isConditionalExpression(node)) { literalsIn(node.whenTrue, out); literalsIn(node.whenFalse, out); return out; }
  if (ts.isBinaryExpression(node)) {
    const k = node.operatorToken.kind;
    if (k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken || k === ts.SyntaxKind.AmpersandAmpersandToken || k === ts.SyntaxKind.PlusToken) { literalsIn(node.left, out); literalsIn(node.right, out); }
    return out;
  }
  if (ts.isTemplateExpression(node)) {
    out.push({ text: [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" ").trim(), node });
  }
  return out;
}

export function scanSource(rel, source, { admin = false } = {}) {
  const kind = rel.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true, kind);
  const hits = [];
  const lines = source.split("\n");
  const add = (node, text, via) => {
    const clean = text.replace(/\s+/g, " ").trim();
    if (!looksLikeEnglish(clean)) return;
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    // Admin pass: `i18n-ignore` (same line or the line above) is the marker scripts/check-admin-i18n.mjs already uses
    // for text that is translated by code elsewhere or is technical; honour it so both guards agree.
    const marked = admin && (/i18n-ignore/.test(lines[line] ?? "") || /i18n-ignore/.test(lines[line - 1] ?? ""));
    hits.push(marked ? { file: rel, line: line + 1, text: clean, via, marked: true } : { file: rel, line: line + 1, text: clean, via });
  };
  const visit = (node) => {
    if (ts.isJsxText(node)) add(node, node.text, "jsx-text");
    else if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sf);
      if (ATTRS.has(name)) {
        if (ts.isStringLiteral(node.initializer)) add(node.initializer, node.initializer.text, `attr:${name}`);
        else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) for (const l of literalsIn(node.initializer.expression)) add(l.node, l.text, `attr:${name}`);
      }
    } else if (ts.isJsxExpression(node) && node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent)) && node.expression) {
      for (const l of literalsIn(node.expression)) add(l.node, l.text, "jsx-expr");
    } else if (ts.isPropertyAssignment(node)) {
      const key = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : "";
      if (PROPS.has(key)) for (const l of literalsIn(node.initializer)) add(l.node, l.text, `prop:${key}`);
    } else if (ts.isCallExpression(node)) {
      const callee = ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : "";
      if (CALLS.has(callee)) for (const arg of node.arguments) for (const l of literalsIn(arg)) add(l.node, l.text, `call:${callee}`);
      else if (admin && callee === "Error" && ts.isIdentifier(node.expression)) for (const arg of node.arguments) for (const l of literalsIn(arg)) add(l.node, l.text, "Error");
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && (node.expression.text === "Error" || (admin && /Error$/.test(node.expression.text) && node.expression.text !== "AdminClientError")) && node.arguments) {
      for (const arg of node.arguments) for (const l of literalsIn(arg)) add(l.node, l.text, "new-Error");
    } else if (ts.isReturnStatement(node) && node.expression && /generateMetadata|metadata/i.test(enclosingName(node))) {
      // handled via property assignments (title/description)
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

function enclosingName(node) {
  for (let n = node.parent; n; n = n.parent) {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name) return n.name.getText();
    if (ts.isVariableDeclaration(n)) return n.name.getText();
  }
  return "";
}

export function loadAllowList({ admin = false } = {}) {
  const file = path.join(ROOT, admin ? "tests/unit/fixtures/hardcoded-english-admin-allowlist.json" : "tests/unit/fixtures/hardcoded-english-allowlist.json");
  if (!fs.existsSync(file)) return [];
  return JSON.parse(fs.readFileSync(file, "utf8")).entries ?? [];
}

export function isAllowed(hit, allow) {
  return allow.some((entry) => {
    if (entry.file !== hit.file && !(entry.file.endsWith("/*") && hit.file.startsWith(entry.file.slice(0, -1)))) return false;
    if (entry.text !== undefined) return entry.text === hit.text;
    if (entry.pattern !== undefined) return new RegExp(entry.pattern).test(hit.text);
    return false;
  });
}

/** `includeMarked`: admin pass only; also report text carrying an existing `i18n-ignore` marker (tagged `marked: true`). */
export function scanRepo({ useAllowList = true, admin = false, includeMarked = false } = {}) {
  const files = [];
  for (const root of admin ? ADMIN_ROOTS : SCAN_ROOTS) walk(path.join(ROOT, root), files, admin);
  const allow = useAllowList ? loadAllowList({ admin }) : [];
  const hits = [];
  for (const rel of files.sort()) {
    for (const hit of scanSource(rel, fs.readFileSync(path.join(ROOT, rel), "utf8"), { admin })) if ((includeMarked || !hit.marked) && !isAllowed(hit, allow)) hits.push(hit);
  }
  return hits;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hits = scanRepo({ useAllowList: !process.argv.includes("--raw"), admin: process.argv.includes("--admin"), includeMarked: process.argv.includes("--raw") });
  if (process.argv.includes("--json")) console.log(JSON.stringify(hits, null, 1));
  else {
    const byFile = new Map();
    for (const h of hits) byFile.set(h.file, [...(byFile.get(h.file) ?? []), h]);
    for (const [file, list] of byFile) { console.log(`\n${file} (${list.length})`); for (const h of list) console.log(`  L${h.line} [${h.via}${h.marked ? ", i18n-ignore" : ""}] ${h.text}`); }
    console.log(`\nTOTAL ${hits.length} hits in ${byFile.size} files`);
  }
}
