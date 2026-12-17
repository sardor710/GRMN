// Phone preview frame (src/components/admin/preview/MobilePreviewFrame.tsx), rendered with the component fixture.
// The fixture has no DOM: "remount" is asserted through the iframe's React key, which is what makes React
// discard and recreate the element; state changes made by the Reload handler are re-rendered by hand.
import assert from "node:assert/strict";
import { test } from "node:test";
import { componentFixture, nodes, nodeText } from "../helpers/component-fixture.mjs";
import { IPHONE_17_PRO_MAX } from "../../src/components/admin/preview/device.ts";

const FILE = "src/components/admin/preview/MobilePreviewFrame.tsx";
const modules = { "./device": { IPHONE_17_PRO_MAX } };
const iframes = (tree) => nodes(tree).filter((n) => n.type === "iframe");
const reloadButton = (tree) => nodes(tree).find((n) => n.type === "button" && /Reload/.test(nodeText(n)));

test("device constants match the iPhone 17 Pro Max viewport", () => {
  assert.deepEqual({ ...IPHONE_17_PRO_MAX }, { width: 440, height: 956 });
});

test("iframe has width 440 and height 956", () => {
  const tree = componentFixture(FILE, { modules }).render({ src: "/en/preview/abc", title: "Phone preview" });
  const [frame] = iframes(tree);
  assert.equal(iframes(tree).length, 1);
  assert.equal(frame.props.width, 440);
  assert.equal(frame.props.height, 956);
  assert.equal(frame.props.title, "Phone preview");
  assert.equal(frame.props.src, "/en/preview/abc");
  assert.equal(frame.props.sandbox, undefined);
  assert.notEqual(frame.props.loading, "lazy");
});

test("null src shows the message and no iframe", () => {
  const fixture = componentFixture(FILE, { modules });
  let tree = fixture.render({ src: null, title: "Phone preview" });
  assert.equal(iframes(tree).length, 0);
  assert.match(nodeText(tree), /Nothing to preview yet/);
  tree = fixture.render({ src: null, title: "Phone preview", emptyMessage: "Save the draft first" });
  assert.match(nodeText(tree), /Save the draft first/);
});

test("changing reloadKey remounts the iframe", () => {
  const fixture = componentFixture(FILE, { modules });
  const first = iframes(fixture.render({ src: "/x", title: "t", reloadKey: 1 }))[0].key;
  assert.equal(iframes(fixture.render({ src: "/x", title: "t", reloadKey: 1 }))[0].key, first);
  assert.notEqual(iframes(fixture.render({ src: "/x", title: "t", reloadKey: 2 }))[0].key, first);
});

test("reload button remounts the iframe", () => {
  const fixture = componentFixture(FILE, { modules });
  const props = { src: "/x", title: "t" };
  const before = iframes(fixture.render(props))[0].key;
  reloadButton(fixture.render(props)).props.onClick();
  const after = iframes(fixture.render(props))[0].key;
  assert.notEqual(after, before);
});
