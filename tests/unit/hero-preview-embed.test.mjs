// Hero preview embed (src/app/admin/preview/hero): origin-checked message protocol and the bare admin shell.
import assert from "node:assert/strict";
import { test } from "node:test";
import { componentFixture, nodes, nodeText } from "../helpers/component-fixture.mjs";
import * as message from "../../src/app/admin/preview/hero/message.ts";
import { isHeroPreviewMessage, HERO_PREVIEW_TYPE, HERO_PREVIEW_READY_TYPE } from "../../src/app/admin/preview/hero/message.ts";

const ORIGIN = "https://admin.example.test";
const banner = { id: "b1", key: "b1", title: "Title", subtitle: "Sub", image: "/uploads/a.jpg", href: "/c/x", active: true, order: 1, mobileCrop: { x: 20, y: 30, zoom: 1.5 } };

test("message from another origin is ignored", () => {
  assert.equal(isHeroPreviewMessage({ type: "hero-preview", banner }, "https://evil.example.test", ORIGIN), false);
  assert.equal(isHeroPreviewMessage({ type: "hero-preview", banner }, "null", ORIGIN), false);
});

test("message from the same origin with a valid banner is accepted", () => {
  assert.equal(isHeroPreviewMessage({ type: "hero-preview", banner }, ORIGIN, ORIGIN), true);
  assert.equal(HERO_PREVIEW_TYPE, "hero-preview");
  assert.equal(HERO_PREVIEW_READY_TYPE, "hero-preview-ready");
});

test("message with wrong type or missing banner is ignored", () => {
  for (const data of [null, undefined, "hero-preview", 5, [], {}, { type: "other", banner }, { type: "hero-preview" }, { type: "hero-preview", banner: null }, { type: "hero-preview", banner: "x" }, { type: "hero-preview", banner: { ...banner, image: 4 } }, { type: "hero-preview", banner: { ...banner, title: undefined } }]) {
    assert.equal(isHeroPreviewMessage(data, ORIGIN, ORIGIN), false, JSON.stringify(data));
  }
});

test("AdminLayoutShell renders bare chrome for /admin/preview/hero", () => {
  const Sidebar = function AdminSidebar() {};
  const Header = function AdminHeader() {};
  const make = (pathname) => componentFixture("src/components/admin/AdminLayoutShell.tsx", {
    modules: { "next/navigation": { usePathname: () => pathname }, "@/components/admin/AdminSidebar": { AdminSidebar: Sidebar }, "@/components/admin/AdminHeader": { AdminHeader: Header }, "@/components/admin/AdminLanguageSwitch": { AdminLanguageSwitch: function Switch() {} }, "@/components/admin/sidebar-state": { useSidebarCollapsed: () => false } },
  });
  const user = { name: "A", email: "a@b.c", role: "admin", permissions: [] };
  const kid = { type: "section", props: { children: "embed" } };
  const bare = make("/admin/preview/hero").render({ children: kid, user });
  assert.ok(!nodes(bare).some((n) => n.type === Sidebar || n.type === Header), "no sidebar or header");
  assert.ok(nodes(bare).includes(kid));
  assert.match(bare.props.className, /bg-white/);
  assert.doesNotMatch(bare.props.className, /\bp-\d|\bpx-|\bpy-|lg:pl-/);
  const full = make("/admin/products").render({ children: kid, user });
  assert.ok(nodes(full).some((n) => n.type === Sidebar), "regular pages keep the sidebar");
});

function client() {
  const added = [];
  const posted = [];
  globalThis.window = { location: { origin: ORIGIN }, parent: { postMessage: (...args) => posted.push(args) }, addEventListener: (...args) => added.push(args), removeEventListener() {} };
  const HomeHero = function HomeHero() {};
  const fixture = componentFixture("src/app/admin/preview/hero/HeroPreviewClient.tsx", {
    modules: { "next-intl": { NextIntlClientProvider: function Provider() {}, useTranslations: () => (key) => ({ "hero.waiting": "Waiting for banner…" })[key] ?? key }, "@/components/home/HomeHero": { HomeHero }, "./message": message, "../../../../../messages/en.json": { __esModule: true, default: { HomeHero: {} } } },
  });
  return { fixture, added, posted, HomeHero };
}

test("embed waits for a banner, announces itself to the parent and renders accepted banners only", () => {
  const { fixture, added, posted, HomeHero } = client();
  const tree = fixture.render({});
  assert.match(nodeText(tree), /Waiting for banner/);
  assert.ok(!nodes(tree).some((n) => n.type === HomeHero));
  for (const effect of fixture.effects) effect();
  assert.deepEqual(posted, [[{ type: "hero-preview-ready" }, ORIGIN]]);
  const listener = added.find(([type]) => type === "message")[1];
  listener({ origin: "https://evil.example.test", data: { type: "hero-preview", banner } });
  assert.match(nodeText(fixture.render({})), /Waiting for banner/);
  listener({ origin: ORIGIN, data: { type: "hero-preview", banner } });
  const shown = fixture.render({});
  const hero = nodes(shown).find((n) => n.type === HomeHero);
  assert.ok(hero);
  assert.equal(hero.props.banners[0].mobileCrop.x, 20);
  assert.equal(hero.props.banners[0].active, true);
});
