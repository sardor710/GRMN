#!/usr/bin/env node
// Plan 2026-12-06 M2 (T2.5, AC8): finds hard-coded English left in the admin UI.
//   node scripts/check-admin-i18n.mjs --scope common     (M2's shell and shared components)
//   node scripts/check-admin-i18n.mjs --scope products   (any admin section, see SCOPES)
//   node scripts/check-admin-i18n.mjs --all              (every file under src/app/admin and src/components/admin)
// Flags, by parsing each file with the TypeScript compiler (not regex):
//   - JSX text with Latin letters, and string literals rendered as JSX children, including both branches of
//     `cond ? "A" : "B"` and the operands of `&&` / `||` / `??`;
//   - string literals in label= / title= / placeholder= / aria-label= / alt= attributes (same expression rules);
//   - string literals passed to confirm() / alert() (dialog text staff read);
//   - string values of label: / title: / placeholder: / heading: / description: / "aria-label": properties in object
//     literals (menu definitions, table columns, tabs), same expression rules;
//   - toLocaleString / toLocaleDateString / toLocaleTimeString with "en-US" (use useAdminFormat()).
// Not flagged: brand and technical words (ALLOWED), text inside backticks in JSX (`code`), lines carrying
// `i18n-ignore` (same line or the line above, e.g. `{/* i18n-ignore */}`). Strings kept in variables or thrown as
// errors are not seen: this is a proxy, reviewers still read the screens in RU and KK.
// Exit 1 with a file:line list when anything is found; --json prints the findings as JSON.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ROOTS = ["src/app/admin", "src/components/admin"];

// One owner per file: M2 (common) and the sections of the M6–M9 sweeps. Order matters only for the catch-alls.
const COMMON = [
  "src/app/admin/layout.tsx", "src/app/admin/login/", "src/components/admin/AdminSidebar.tsx", "src/components/admin/AdminHeader.tsx",
  "src/components/admin/AdminLayoutShell.tsx", "src/components/admin/AdminAccessDenied.tsx", "src/components/admin/AdminModal.tsx",
  "src/components/admin/AdminPageControls.tsx", "src/components/admin/AutoTranslateButton.tsx", "src/components/admin/LocaleTabs.tsx",
  "src/components/admin/TranslationField.tsx", "src/components/admin/LowStockAlerts.tsx", "src/components/admin/DashboardHeader.tsx",
  "src/components/admin/AdminLanguageSwitch.tsx", "src/components/admin/sidebar-state.ts", "src/components/admin/ui/",
];
export const SCOPES = {
  common: COMMON,
  products: ["src/app/admin/products/", "src/components/admin/product-editor/", "src/components/admin/catalog/", "src/components/admin/products/", "src/components/admin/LanguageSwitch.tsx"],
  orders: ["src/app/admin/orders/"],
  clients: ["src/app/admin/clients/"],
  staff: ["src/app/admin/admins/"],
  access: ["src/app/admin/access/"],
  logs: ["src/app/admin/logs/"],
  footer: ["src/app/admin/footer/"],
  preview: ["src/app/admin/preview/", "src/components/admin/preview/", "src/components/admin/homepage/HeroCropEditor.tsx", "src/components/admin/homepage/hero-crop.ts", "src/components/admin/BackgroundTranslateButton.tsx"],
  homepage: ["src/app/admin/homepage/", "src/components/admin/HomepageTranslationPanel.tsx"],
  banners: ["src/app/admin/banners/"],
  blog: ["src/app/admin/blogs/", "src/components/admin/blog-editor/"],
  seo: ["src/app/admin/seo/", "src/components/admin/SEOEditor.tsx"],
  dashboard: ["src/app/admin/_components/", "src/app/admin/page.tsx"],
  traffic: ["src/app/admin/traffic/"],
  discounts: ["src/app/admin/discounts/", "src/components/admin/discounts/"],
  settings: ["src/app/admin/settings/"],
  categories: ["src/app/admin/categories/", "src/components/admin/categories/"],
};

