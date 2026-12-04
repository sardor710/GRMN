// Plan 2026-12-01 (compare PDF) M4 hardening: renders take seconds of CPU, so they run one at a time with a short
// queue; past the queue the route answers 503 instead of stacking renders.
import test from "node:test";
import assert from "node:assert/strict";
import { createPdfGate } from "../../src/lib/compare/pdf/gate.ts";

const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

test("runs one job at a time, in order, and turns away jobs past the queue", async () => {
  const gate = createPdfGate({ concurrency: 1, queue: 2 });
  const order = [];
  const first = deferred();
  const a = gate.run(async () => { order.push("a:start"); await first.promise; order.push("a:end"); return "a"; });
  const b = gate.run(async () => { order.push("b"); return "b"; });
  const c = gate.run(async () => { order.push("c"); return "c"; });
  const d = gate.run(async () => "d");
  assert.equal(await d, null, "queue full");
  assert.deepEqual(order, ["a:start"]);
  first.resolve();
  assert.deepEqual(await Promise.all([a, b, c]), ["a", "b", "c"]);
  assert.deepEqual(order, ["a:start", "a:end", "b", "c"]);
});

test("a failing job frees its slot and rethrows", async () => {
  const gate = createPdfGate({ concurrency: 1, queue: 0 });
  await assert.rejects(gate.run(async () => { throw new Error("boom"); }), /boom/);
  assert.equal(await gate.run(async () => 1), 1);
});

test("a job past the deadline frees the slot", async () => {
  const gate = createPdfGate({ concurrency: 1, queue: 1, timeoutMs: 30 });
  await assert.rejects(gate.run(() => new Promise(() => {})), /exceeded 30 ms/);
  assert.equal(await gate.run(async () => "next"), "next");
});

test("the job's signal aborts at the deadline (so a render can stop its worker)", async () => {
  const gate = createPdfGate({ concurrency: 1, queue: 0, timeoutMs: 20 });
  let seen;
  await assert.rejects(gate.run((signal) => new Promise(() => { seen = signal; })), /exceeded 20 ms/);
  assert.equal(seen.aborted, true);
  assert.match(String(seen.reason?.message), /exceeded 20 ms/);
});
