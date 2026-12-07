// Plan 2026-12-06: every literal admin translation key used in code exists in messages/admin/en (scripts/check-admin-i18n-keys.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("admin code uses only translation keys that exist in the English admin catalogs", () => {
  const run = spawnSync(process.execPath, [new URL("../../scripts/check-admin-i18n-keys.mjs", import.meta.url).pathname], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, / 0 missing/);
});
