#!/usr/bin/env node
// Smart search M3 (plan 2026-12-04, T3.4 / acceptance A6): timing of GET /api/search against a running server.
// Sends 200 mixed queries (EN, RU/KK Cyrillic, mixed scripts, typos, partial typing, SKU-like, garbage) one after
// another and prints p50/p95/max of the server time (Server-Timing: search;dur=<ms>) and of the wall time.
// Target: server p95 < 50 ms. Exit code 1 when a request fails or the server p95 is over the target.
//
//   node scripts/perf/search-bench.mjs http://localhost:3000 [--client-ip 127.0.0.1] [--count 200]
//
// The server limits 120 requests per minute per trusted client address. Behind the TLS proxy (staging, production)
// the proxy overwrites x-grmn-client-ip, so all requests count as one client: on a 429 the script waits Retry-After
// and repeats the query; 429 responses are kept out of the timings and failures (a 200-query run takes ~1 minute).
// Against a server reached directly that trusts the header, it rotates synthetic TEST-NET-2 addresses
// (198.51.100.0/24) in the header; pass --client-ip to pin one address instead.

const args = process.argv.slice(2);
const base = args.find((a) => !a.startsWith("--"));
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
if (!base || !/^https?:\/\//.test(base)) {
  console.error("Usage: node scripts/perf/search-bench.mjs <base-url> [--client-ip <ip>] [--count <n>]");
  process.exit(2);
}
const count = Number(option("--count") ?? 200);
const pinnedIp = option("--client-ip");

const SEEDS = [
  ["fenix", "en"], ["fēnix 8", "en"], ["fenix 9 pro", "en"], ["FENIX9 PRO", "en"], ["fenix 9 pro 43mm amoled", "en"],
  ["forerunner 970", "en"], ["forrunner 970", "en"], ["fenx 8", "en"], ["edge 1050", "en"], ["venu 4", "en"],
  ["instinct 3 solar", "en"], ["quickfit 22", "en"], ["vivoactive", "en"], ["marq", "en"], ["inreach", "en"],
  ["smartwatch", "en"], ["bike computer", "en"], ["charging cable", "en"], ["010-02905-00", "en"], ["hrm", "en"],
  ["феникс", "ru"], ["феникс 9 про", "ru"], ["феникс 9 pro", "ru"], ["форераннер", "ru"], ["инстинкт", "ru"],
  ["венy 4", "ru"], ["часы для бега", "ru"], ["ремешок", "ru"], ["велокомпьютер", "ru"], ["эдж 1050", "ru"],
  ["сағат", "kk"], ["жүгіруге арналған", "kk"], ["феникс 8", "kk"], ["білезік", "kk"], ["fenix 9 про", "kk"],
  ["!!!", "en"], ["😀", "en"], ["'; drop table products; --", "en"], ["a", "en"], ["x".repeat(120), "en"],
];

/** Partial typing: every prefix of a few queries, as the header sends them while typing. */
function typingQueries() {
  const out = [];
  for (const [q, lang] of [["forerunner 970", "en"], ["феникс 9 про", "ru"], ["instinct 3", "en"], ["fenix 9 pro 47", "en"]]) {
    for (let i = 1; i <= q.length; i++) out.push([q.slice(0, i), lang]);
  }
  return out;
}

const pool = [...SEEDS, ...typingQueries()];
const queries = Array.from({ length: count }, (_, i) => pool[i % pool.length]);

const pct = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] : NaN);
const summary = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return { n: sorted.length, p50: pct(sorted, 0.5), p95: pct(sorted, 0.95), max: sorted.at(-1) ?? NaN };
};
const fmt = (s) => `n=${s.n} p50=${s.p50?.toFixed(1)} ms p95=${s.p95?.toFixed(1)} ms max=${s.max?.toFixed(1)} ms`;

const server = [], wall = [], failures = [];
let totalRateLimited = 0;
for (const [i, [q, lang]] of queries.entries()) {
  const url = new URL("/api/search", base);
  url.searchParams.set("q", q);
  url.searchParams.set("lang", lang);
  const headers = { "x-grmn-client-ip": pinnedIp ?? `198.51.100.${(i % 250) + 1}` };
  let rateLimited = 0;
  try {
    let res, started;
    for (;;) {
      started = performance.now();
      res = await fetch(url, { headers });
      await res.arrayBuffer();
      if (res.status !== 429 || rateLimited >= 5) break;
      rateLimited++;
      const wait = Math.min(61, Math.max(1, Number(res.headers.get("retry-after")) || 5));
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    }
    totalRateLimited += rateLimited;
    wall.push(performance.now() - started);
    const dur = /search;dur=([\d.]+)/.exec(res.headers.get("server-timing") ?? "");
    if (dur) server.push(Number(dur[1]));
    if (res.status !== 200) failures.push(`${res.status} ${JSON.stringify(q)}`);
  } catch (error) {
    failures.push(`${error instanceof Error ? error.message : String(error)} ${JSON.stringify(q)}`);
  }
}

const s = summary(server);
console.log(`search-bench ${base} (${queries.length} queries)`);
console.log(`server (Server-Timing): ${fmt(s)}`);
console.log(`wall (client):          ${fmt(summary(wall))}`);
if (totalRateLimited) console.log(`rate limited ${totalRateLimited} time(s); waited Retry-After and repeated (not timed)`);
if (failures.length) console.log(`failures (${failures.length}):\n  ${failures.slice(0, 20).join("\n  ")}`);
const ok = !failures.length && s.n > 0 && s.p95 < 50;
console.log(ok ? "PASS: server p95 < 50 ms" : "FAIL: see above (target: every request 200, server p95 < 50 ms)");
process.exit(ok ? 0 : 1);
