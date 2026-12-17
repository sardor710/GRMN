// Smart search M4: the header predictions dropdown.
// - The suggestions client (debounce, abort, stale-response guard, LRU) is a plain module driven with fake timers:
//   the component fixture runs no timers and keeps no refs, so the hook itself is a thin wrapper around this client.
// - The panel renders through the component fixture with a stubbed SearchResponse (ru locale for ₸ and /ru links).
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture, nodes, nodeText } from "../helpers/component-fixture.mjs";
import * as helpers from "../../src/components/search/search-helpers.ts";
import * as money from "../../src/lib/money.ts";
import { localizeHref } from "../../src/i18n/routing.js";

const { createSuggestionsClient, LruCache, splitHighlight, moveActive, searchPageHref, suggestionsUrl } = helpers;

function fakeTimers() {
  let now = 0, id = 0;
  const timers = new Map();
  return {
    setTimer(fn, ms) { const key = ++id; timers.set(key, { fn, at: now + ms }); return key; },
    clearTimer(key) { timers.delete(key); },
    advance(ms) {
      now += ms;
      for (const [key, timer] of [...timers]) if (timer.at <= now) { timers.delete(key); timer.fn(); }
    },
  };
}

const response = (query, hits = []) => ({ query, hits, completions: [], categories: [] });

function deferredFetch() {
  const calls = [];
  const fetch = (url, init) => new Promise((resolve, reject) => {
    calls.push({ url, init, resolve: body => resolve({ ok: true, status: 200, json: async () => body }), fail: status => resolve({ ok: false, status, json: async () => ({ error: "x" }) }), reject });
  });
  return { calls, fetch };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test("typing f, fe, fen quickly sends one request, for fen, after the 120 ms debounce", async () => {
  const timers = fakeTimers(), { calls, fetch } = deferredFetch(), states = [];
  const client = createSuggestionsClient({ fetch, ...timers, cache: new LruCache(30), onState: s => states.push(s) });
  client.update("f", "en"); timers.advance(50);
  client.update("fe", "en"); timers.advance(50);
  client.update("fen", "en"); timers.advance(119);
  assert.equal(calls.length, 0, "still inside the debounce window");
  timers.advance(1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/search?q=fen&lang=en&limit=6");
  calls[0].resolve(response("fen"));
  await flush();
  assert.equal(states.at(-1).data.query, "fen");
  assert.equal(states.at(-1).loading, false);
});

test("an earlier response arriving late is ignored and its request is aborted", async () => {
  const timers = fakeTimers(), { calls, fetch } = deferredFetch(), states = [];
  const client = createSuggestionsClient({ fetch, ...timers, cache: new LruCache(30), onState: s => states.push(s) });
  client.update("fe", "en"); timers.advance(120);
  client.update("fen", "en"); timers.advance(120);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.signal.aborted, true, "the previous request is cancelled");
  calls[1].resolve(response("fen"));
  await flush();
  calls[0].resolve(response("fe")); // a stub that ignores the abort signal still must not win
  await flush();
  assert.equal(states.at(-1).data.query, "fen");
});

test("the raw query is sent untrimmed; an empty query sends nothing and clears the data", async () => {
  const timers = fakeTimers(), { calls, fetch } = deferredFetch(), states = [];
  const client = createSuggestionsClient({ fetch, ...timers, cache: new LruCache(30), onState: s => states.push(s) });
  client.update("fenix ", "ru"); timers.advance(120);
  assert.equal(calls[0].url, "/api/search?q=fenix%20&lang=ru&limit=6");
  client.update("   ", "ru"); timers.advance(500);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.signal.aborted, true);
  assert.deepEqual(states.at(-1), { data: null, loading: false });
});

