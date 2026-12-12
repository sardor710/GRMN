// Review fix (appsec HIGH-1, code review #2): a draft preview URL carries a secret token, so Google tags must never
// load on it, and neither the tags nor the traffic beacon may fire inside the admin's phone-frame iframe.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isPreviewPath, trackingSuppressed } from "../../src/lib/preview-path.ts";

test("isPreviewPath matches /preview/ with or without a locale prefix and nothing else", () => {
  for (const path of ["/preview/abc", "/en/preview/abc", "/ru/preview/abc", "/kz/preview/abc"]) assert.equal(isPreviewPath(path), true, path);
  for (const path of ["/", "/en", "/en/p/90000023", "/en/blog/preview-test", "/en/c/previews", "/previewer/x", null, undefined]) assert.equal(isPreviewPath(path), false, String(path));
});

test("trackingSuppressed is true on a preview path or inside a frame", () => {
  assert.equal(trackingSuppressed("/en/preview/abc", false), true);
  assert.equal(trackingSuppressed("/en/p/1", true), true);
  assert.equal(trackingSuppressed("/en/p/1", false), false);
});

test("Analytics loads no Google tag until the effect has decided; the beacon tracker uses the same rule", () => {
  const analytics = readFileSync("src/components/analytics/Analytics.tsx", "utf8");
  assert.match(analytics, /trackingSuppressed\(/);
  assert.match(analytics, /usePathname/);
  assert.match(analytics, /useSyncExternalStore\(subscribeNothing, isFramed, \(\) => true\)/, "server and hydration render nothing, so a framed or preview page never starts the tags");
  const tracker = readFileSync("src/components/traffic/PageViewTracker.tsx", "utf8");
  assert.match(tracker, /trackingSuppressed\(/);
  assert.doesNotMatch(tracker, /const PREVIEW_PATH/, "one shared definition");
});