const ALLOWED = ["Garmin", "SKU", "SKUs", "SEO", "KZT", "URL", "URLs", "ID", "IDs", "HTML", "CSV", "GA4", "GTM", "EN", "RU", "KZ", "MFA", "TOTP", "API", "UTM", "XLSX", "PDF", "JSON", "OK", "VIP"];
const ALLOWED_RE = new RegExp(`(?<![A-Za-z0-9])(?:${ALLOWED.join("|")})(?![A-Za-z0-9])`, "g");
const ATTRIBUTES = new Set(["label", "title", "placeholder", "aria-label", "alt"]);
const DIALOGS = new Set(["confirm", "alert"]);
const PROPERTIES = new Set(["label", "title", "placeholder", "heading", "description", "aria-label", "ariaLabel"]);
const EN_US = /\.toLocale(?:Date|Time)?String\(\s*(["'`])en-US\1/;

/** True when the text still has Latin letters after removing allowed words and `code` spans. */
export function hasEnglish(text) {
  const stripped = text.replace(/`[^`]*`/g, "").replace(ALLOWED_RE, "");
  return /[A-Za-z]/.test(stripped);
}

export function scopeOf(file) {
  const rel = file.split(path.sep).join("/");
  for (const [scope, prefixes] of Object.entries(SCOPES)) if (prefixes.some(prefix => (prefix.endsWith("/") ? rel.startsWith(prefix) : rel === prefix))) return scope;
  return null;
}

function listFiles() {
  const out = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(tsx?|jsx?)$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) out.push(rel);
    }
  };
  for (const root of ROOTS) if (fs.existsSync(path.join(ROOT, root))) walk(root);
  return out.sort();
}

/** String literals an expression can render: literals, template text, both ternary branches, && / || / ?? operands. */
function renderedStrings(node, out = []) {
  if (!node) return out;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) out.push(node);
  else if (ts.isTemplateExpression(node)) { out.push(node.head); for (const span of node.templateSpans) out.push(span.literal); }
  else if (ts.isParenthesizedExpression(node)) renderedStrings(node.expression, out);
  else if (ts.isConditionalExpression(node)) { renderedStrings(node.whenTrue, out); renderedStrings(node.whenFalse, out); }
  else if (ts.isBinaryExpression(node) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)) {
    renderedStrings(node.left, out); renderedStrings(node.right, out);
  } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) { renderedStrings(node.left, out); renderedStrings(node.right, out); }
  return out;
}

export function checkSource(file, source) {
  const findings = [];
  const lines = source.split("\n");
  const ignored = line => /i18n-ignore/.test(lines[line] ?? "") || /i18n-ignore/.test(lines[line - 1] ?? "");
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const report = (node, kind, text) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    if (ignored(line)) return;
    findings.push({ file, line: line + 1, kind, text: text.replace(/\s+/g, " ").trim().slice(0, 100) });
  };
  const literalText = node => (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) ? node.text : node.text);
  const visit = node => {
    if (ts.isJsxText(node)) {
      if (hasEnglish(node.text)) report(node, "jsx-text", node.text);
    } else if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      for (const literal of renderedStrings(node.expression)) if (hasEnglish(literalText(literal))) report(literal, "jsx-string", literalText(literal));
    } else if (ts.isJsxAttribute(node) && ATTRIBUTES.has(node.name.getText(sf)) && node.initializer) {
      const init = node.initializer;
      const literals = ts.isStringLiteral(init) ? [init] : ts.isJsxExpression(init) ? renderedStrings(init.expression) : [];
      for (const literal of literals) if (hasEnglish(literalText(literal))) report(literal, `attr:${node.name.getText(sf)}`, literalText(literal));
    } else if (ts.isPropertyAssignment(node) && ts.isObjectLiteralExpression(node.parent)) {
      const name = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : null;
      if (name && PROPERTIES.has(name)) for (const literal of renderedStrings(node.initializer)) if (hasEnglish(literalText(literal))) report(literal, `prop:${name}`, literalText(literal));
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) && /^(window|globalThis)$/.test(callee.expression.getText(sf)) ? callee.name.text : null;
      if (name && DIALOGS.has(name)) for (const literal of renderedStrings(node.arguments[0])) if (hasEnglish(literalText(literal))) report(literal, name, literalText(literal));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  lines.forEach((text, index) => { if (EN_US.test(text) && !ignored(index)) findings.push({ file, line: index + 1, kind: "en-US", text: text.trim().slice(0, 100) }); });
  return findings.sort((a, b) => a.line - b.line);
}

function main(argv) {
  const json = argv.includes("--json");
  const scopeIndex = argv.indexOf("--scope");
  const scope = scopeIndex >= 0 ? argv[scopeIndex + 1] : null;
  if (!argv.includes("--all") && !scope) {
    console.error(`usage: node scripts/check-admin-i18n.mjs --scope <${Object.keys(SCOPES).join("|")}> | --all [--json]`);
    return 2;
  }
  if (scope && !SCOPES[scope]) { console.error(`unknown scope "${scope}"; known: ${Object.keys(SCOPES).join(", ")}`); return 2; }
  const files = listFiles();
  const unmapped = files.filter(file => !scopeOf(file));
  const selected = scope ? files.filter(file => scopeOf(file) === scope) : files;
  const findings = selected.flatMap(file => checkSource(file, fs.readFileSync(path.join(ROOT, file), "utf8")));
  if (json) {
    console.log(JSON.stringify({ scope: scope ?? "all", files: selected.length, findings, unmapped }, null, 2));
  } else {
    for (const f of findings) console.log(`${f.file}:${f.line}  [${f.kind}]  ${f.text}`);
    const perScope = {};
    if (!scope) for (const f of findings) { const s = scopeOf(f.file) ?? "(unmapped)"; perScope[s] = (perScope[s] ?? 0) + 1; }
    console.log(`\n${findings.length} finding(s) in ${selected.length} file(s), scope ${scope ?? "all"}.`);
    if (!scope && findings.length) console.log("By scope: " + Object.entries(perScope).map(([s, n]) => `${s} ${n}`).join(", "));
    if (!scope && unmapped.length) console.log(`Files with no scope (add them to SCOPES): ${unmapped.join(", ")}`);
  }
  return findings.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) process.exitCode = main(process.argv.slice(2));