test("errors (429, 503 warming, network) keep the previous results only for the same query; other data is cleared", async () => {
  const timers = fakeTimers(), { calls, fetch } = deferredFetch(), states = [];
  const client = createSuggestionsClient({ fetch, ...timers, cache: new LruCache(30), onState: s => states.push(s) });
  client.update("fe", "en"); timers.advance(120); calls[0].resolve(response("fe")); await flush();
  client.update("fen", "en");
  assert.equal(states.at(-1).data.query, "fe", "while loading the previous results stay");
  assert.equal(states.at(-1).loading, true);
  timers.advance(120); calls[1].fail(503); await flush();
  assert.deepEqual(states.at(-1), { data: null, loading: false }, "fe rows are not shown under a failed fen");
  client.update("fen", "en"); timers.advance(120); calls[2].resolve(response("fen")); await flush();
  client.update("fen ", "en"); timers.advance(120); calls[3].reject(new TypeError("network")); await flush();
  assert.equal(states.at(-1).data.query, "fen", "same trimmed query: the results stay");
  client.update("forerunner", "en"); timers.advance(120); calls[4].fail(429); await flush();
  assert.equal(states.at(-1).data, null);
  // the failed queries are not cached: asking again re-fetches
  client.update("forerunner", "en"); timers.advance(120);
  assert.equal(calls.length, 6);
});

test("cached answers expire after 60 s", async () => {
  let now = 1_000_000;
  const cache = new LruCache(30, { ttlMs: 60_000, now: () => now });
  cache.set("a", 1);
  now += 59_999;
  assert.equal(cache.get("a"), 1);
  now += 2;
  assert.equal(cache.get("a"), undefined, "older than 60 s");
  const timers = fakeTimers(), { calls, fetch } = deferredFetch(), states = [];
  const client = createSuggestionsClient({ fetch, ...timers, cache: new LruCache(30, { now: () => now }), onState: s => states.push(s) });
  client.update("fe", "en"); timers.advance(120); calls[0].resolve(response("fe")); await flush();
  client.update("fen", "en"); client.update("fe", "en");
  assert.equal(calls.length, 1, "fresh: served from the cache");
  now += 60_001;
  client.update("fen", "en"); client.update("fe", "en"); timers.advance(120);
  assert.equal(calls.length, 2, "the default TTL is 60 s: fetched again");
});

test("answered queries come from the LRU without a request; a cached hit also cancels the pending request", async () => {
  const timers = fakeTimers(), { calls, fetch } = deferredFetch(), states = [];
  const client = createSuggestionsClient({ fetch, ...timers, cache: new LruCache(30), onState: s => states.push(s) });
  client.update("fe", "en"); timers.advance(120); calls[0].resolve(response("fe")); await flush();
  client.update("fen", "en"); timers.advance(120);
  client.update("fe", "en");
  assert.equal(states.at(-1).data.query, "fe", "served at once from the cache");
  assert.equal(calls[1].init.signal.aborted, true);
  calls[1].resolve(response("fen")); await flush();
  assert.equal(states.at(-1).data.query, "fe", "the late fen answer does not overwrite the cached fe");
  client.update("fe", "ru"); timers.advance(120);
  assert.equal(calls.length, 3, "the cache is keyed by locale too");
});

test("the LRU keeps the last N entries and refreshes recency on read", () => {
  const cache = new LruCache(2);
  cache.set("a", 1); cache.set("b", 2);
  assert.equal(cache.get("a"), 1);
  cache.set("c", 3);
  assert.equal(cache.get("b"), undefined, "b was least recently used");
  assert.equal(cache.get("a"), 1);
  assert.equal(cache.get("c"), 3);
});

test("highlight splitting bolds the typed text even across diacritics and case", () => {
  assert.deepEqual(splitHighlight("fēnix 9 Pro", "fenix"), [{ text: "fēnix", match: true }, { text: " 9 Pro", match: false }]);
  assert.deepEqual(splitHighlight("Forerunner 970", "RUNNER "), [{ text: "Fore", match: false }, { text: "runner", match: true }, { text: " 970", match: false }]);
  assert.deepEqual(splitHighlight("Феникс 8", "фен"), [{ text: "Фен", match: true }, { text: "икс 8", match: false }]);
  assert.deepEqual(splitHighlight("Venu 4", "zzz"), [{ text: "Venu 4", match: false }]);
  assert.deepEqual(splitHighlight("Venu 4", "  "), [{ text: "Venu 4", match: false }]);
});

