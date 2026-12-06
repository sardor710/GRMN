// Owner 2026-12-06 (plan docs/plans/2026-12-06-preorder-eta-clients-categories-xl.md, M1): staff type a pre-order
// ETA as DD.MM.YY; customers see the weeks until it as a range "N–N+2 weeks".
import assert from "node:assert/strict";
import test from "node:test";
import { almatyToday, formatEta, parseEtaInput, preorderAdminText, weeksUntil } from "../../src/lib/preorder-eta.ts";

const TODAY = "2026-12-06";

test("eta: parses DD.MM.YY and DD.MM.YYYY", () => {
  assert.deepEqual(parseEtaInput("10.08.27", TODAY), { ok: true, iso: "2027-08-10" });
  assert.deepEqual(parseEtaInput("10.08.2027", TODAY), { ok: true, iso: "2027-08-10" });
  assert.deepEqual(parseEtaInput(" 1/2/27 ", TODAY), { ok: true, iso: "2027-02-01" });
  assert.deepEqual(parseEtaInput("25-08-27", TODAY), { ok: true, iso: "2027-08-25" });
});

test("eta: refuses impossible, past and malformed dates", () => {
  assert.deepEqual(parseEtaInput("31.02.27", TODAY), { ok: false, error: "invalid" });
  assert.deepEqual(parseEtaInput("05.12.26", TODAY), { ok: false, error: "past" });
  assert.deepEqual(parseEtaInput("06.12.26", TODAY), { ok: false, error: "past" });
  assert.deepEqual(parseEtaInput("abc", TODAY), { ok: false, error: "format" });
  assert.deepEqual(parseEtaInput("", TODAY), { ok: false, error: "format" });
  assert.deepEqual(parseEtaInput("10.13.27", TODAY), { ok: false, error: "invalid" });
});

test("eta: week range counted from today", () => {
  assert.deepEqual(weeksUntil("2027-01-31", TODAY), { from: 8, to: 10 });
  assert.deepEqual(weeksUntil("2026-12-07", TODAY), { from: 1, to: 3 });
  assert.deepEqual(weeksUntil("2026-12-20", TODAY), { from: 2, to: 4 });
  assert.equal(weeksUntil("2026-12-06", TODAY), null);
  assert.equal(weeksUntil("2026-11-01", TODAY), null);
  assert.equal(weeksUntil("not-a-date", TODAY), null);
});

test("eta: formats ISO as DD.MM.YY", () => {
  assert.equal(formatEta("2027-08-10"), "10.08.27");
});

test("eta: today is the Almaty calendar date", () => {
  // 2026-12-06 20:30 UTC is already 2026-12-07 in Almaty (UTC+5).
  assert.equal(almatyToday(new Date("2026-12-06T20:30:00Z")), "2026-12-07");
  assert.equal(almatyToday(new Date("2026-12-06T10:00:00Z")), "2026-12-06");
});

test("eta: admin label", () => {
  assert.equal(preorderAdminText("2027-01-31", TODAY), "Pre-order · ETA 31.01.27 (8–10 weeks)");
  assert.equal(preorderAdminText("2026-12-01", TODAY), "Pre-order · ETA 01.12.26 (due now)");
  assert.equal(preorderAdminText(null, TODAY), "Pre-order · no ETA");
});
