// Plan M2: footer config schema, stored-value parsing and storefront resolution (pure, no database).
import assert from "node:assert/strict";
import { test } from "node:test";
import { footerSaveSchema, parseStoredFooter, resolveFooterColumns, removePageItems, FOOTER_MAX_COLUMNS, FOOTER_MAX_ITEMS } from "../../src/lib/footer/schema.ts";

const PAGE = "11111111-1111-4111-8111-111111111111";
const column = (id, items = []) => ({ id, title: { en: "Company", ru: "Компания" }, items });
const link = (id, href, extra = {}) => ({ id, type: "link", label: { en: "Blog", kk: "Блог" }, href, ...extra });
const page = (id, pageId = PAGE) => ({ id, type: "page", label: { en: "Offer", ru: "Оферта" }, pageId });

test("schema accepts links and pages, rejects bad hrefs, unknown keys and limits", () => {
  assert.ok(footerSaveSchema.safeParse({ version: 0, columns: [column("c1", [link("i1", "/blog"), link("i2", "https://example.com/x"), page("i3")])] }).success);
  assert.ok(footerSaveSchema.safeParse({ version: 3, columns: null }).success);
  for (const href of ["javascript:alert(1)", "//evil.example", "blog", "ftp://x.example", "/a b"]) assert.equal(footerSaveSchema.safeParse({ version: 0, columns: [column("c1", [link("i1", href)])] }).success, false, href);
  assert.equal(footerSaveSchema.safeParse({ version: 0, columns: [column("c1", [{ ...link("i1", "/x"), extra: 1 }])] }).success, false);
  assert.equal(footerSaveSchema.safeParse({ version: 0, columns: [column("c1", [page("i1", "not-a-uuid")])] }).success, false);
  assert.equal(footerSaveSchema.safeParse({ version: 0, columns: [{ id: "c", title: { en: "" }, items: [] }] }).success, false);
  assert.equal(footerSaveSchema.safeParse({ version: 0, columns: Array.from({ length: FOOTER_MAX_COLUMNS + 1 }, (_, i) => column("c" + i)) }).success, false);
  assert.equal(footerSaveSchema.safeParse({ version: 0, columns: [column("c1", Array.from({ length: FOOTER_MAX_ITEMS + 1 }, (_, i) => link("i" + i, "/x")))] }).success, false);
  assert.equal(footerSaveSchema.safeParse({ version: 0, columns: [column("c1"), column("c1")] }).success, false, "duplicate column ids");
});

test("parseStoredFooter: no config and malformed config mean the built-in footer; [] stays configured", () => {
  assert.deepEqual(parseStoredFooter(undefined), { version: 0, columns: null });
  assert.deepEqual(parseStoredFooter({ version: 4, columns: null }), { version: 4, columns: null });
  assert.deepEqual(parseStoredFooter({ version: 2, columns: "junk" }), { version: 2, columns: null });
  assert.deepEqual(parseStoredFooter({ version: 2, columns: [] }), { version: 2, columns: [] });
});

test("resolve: built-in when columns null; page items map to /info/<slug>; unpublished or missing pages and empty columns vanish", () => {
  assert.equal(resolveFooterColumns({ version: 1, columns: null }, new Map(), "en"), null);
  const config = { version: 1, columns: [column("c1", [link("i1", "/blog"), page("i2"), page("i3", "22222222-2222-4222-8222-222222222222"), link("i4", "https://example.com")]), column("c2", [page("i5", "22222222-2222-4222-8222-222222222222")])] };
  const resolved = resolveFooterColumns(config, new Map([[PAGE, { slug: "public-offer" }]]), "ru");
  assert.equal(resolved.length, 1, "the column with only a hidden page is dropped");
  assert.deepEqual(resolved[0].items.map(i => [i.href, i.external]), [["/blog", false], ["/info/public-offer", false], ["https://example.com", true]]);
  assert.equal(resolved[0].title, "Компания");
  assert.equal(resolved[0].items[0].label, "Blog", "a missing ru label falls back to English");
  assert.equal(resolved[0].items[1].label, "Оферта");
  assert.equal(resolveFooterColumns({ version: 1, columns: [] }, new Map(), "en").length, 0);
});

test("resolve re-validates stored hrefs", () => {
  const resolved = resolveFooterColumns({ version: 1, columns: [column("c1", [link("i1", "javascript:alert(1)")])] }, new Map(), "en");
  assert.equal(resolved.length, 0);
});

test("removePageItems drops only the deleted page's items", () => {
  const { columns, removed } = removePageItems([column("c1", [page("i1"), link("i2", "/x"), page("i3", "22222222-2222-4222-8222-222222222222")])], PAGE);
  assert.equal(removed, 1);
  assert.deepEqual(columns[0].items.map(i => i.id), ["i2", "i3"]);
});

test("plain-text items are valid, resolve without a link, and the built-in footer seeds the editor", async () => {
  const text = (id) => ({ id, type: "text", label: { en: "Support Center", ru: "Центр поддержки" } });
  assert.ok(footerSaveSchema.safeParse({ version: 0, columns: [column("c1", [text("i1"), link("i2", "/blog")])] }).success);
  assert.equal(footerSaveSchema.safeParse({ version: 0, columns: [column("c1", [{ ...text("i1"), href: "/x" }])] }).success, false);
  const resolved = resolveFooterColumns({ version: 1, columns: [column("c1", [text("i1"), link("i2", "/blog")])] }, new Map(), "ru");
  assert.deepEqual(resolved[0].items.map(i => [i.label, i.href]), [["Центр поддержки", ""], ["Blog", "/blog"]]);
  const { builtinFooterColumns } = await import("../../src/server/cms/footer-builtin.ts");
  const builtin = builtinFooterColumns();
  assert.deepEqual(builtin.map(c => c.id), ["customer-service", "company", "platforms"]);
  assert.ok(footerSaveSchema.safeParse({ version: 0, columns: builtin }).success, "the seed must be saveable as is");
  const service = builtin[0];
  assert.equal(service.title.en, "Customer Service"); assert.equal(service.title.ru, "Обслуживание клиентов");
  assert.deepEqual(service.items.map(i => [i.type, i.label.en]), [["text", "Support Center"], ["link", "Contact Us"], ["link", "Shipping, Returns & Refunds"], ["text", "Order Support"], ["text", "Warranty Information"], ["text", "Find a Dealer"]]);
  assert.equal(service.items[1].href, "/contact");
});
