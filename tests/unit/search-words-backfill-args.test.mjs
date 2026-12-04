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