test("active index wraps through the combined list and -1 means none", () => {
  assert.equal(moveActive(-1, 3, 1), 0);
  assert.equal(moveActive(0, 3, 1), 1);
  assert.equal(moveActive(2, 3, 1), 0);
  assert.equal(moveActive(-1, 3, -1), 2);
  assert.equal(moveActive(0, 3, -1), 2);
  assert.equal(moveActive(-1, 0, 1), -1);
});

test("search page and API urls encode the raw query", () => {
  assert.equal(searchPageHref("fēnix 9 & pro"), "/search?q=f%C4%93nix%209%20%26%20pro");
  assert.equal(suggestionsUrl("a b", "kk"), "/api/search?q=a%20b&lang=kk&limit=6");
  assert.equal(suggestionsUrl("a b", "kk", 48), "/api/search?q=a%20b&lang=kk&limit=48");
});

test("live results page: the client asks for 48 products, and its cache never answers a 6-product query", async () => {
  const timers = fakeTimers(), { calls, fetch } = deferredFetch(), cache = new LruCache(30);
  const header = createSuggestionsClient({ fetch, ...timers, cache, onState: () => {} });
  header.update("fenix", "en"); timers.advance(120);
  calls[0].resolve(response("fenix")); await flush();
  const page = createSuggestionsClient({ fetch, ...timers, cache, onState: () => {}, limit: 48, delay: 150 });
  page.update("fenix", "en"); timers.advance(149);
  assert.equal(calls.length, 1, "inside the 150 ms debounce");
  timers.advance(1);
  assert.equal(calls.length, 2, "the 6-product answer is not reused for the results page");
  assert.equal(calls[1].url, "/api/search?q=fenix&lang=en&limit=48");
});

// ---------- panel ----------

const panelFile = new URL("../../src/components/search/SearchPanel.tsx", import.meta.url);
const HITS = [
  { productCode: "1001", sku: null, name: "fēnix 9 Pro", image: "/img/a.jpg", amountMinor: 50000000, compareAtMinor: 60000000, available: true, kind: "device" },
  { productCode: "1002", sku: "010-02905-01", name: "fēnix 8", image: null, amountMinor: 40000000, compareAtMinor: null, available: false, kind: "device" },
  { productCode: "1003", sku: null, name: "fēnix 7", image: null, amountMinor: 30000000, compareAtMinor: null, available: true, kind: "device" },
];

function mountPanel(data, { locale = "ru", query = "fen" } = {}) {
  const pushes = [], closes = [], queries = [], holder = { data };
  const fixture = componentFixture(panelFile, {
    modules: {
      "./useSearchSuggestions": { useSearchSuggestions: () => ({ data: holder.data, loading: false }) },
      "./search-helpers": helpers,
      "@/lib/money": money,
      "@/i18n/useAppLocale": { useAppLocale: () => locale },
      "@/i18n/useLocalizeHref": { useLocalizeHref: () => href => localizeHref(href, locale) },
      "next/navigation": { useRouter: () => ({ push: href => pushes.push(href) }) },
      "next/link": { __esModule: true, default: "a" },
    },
  });
  const props = { query, onQueryChange: q => queries.push(q), onClose: () => closes.push(true), inputRef: { current: null } };
  return { fixture, props, pushes, closes, queries, holder, render: () => fixture.render(props) };
}

const key = (name, { composing = false, keyCode = 0 } = {}) => ({ key: name, keyCode, nativeEvent: { isComposing: composing }, preventDefault() {} });
const input = tree => nodes(tree).find(node => node.type === "input");

