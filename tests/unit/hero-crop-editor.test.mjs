// Hero mobile crop editor (src/components/admin/homepage): pure crop math plus the live phone-preview wiring.
import assert from "node:assert/strict";
import { test } from "node:test";
import { componentFixture, nodes, nodeText } from "../helpers/component-fixture.mjs";
import * as heroCrop from "../../src/components/admin/homepage/hero-crop.ts";
import { pointerToCrop, nudge, clampZoom } from "../../src/components/admin/homepage/hero-crop.ts";

const FILE = "src/components/admin/homepage/HeroCropEditor.tsx";
const ORIGIN = "https://admin.example.test";
const banner = { id: "b1", key: "b1", title: "T", subtitle: "S", image: "/uploads/a.jpg", href: "/", active: true, order: 1 };
const Frame = function MobilePreviewFrame() {};

function setup(props) {
  const posted = [];
  const listeners = [];
  globalThis.window = { location: { origin: ORIGIN }, addEventListener: (...a) => listeners.push(a), removeEventListener() {} };
  const iframe = { contentWindow: { postMessage: (...a) => posted.push(a) } };
  const captured = [];
  const wrapper = { querySelector: (sel) => (sel === "iframe" ? iframe : null), addEventListener: (...a) => captured.push(a), removeEventListener() {} };
  const changes = [];
  const fixture = componentFixture(FILE, { modules: { "@/components/admin/preview/MobilePreviewFrame": { MobilePreviewFrame: Frame }, "./hero-crop": heroCrop } });
  const full = { banner, ...props, onChange: (v) => changes.push(v) };
  const tree = fixture.render(full);
  const wrap = nodes(tree).find((n) => n.props && "ref" in n.props);
  if (wrap) wrap.props.ref.current = wrapper;
  for (const effect of fixture.effects) effect();
  return { tree, fixture, posted, listeners, captured, changes, iframe };
}

test("drag to 25%/60% emits x 25 y 60", () => {
  assert.deepEqual(pointerToCrop({ left: 100, top: 50, width: 200, height: 100 }, 150, 110), { x: 25, y: 60 });
  assert.deepEqual(pointerToCrop({ left: 0, top: 0, width: 300, height: 100 }, 100, 33.333), { x: 33.33, y: 33.33 });
  assert.deepEqual(pointerToCrop({ left: 0, top: 0, width: 100, height: 100 }, -20, 500), { x: 0, y: 100 });
});

test("arrow key moves 1% and shift+arrow 10%", () => {
  const c = { x: 50, y: 50, zoom: 1.2 };
  assert.deepEqual(nudge(c, "ArrowRight", false), { x: 51, y: 50, zoom: 1.2 });
  assert.deepEqual(nudge(c, "ArrowLeft", true), { x: 40, y: 50, zoom: 1.2 });
  assert.deepEqual(nudge(c, "ArrowUp", false), { x: 50, y: 49, zoom: 1.2 });
  assert.deepEqual(nudge(c, "ArrowDown", true), { x: 50, y: 60, zoom: 1.2 });
  assert.equal(nudge({ x: 99.5, y: 0, zoom: 1 }, "ArrowRight", true).x, 100);
  assert.equal(nudge({ x: 0, y: 0, zoom: 1 }, "ArrowUp", true).y, 0);
  assert.deepEqual(nudge(c, "a", false), c);
});

test("zoom clamps to 0.5-3", () => {
  assert.equal(clampZoom(0.1), 0.5);
  assert.equal(clampZoom(7), 3);
  assert.equal(clampZoom(1.234), 1.23);
  assert.equal(clampZoom(Number.NaN), 1);
});

test("Reset emits undefined", () => {
  const { tree, changes } = setup({ banner: { ...banner, mobileCrop: { x: 10, y: 10, zoom: 2 } } });
  const reset = nodes(tree).find((n) => n.type === "button" && /Reset/.test(nodeText(n)));
  assert.ok(reset);
  reset.props.onClick();
  assert.deepEqual(changes, [undefined]);
});

test("zoom slider is 0.5-3 step 0.05, shows the value and emits clamped crops", () => {
  const { tree, changes } = setup({ banner: { ...banner, mobileCrop: { x: 10, y: 20, zoom: 2 } } });
  const slider = nodes(tree).find((n) => n.type === "input" && n.props.type === "range");
  assert.equal(slider.props.min, 0.5);
  assert.equal(slider.props.max, 3);
  assert.equal(slider.props.step, 0.05);
  assert.match(nodeText(tree), /2(\.00)?x|2\.0/);
  slider.props.onChange({ target: { value: "9" } });
  assert.deepEqual(changes, [{ x: 10, y: 20, zoom: 3 }]);
});

test("seeded /homepage/hero/ image hides the controls", () => {
  for (const image of ["/homepage/hero/fenix-1-D.jpg", ""]) {
    const tree = setup({ banner: { ...banner, image } }).tree;
    assert.match(nodeText(tree), /Built-in slides use their own mobile image; the crop applies to uploaded images\./);
    assert.ok(!nodes(tree).some((n) => n.type === "input" && n.props.type === "range"));
    assert.ok(!nodes(tree).some((n) => n.type === Frame));
  }
});

test("changing the crop posts a hero-preview message to the iframe window", () => {
  const crop = { x: 25, y: 60, zoom: 1.5 };
  const { posted } = setup({ banner: { ...banner, mobileCrop: crop } });
  assert.equal(posted.length, 1);
  assert.deepEqual(posted[0][0], { type: "hero-preview", banner: { ...banner, mobileCrop: crop } });
});

test("origin is passed as targetOrigin", () => {
  const { posted } = setup({});
  assert.equal(posted[0][1], ORIGIN);
});

test("also posts on iframe load and when the embed announces it is ready", () => {
  const { posted, listeners, captured } = setup({});
  posted.length = 0;
  captured.find(([type]) => type === "load")[1]();
  assert.equal(posted.length, 1);
  const onMessage = listeners.find(([type]) => type === "message")[1];
  onMessage({ origin: "https://evil.example.test", data: { type: "hero-preview-ready" } });
  assert.equal(posted.length, 1);
  onMessage({ origin: ORIGIN, data: { type: "hero-preview-ready" } });
  assert.equal(posted.length, 2);
});

test("the preview frame points at the embed route", () => {
  const { tree } = setup({});
  assert.equal(nodes(tree).find((n) => n.type === Frame).props.src, "/admin/preview/hero");
});
