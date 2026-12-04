// Smart search M2: flags of scripts/ops/backfill-search-words.mjs (dry run by default; --apply writes).
import assert from "node:assert/strict";
import { test } from "node:test";

const load = () => import("../../src/server/search/backfill-words.ts");

test("backfill flags: dry run by default, --apply, --limit N, --only-empty; anything else is refused", async () => {
  const { parseBackfillArgs } = await load();
  assert.deepEqual(parseBackfillArgs([]), { apply: false, limit: undefined });
  assert.deepEqual(parseBackfillArgs(["--dry-run", "--limit", "3"]), { apply: false, limit: 3 });
  assert.deepEqual(parseBackfillArgs(["--apply", "--limit=10", "--only-empty"]), { apply: true, limit: 10 });
  for (const bad of [["--apply", "--dry-run"], ["--limit"], ["--limit", "0"], ["--limit", "x"], ["--only-empty=false"], ["--no-only-empty"], ["--force"]])
    assert.throws(() => parseBackfillArgs(bad), Error, bad.join(" "));
});

test("I1: a row whose UPDATE fails is counted as failed and the run goes on", async () => {
  const { backfillSearchWords } = await load();
  const rows = [
    { id: "1", public_key: "p1", name: "Bad", family: null, categories: [], options: [] },
    { id: "2", public_key: "p2", name: "Good", family: null, categories: [], options: [] },
  ];
  const updates = [];
  const pool = {
    async query(sql, params) {
      if (sql.startsWith("SELECT")) return { rows, rowCount: rows.length };
      updates.push(params[1]);
      if (params[1] === "1") throw new Error("unsupported Unicode escape sequence");
      return { rows: [], rowCount: 1 };
    },
  };
  const chat = async () => JSON.stringify({ en: ["fenix"], ru: [], kk: [] });
  const lines = [];
  const summary = await backfillSearchWords({ pool, chat, apply: true, sleep: async () => {}, log: (line) => lines.push(line) });
  assert.deepEqual(updates, ["1", "2"]);
  assert.equal(summary.written, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.errors[0].name, "Bad");
  assert.match(summary.errors[0].message, /Unicode/);
  assert.ok(lines.some((line) => line.startsWith("FAIL Bad")));
});