test("↓↓ Enter opens hit[1] on ru: /ru/p/<code>/<sku>", () => {
  const panel = mountPanel(response("fen", HITS));
  let tree = panel.render();
  assert.equal(input(tree).props.role, "combobox");
  input(tree).props.onKeyDown(key("ArrowDown")); tree = panel.render();
  input(tree).props.onKeyDown(key("ArrowDown")); tree = panel.render();
  const active = input(tree).props["aria-activedescendant"];
  assert.ok(active, "aria-activedescendant points at the active option");
  const option = nodes(tree).find(node => node.props?.id === active);
  assert.equal(option.props.role, "option");
  assert.equal(option.props["aria-selected"], true);
  input(tree).props.onKeyDown(key("Enter"));
  assert.deepEqual(panel.pushes, ["/ru/p/1002/010-02905-01"]);
  assert.equal(panel.closes.length, 1);
});

test("prices are ₸ via formatKzt, compare-at is shown, out of stock is labelled, never $", () => {
  const panel = mountPanel(response("fen", HITS));
  const tree = panel.render(), text = nodeText(tree);
  assert.match(text, /500\s000,00\s₸/);
  assert.match(text, /600\s000,00\s₸/);
  assert.doesNotMatch(text, /\$/);
  assert.ok(nodes(tree).some(node => node.type === "s" || node.type === "del"), "compare-at price is struck through");
  assert.match(text, /Out of stock/);
  const links = nodes(tree).filter(node => node.type === "a").map(node => node.props.href);
  assert.ok(links.includes("/ru/p/1001"));
  assert.ok(links.includes("/ru/search?q=fen"), "see-all link goes to the results page");
});

test("completions and categories come first in the combined list; Enter with nothing active opens the results page", () => {
  const data = { query: "fen", hits: HITS, completions: ["fēnix 9 Pro", "fēnix 8"], categories: [{ slug: "wearables-smartwatches", name: "Смарт-часы" }] };
  const panel = mountPanel(data);
  let tree = panel.render();
  const options = nodes(tree).filter(node => node.props?.role === "option");
  assert.equal(options.length, 2 + 1 + 3 + 1, "completions, categories, products, see-all");
  assert.ok(nodes(tree).some(node => node.type === "strong" && nodeText(node) === "fēn"), "matched text is bolded");
  input(tree).props.onKeyDown(key("Enter"));
  assert.deepEqual(panel.pushes, ["/ru/search?q=fen"]);
  input(tree).props.onKeyDown(key("ArrowDown")); tree = panel.render();
  input(tree).props.onKeyDown(key("Enter"));
  assert.deepEqual(panel.queries, ["fēnix 9 Pro"], "a completion fills the query");
  assert.equal(panel.pushes.at(-1), "/ru/search?q=f%C4%93nix%209%20Pro", "and opens the results page");
  tree = panel.render(); // choosing resets the active option, so the category is three steps down
  for (let i = 0; i < 3; i += 1) { input(tree).props.onKeyDown(key("ArrowDown")); tree = panel.render(); }
  input(tree).props.onKeyDown(key("Enter"));
  assert.equal(panel.pushes.at(-1), "/ru/c/wearables-smartwatches");
  tree = panel.render();
  input(tree).props.onKeyDown(key("ArrowUp")); tree = panel.render();
  input(tree).props.onKeyDown(key("Enter"));
  assert.equal(panel.pushes.at(-1), "/ru/search?q=fen", "↑ from none wraps to see-all");
});

test("no results shows the noResults text and a link to the results page; kk links use /kz", () => {
  const panel = mountPanel(response("zzz"), { locale: "kk", query: "zzz " });
  const tree = panel.render(), text = nodeText(tree);
  assert.match(text, /No products found/);
  assert.ok(nodes(tree).some(node => node.type === "a" && node.props.href === "/kz/search?q=zzz"));
});

