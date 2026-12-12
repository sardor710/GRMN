// Blog editor mobile preview (src/app/admin/blogs/_components/BlogPreviewPanel.tsx). Runs in the component fixture (no DOM): the link panel and the frame are
// stubbed as plain element types so their props can be asserted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { componentFixture, nodes, nodeText } from "../helpers/component-fixture.mjs";

const FILE = "src/app/admin/blogs/_components/BlogPreviewPanel.tsx";
function mount(props) {
  const fixture = componentFixture(FILE, { modules: {
    "@/components/admin/preview/PreviewLinkPanel": { PreviewLinkPanel: "link-panel" },
    "@/components/admin/preview/MobilePreviewFrame": { MobilePreviewFrame: "phone-frame" },
  } });
  const base = { blogId: "id-1", status: "published", slug: "my-post", savedCount: 0, ...props };
  const render = () => fixture.render(base);
  return { render, frame: () => nodes(render()).find((n) => n.type === "phone-frame"), panel: () => nodes(render()).find((n) => n.type === "link-panel"), fixture };
}
const chip = (tree, label) => nodes(tree).find((n) => n.type === "button" && nodeText(n) === label);

test("draft uses the preview url from the link panel", () => {
  const m = mount({ status: "draft" });
  assert.equal(m.frame().props.src, null);
  m.panel().props.onLink("https://shop.test/en/preview/tok1");
  assert.equal(m.frame().props.src, "/en/preview/tok1");
  assert.equal(m.panel().props.kind, "blog");
  assert.equal(m.panel().props.id, "id-1");
  assert.equal(m.panel().props.status, "draft");
});

test("published uses /en/blog/<slug>", () => {
  assert.equal(mount({}).frame().props.src, "/en/blog/my-post");
});

test("unsaved post shows the save-first message and no iframe", () => {
  const m = mount({ blogId: null, status: "draft" });
  assert.equal(m.frame().props.src, null);
  assert.match(m.frame().props.emptyMessage, /Save the post first to preview it on a phone\./);
  assert.equal(m.panel().props.id, null);
});

test("archived uses the private link like a draft", () => {
  const m = mount({ status: "archived" });
  assert.equal(m.frame().props.src, null);
  assert.match(m.frame().props.emptyMessage, /No private link yet/);
  m.panel().props.onLink("https://shop.test/en/preview/tok9");
  assert.equal(m.frame().props.src, "/en/preview/tok9");
});

test("changing savedCount changes the frame reloadKey", () => {
  const a = mount({ savedCount: 0 }).frame().props.reloadKey;
  const b = mount({ savedCount: 1 }).frame().props.reloadKey;
  assert.notEqual(a, b);
});

test("language chip switches the lang passed to the panel and public url", () => {
  const m = mount({});
  assert.equal(m.panel().props.lang, "en");
  chip(m.render(), "RU").props.onClick();
  assert.equal(m.panel().props.lang, "ru");
  assert.equal(m.frame().props.src, "/ru/blog/my-post");
  assert.match(nodeText(m.render()), /Shows the saved version\. Save to refresh\./);
});
