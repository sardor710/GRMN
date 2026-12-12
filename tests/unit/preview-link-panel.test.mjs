// Draft preview-link panel and its client (src/components/admin/preview/). The panel runs in the component
// fixture (no DOM): effects are executed by hand and the result re-rendered. The client is imported directly
// with a stubbed global fetch.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { componentFixture, nodes, nodeText } from "../helpers/component-fixture.mjs";
import * as client from "../../src/components/admin/preview/preview-link-client.ts";

const FILE = "src/components/admin/preview/PreviewLinkPanel.tsx";
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; delete globalThis.window; });
globalThis.window = undefined;

function mount({ confirmAnswer = true, link = { token: "tok1", path: "/preview/tok1" }, props = {} } = {}) {
  globalThis.window = { location: { origin: "https://shop.test" } };
  const calls = [];
  const clientStub = {
    getPreviewLink: async (...args) => { calls.push(["get", ...args]); return link; },
    regeneratePreviewLink: async (...args) => { calls.push(["regenerate", ...args]); return { token: "tok2", path: "/preview/tok2" }; },
    revokePreviewLink: async (...args) => { calls.push(["revoke", ...args]); },
  };
  const confirms = [];
  const fixture = componentFixture(FILE, { modules: { "./preview-link-client": clientStub }, confirm: (text) => { confirms.push(text); return confirmAnswer; } });
  const p = { kind: "product", id: "p-1", status: "draft", ...props };
  const render = () => fixture.render(p);
  return { fixture, calls, confirms, render, p };
}
const button = (tree, label) => nodes(tree).find((n) => n.type === "button" && nodeText(n).includes(label));
const input = (tree) => nodes(tree).find((n) => n.type === "input");

async function load(m) {
  m.render();
  await m.fixture.effects[0]();
  await m.fixture.flush();
  return m.render();
}

test("draft shows a copyable URL", async () => {
  const m = mount({ props: { lang: "ru" } });
  let tree = await load(m);
  assert.deepEqual(m.calls, [["get", "product", "p-1"]]);
  assert.equal(input(tree).props.value, "https://shop.test/ru/preview/tok1");
  assert.equal(input(tree).props.readOnly, true);
  const written = [];
  Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: async (t) => { written.push(t); } } }, configurable: true });
  await button(tree, "Copy").props.onClick();
  assert.deepEqual(written, ["https://shop.test/ru/preview/tok1"]);
  tree = m.render();
  assert.ok(button(tree, "Copied"));
});

test("published and archived show the private link and the any-status explanation", async () => {
  for (const status of ["published", "archived"]) {
    const m = mount({ props: { status } });
    const tree = await load(m);
    assert.deepEqual(m.calls, [["get", "product", "p-1"]]);
    assert.equal(input(tree).props.value, "https://shop.test/en/preview/tok1");
    assert.match(nodeText(tree), /Works for any status\. Anyone with the link can view this item; it is hidden from search, sitemap and lists\./);
  }
});

test("page kind is passed to the client", async () => {
  const m = mount({ props: { kind: "page", id: "pg-1", status: "published" } });
  await load(m);
  assert.deepEqual(m.calls, [["get", "page", "pg-1"]]);
});

test("id null shows save-first message", async () => {
  const m = mount({ props: { id: null } });
  const tree = m.render();
  assert.match(nodeText(tree), /Save first to get a private link\./);
  await m.fixture.effects[0]?.();
  assert.deepEqual(m.calls, []);
});

test("regenerate asks for confirmation before calling the client", async () => {
  const declined = mount({ confirmAnswer: false });
  let tree = await load(declined);
  await button(tree, "Regenerate").props.onClick();
  assert.equal(declined.confirms.length, 1);
  assert.match(declined.confirms[0], /old link will stop working/);
  assert.deepEqual(declined.calls, [["get", "product", "p-1"]]);

  const accepted = mount();
  tree = await load(accepted);
  await button(tree, "Regenerate").props.onClick();
  await accepted.fixture.flush();
  assert.deepEqual(accepted.calls.at(-1), ["regenerate", "product", "p-1"]);
  assert.equal(input(accepted.render()).props.value, "https://shop.test/en/preview/tok2");
});

test("revoke confirms, then offers Create link which calls get again", async () => {
  const m = mount();
  let tree = await load(m);
  await button(tree, "Revoke").props.onClick();
  await m.fixture.flush();
  assert.deepEqual(m.calls.at(-1), ["revoke", "product", "p-1"]);
  tree = m.render();
  assert.equal(input(tree), undefined);
  await button(tree, "Create link").props.onClick();
  await m.fixture.flush();
  assert.deepEqual(m.calls.at(-1), ["get", "product", "p-1"]);
});

test("client sends the exact body {action:'preview_link',op,kind,id}", async () => {
  const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url, init }); return { ok: true, status: 200, json: async () => ({ token: "t", path: "/preview/t", ok: true }) }; };
  assert.deepEqual(await client.getPreviewLink("blog", "b-9"), { token: "t", path: "/preview/t" });
  await client.regeneratePreviewLink("product", "p-1");
  await client.revokePreviewLink("product", "p-1");
  assert.deepEqual(sent.map((s) => JSON.parse(s.init.body)), [
    { action: "preview_link", op: "get", kind: "blog", id: "b-9" },
    { action: "preview_link", op: "regenerate", kind: "product", id: "p-1" },
    { action: "preview_link", op: "revoke", kind: "product", id: "p-1" },
  ]);
  assert.equal(sent[0].url, "/api/admin/content");
  assert.equal(sent[0].init.method, "POST");
  assert.equal(sent[0].init.credentials, "same-origin");
  assert.equal(sent[0].init.headers["Content-Type"], "application/json");
});

test("client returns null when the server sends no token and throws a readable error", async () => {
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ token: null, path: null }) });
  assert.equal(await client.getPreviewLink("product", "p"), null);
  globalThis.fetch = async () => ({ ok: false, status: 409, json: async () => null });
  await assert.rejects(client.regeneratePreviewLink("product", "p"), /HTTP 409/);
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ error: { message: "Boom" } }) });
  await assert.rejects(client.revokePreviewLink("product", "p"), /Boom/);
});

test("a language switch only rebuilds the URL: the link is not refetched (no race with Regenerate)", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync("src/components/admin/preview/PreviewLinkPanel.tsx", "utf8");
  assert.match(source, /\}, \[kind, id, active\]\);/, "the load effect depends on the target only");
  assert.doesNotMatch(source, /\[kind, id, active, lang\]/);
  assert.match(source, /const url = link \? `\$\{window\.location\.origin\}\/\$\{lang\}\/preview\/\$\{link\.token\}`/);
});