test("an empty query shows no dropdown body", () => {
  const panel = mountPanel(null, { query: "  " });
  const tree = panel.render();
  assert.equal(nodes(tree).filter(node => node.props?.role === "listbox").length, 0);
  assert.doesNotMatch(nodeText(tree), /No products found/);
});

test("an active option does not carry over to a new result set; dropdown links do not prefetch", () => {
  const panel = mountPanel(response("fen", HITS));
  let tree = panel.render();
  assert.ok(nodes(tree).filter(node => node.props?.role === "option").every(node => node.props.prefetch === false));
  input(tree).props.onKeyDown(key("ArrowDown")); tree = panel.render();
  assert.ok(input(tree).props["aria-activedescendant"]);
  panel.holder.data = response("feni", [HITS[2], HITS[0]]);
  tree = panel.render();
  assert.equal(input(tree).props["aria-activedescendant"], undefined, "new results start with nothing active");
  input(tree).props.onKeyDown(key("Enter"));
  assert.deepEqual(panel.pushes, ["/ru/search?q=fen"]);
});

test("keys during IME composition (isComposing or keyCode 229) neither navigate nor move the active option", () => {
  const panel = mountPanel(response("fen", HITS));
  let tree = panel.render();
  let prevented = false;
  const composing = { ...key("Enter", { composing: true }), preventDefault() { prevented = true; } };
  input(tree).props.onKeyDown(composing);
  input(tree).props.onKeyDown(key("Enter", { keyCode: 229 }));
  input(tree).props.onKeyDown(key("ArrowDown", { composing: true })); tree = panel.render();
  input(tree).props.onKeyDown(key("ArrowDown", { keyCode: 229 })); tree = panel.render();
  assert.deepEqual(panel.pushes, [], "a composition-committing Enter does not open the results page");
  assert.equal(prevented, false, "the IME keeps its default handling");
  assert.equal(input(tree).props["aria-activedescendant"], undefined, "arrows stay with the IME candidate list");
  input(tree).props.onKeyDown(key("ArrowDown")); tree = panel.render();
  input(tree).props.onKeyDown(key("Enter"));
  assert.deepEqual(panel.pushes, ["/ru/p/1001"], "after composition the keys work again");
});

test("aria-controls points at the listbox only while it is shown", () => {
  assert.equal(input(mountPanel(response("fen", HITS)).render()).props["aria-controls"], "home-search-listbox");
  assert.equal(input(mountPanel(response("zzz"), { query: "zzz" }).render()).props["aria-controls"], undefined);
  assert.equal(input(mountPanel(null, { query: "  " }).render()).props["aria-controls"], undefined);
});

test("Escape while an IME composes does not close the header search", async () => {
  const fs = await import("node:fs");
  const header = fs.readFileSync(new URL("../../src/components/home/HomeHeader.tsx", import.meta.url), "utf8");
  const handler = /const onKey = \(event: KeyboardEvent\) => \{([\s\S]*?)\n {4}\};/.exec(header);
  assert.ok(handler, "the document keydown handler");
  assert.match(handler[1], /isComposing/);
  assert.match(handler[1], /229/);
});

test("staging S3: dropdown prices use the card's formatter for the same locale (kk 324 995,00 ₸; en/ru unchanged)", () => {
  const N = " ";
  const hit = { productCode: "2001", sku: null, name: "fēnix 8", image: null, amountMinor: 32499500, compareAtMinor: 37499500, available: true, kind: "device" };
  const expected = { kk: [`324${N}995,00${N}₸`, `374${N}995,00${N}₸`], ru: [`324${N}995,00${N}₸`, `374${N}995,00${N}₸`], en: [`KZT${N}324,995.00`, `KZT${N}374,995.00`] };
  for (const [locale, [price, was]] of Object.entries(expected)) {
    const text = nodeText(mountPanel(response("fen", [hit]), { locale }).render());
    assert.ok(text.includes(price), `${locale}: ${text}`);
    assert.ok(text.includes(was), `${locale} compare-at`);
    assert.equal(price, money.formatKzt({ minor: hit.amountMinor }, locale), "same string as Price/ProductCard");
  }
});

// Item 5 (repeat search): the results view keeps its text in state seeded once from the server prop, so a header search
// that only changes ?q= must re-seed it. `syncQueryWithUrl` decides when.
test("syncQueryWithUrl: a header search (?q= changes to a text the box does not hold) replaces the box text, in every locale", () => {
  for (const locale of ["en", "ru", "kk"]) {
    const href = localizeHref(helpers.searchPageHref("fenix"), locale);
    const q = new URL(href, "https://x.test").searchParams.get("q");
    const next = helpers.syncQueryWithUrl({ seenUrl: "03014", query: "03014", touched: true }, helpers.readUrlQuery(q));
    assert.deepEqual(next, { seenUrl: "fenix", query: "fenix", touched: false }, locale);
  }
  const cyr = helpers.syncQueryWithUrl({ seenUrl: "fenix", query: "fenix", touched: false }, helpers.readUrlQuery("фенікс 8"));
  assert.deepEqual(cyr, { seenUrl: "фенікс 8", query: "фенікс 8", touched: false });
});

test("syncQueryWithUrl: the page's own ?q= update (replaceState after typing) and an unchanged URL keep the typed text", () => {
  const typing = { seenUrl: "fen", query: "fenix 8", touched: true };
  assert.equal(helpers.syncQueryWithUrl(typing, "fen"), typing);
  assert.deepEqual(helpers.syncQueryWithUrl(typing, "fenix 8"), { seenUrl: "fenix 8", query: "fenix 8", touched: true });
  // a trailing space the user typed is not a different query
  assert.deepEqual(helpers.syncQueryWithUrl({ seenUrl: "fen", query: "fenix ", touched: true }, "fenix"), { seenUrl: "fenix", query: "fenix ", touched: true });
});

test("syncQueryWithUrl: searching again for the term the page started with still resets the box", () => {
  // started on ?q=orig, user typed abc (URL became abc), header search for orig
  assert.deepEqual(helpers.syncQueryWithUrl({ seenUrl: "abc", query: "abc", touched: true }, "orig"), { seenUrl: "orig", query: "orig", touched: false });
});

test("readUrlQuery: missing, blank, over-long and odd input", () => {
  assert.equal(helpers.readUrlQuery(null), "");
  assert.equal(helpers.readUrlQuery("  03014 "), "03014");
  assert.equal(helpers.readUrlQuery("x".repeat(300)).length, 100);
});

test("syncQueryWithUrl: the page's own late ?q= update after more typing keeps the typed text (review finding 2)", () => {
  // "abc" settled and was written to the address; the user typed "d" before the new ?q=abc reached the view.
  let state = { seenUrl: "", query: "", touched: false };
  for (const value of ["a", "ab", "abc", "abcd"]) state = helpers.typeQuery(state, value);
  const late = helpers.syncQueryWithUrl(state, "abc");
  assert.equal(late.query, "abcd");
  assert.equal(late.touched, true);
  // once the address catches up, the remembered texts are cleared, so a later header search for "abc" is a new search
  const caught = helpers.syncQueryWithUrl(late, "abcd");
  assert.deepEqual(caught, { seenUrl: "abcd", query: "abcd", touched: true });
  assert.deepEqual(helpers.syncQueryWithUrl(caught, "abc"), { seenUrl: "abc", query: "abc", touched: false });
});

test("typeQuery: caps the text and keeps the remembered list short", () => {
  let state = { seenUrl: "", query: "", touched: false };
  for (let i = 0; i < 50; i++) state = helpers.typeQuery(state, `q${i}`);
  assert.equal(state.pending.length, 20);
  assert.equal(helpers.typeQuery(state, "x".repeat(300)).query.length, 100);
});
