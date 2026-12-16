// Owner 2026-12-15: FreedomPay adapter (docs.freedompay.kz, Merchant API). No real FreedomPay call is made: a local
// stub answers with the documented XML and signs with the documented algorithm, whose two published vectors are
// pinned first so the stub cannot agree with a wrong implementation.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amountToMinor, createFreedomPayProvider, flattenParams, freedomPayConfigFromEnv, minorToAmount, parseResponseXml, signParams,
} from "../../src/server/payments/freedompay.ts";

const KEY = "test_secret_key";
const base = { merchantId: "12345", secretKey: KEY, siteOrigin: "https://shop.example", apiBase: "https://api.freedompay.kz" };
const form = (pairs) => new TextEncoder().encode(new URLSearchParams(pairs).toString());
const signedForm = (pairs, key = KEY) => form([...pairs, ["pg_sig", signParams("freedompay", pairs, key)]]);
const xml = (fields) => `<?xml version="1.0" encoding="utf-8"?><response>${fields.map(([k, v]) => `<${k}>${v}</${k}>`).join("")}</response>`;
const signedXml = (script, fields, key = KEY) => xml([...fields, ["pg_salt", "s4lt"], ["pg_sig", signParams(script, [...fields, ["pg_salt", "s4lt"]], key)]]);

/** A fetch stub: checks the request signature with the documented algorithm and returns the given XML. */
function stub(answer) {
  const calls = [];
  const fetch = async (url, init) => {
    const body = new URLSearchParams(init.body), pairs = [...body].filter(([k]) => k !== "pg_sig");
    const script = new URL(url).pathname.slice(1);
    calls.push({ url: String(url), script, body: Object.fromEntries(body), validSignature: body.get("pg_sig") === signParams(script, pairs, KEY) });
    const text = typeof answer === "function" ? answer(script, Object.fromEntries(body)) : answer;
    return new Response(text, { status: 200, headers: { "content-type": "text/xml" } });
  };
  return { fetch, calls };
}

test("signature: the two vectors published in the FreedomPay documentation", () => {
  const flat = [["pg_amount", "100"], ["pg_currency", "KZT"], ["pg_description", "Order #1001"], ["pg_merchant_id", "12345"], ["pg_order_id", "order_1001"], ["pg_salt", "a1b2c3d4"]];
  assert.equal(signParams("init_payment.php", flat, KEY), "b9ad75871668ca040f80f5f6b530e6ed");
  // the order of the parameters in the request does not matter for flat parameters
  assert.equal(signParams("init_payment.php", [...flat].reverse(), KEY), "b9ad75871668ca040f80f5f6b530e6ed");
  const nested = [["pg_amount", "100"], ["pg_description", "Order #1001"], ["pg_merchant_id", "12345"], ["pg_order_id", "order_1001"],
    ["pg_receipt_positions", [["0", [["count", "1"], ["name", "Book"], ["tax_type", "0"], ["price", "100"]]]]], ["pg_salt", "a1b2c3d4"]];
  assert.equal(signParams("init_payment.php", nested, KEY), "895bb645704260ac46cf3986038cdca5");
  assert.ok(![...flattenParams([["pg_sig", "x"], ["a", "1"]]).keys()].some(name => name.startsWith("pg_sig")), "pg_sig never takes part");
});

test("money is exact integer math on tiyn", () => {
  assert.equal(minorToAmount("12345600"), "123456");
  assert.equal(minorToAmount("12345650"), "123456.5");
  assert.equal(minorToAmount("12345605"), "123456.05");
  assert.equal(minorToAmount("1"), "0.01");
  assert.equal(minorToAmount("9007199254740993"), "90071992547409.93"); // above 2^53: no float rounding
  assert.throws(() => minorToAmount("12.5"));
  assert.throws(() => minorToAmount("-100"));
  assert.equal(amountToMinor("1000"), "100000");
  assert.equal(amountToMinor("1000.5"), "100050");
  assert.equal(amountToMinor("1000.05"), "100005");
  for (const bad of ["1000.555", "-1", "0", "0.00", "abc", "", "1e3", "01"]) assert.equal(amountToMinor(bad), null, bad);
  assert.equal(amountToMinor(undefined), null);
});

test("response XML: leaves keep their text, entities decode, nested elements keep their order, junk is refused", () => {
  assert.deepEqual(parseResponseXml(xml([["pg_status", "ok"], ["pg_description", "A &amp; B &lt;1&gt; &#1055;"]])), [["pg_status", "ok"], ["pg_description", "A & B <1> П"]]);
  assert.deepEqual(parseResponseXml("<response><a><b>1</b><b>2</b></a><c/></response>"), [["a", [["b", "1"], ["b", "2"]]], ["c", ""]]);
  for (const bad of ["", "<html></html>", "<response><a></response>", "<response></response><response></response>", "text<response></response>"]) {
    const parsed = parseResponseXml(bad);
    assert.ok(bad === "<response></response><response></response>" ? parsed === null : parsed === null, bad);
  }
});

test("configuration from the environment: absent = off, partial or odd = a clear error", () => {
  assert.equal(freedomPayConfigFromEnv({}), null);
  assert.equal(freedomPayConfigFromEnv({ FREEDOMPAY_MERCHANT_ID: "", FREEDOMPAY_SECRET_KEY: "  " }), null);
  const ok = freedomPayConfigFromEnv({ FREEDOMPAY_MERCHANT_ID: "12345", FREEDOMPAY_SECRET_KEY: "12345678", AUTH_BASE_URL: "https://shop.example/", FREEDOMPAY_TEST_MODE: "1" });
  assert.deepEqual([ok.merchantId, ok.siteOrigin, ok.apiBase, ok.testMode], ["12345", "https://shop.example", "https://api.freedompay.kz", true]);
  assert.equal(freedomPayConfigFromEnv({ FREEDOMPAY_MERCHANT_ID: "12345", FREEDOMPAY_SECRET_KEY: "12345678", AUTH_BASE_URL: "https://shop.example" }).testMode, false);
  const env = { FREEDOMPAY_MERCHANT_ID: "12345", FREEDOMPAY_SECRET_KEY: "12345678", AUTH_BASE_URL: "https://shop.example" };
  assert.throws(() => freedomPayConfigFromEnv({ ...env, FREEDOMPAY_SECRET_KEY: "" }), /SECRET_KEY/);
  assert.throws(() => freedomPayConfigFromEnv({ ...env, FREEDOMPAY_MERCHANT_ID: "abc" }), /MERCHANT_ID/);
  assert.throws(() => freedomPayConfigFromEnv({ ...env, FREEDOMPAY_API_URL: "https://evil.example" }), /API_URL/);
  assert.throws(() => freedomPayConfigFromEnv({ ...env, FREEDOMPAY_API_URL: "http://api.freedompay.kz" }), /API_URL/);
  assert.throws(() => freedomPayConfigFromEnv({ ...env, AUTH_BASE_URL: "" }), /AUTH_BASE_URL/);
  assert.throws(() => freedomPayConfigFromEnv({ ...env, FREEDOMPAY_LIFETIME_SECONDS: "5" }), /LIFETIME/);
});

test("the adapter identifies itself: live and test mode; live is staff-only until it is made public", () => {
  const live = createFreedomPayProvider({ ...base, public: true }), test = createFreedomPayProvider({ ...base, testMode: true });
  assert.deepEqual([live.name, live.environment, live.merchantAccount, live.simulated, live.webhooks, live.staffOnly], ["freedompay", "live", "12345", false, true, false]);
  assert.deepEqual([test.environment, test.staffOnly], ["sandbox", true]);
  assert.deepEqual([test.environment, createFreedomPayProvider({ ...base, testMode: true, public: true }).staffOnly], ["sandbox", true], "test mode is never public");
  const staffLive = createFreedomPayProvider(base);
  assert.deepEqual([staffLive.environment, staffLive.staffOnly], ["live", true], "real money without FREEDOMPAY_PUBLIC=1 is staff-only (fail-closed)");
});

test("FREEDOMPAY_PUBLIC: only the exact value 1 opens card payment to every shopper", () => {
  const env = { FREEDOMPAY_MERCHANT_ID: "12345", FREEDOMPAY_SECRET_KEY: "12345678", AUTH_BASE_URL: "https://shop.example" };
  assert.equal(freedomPayConfigFromEnv(env).public, false);
  assert.equal(freedomPayConfigFromEnv({ ...env, FREEDOMPAY_PUBLIC: "" }).public, false);
  assert.equal(freedomPayConfigFromEnv({ ...env, FREEDOMPAY_PUBLIC: "true" }).public, false);
  assert.equal(freedomPayConfigFromEnv({ ...env, FREEDOMPAY_PUBLIC: "1" }).public, true);
});

const session = { attemptId: "a", orderId: "2f0a3c6e-1111-4222-8333-444455556666", idempotencyKey: "payment:abc", merchantReference: "GRM-100234", amountMinor: "12345650", currency: "KZT" };
const initOk = [["pg_status", "ok"], ["pg_payment_id", "1022123803884"], ["pg_redirect_url", "https://customer.freedompay.kz/pay.html?customer=01a164ba"], ["pg_redirect_url_type", "need data"]];

test("startSession sends a signed init_payment and returns the payment page", async () => {
  const s = stub(() => signedXml("init_payment", initOk));
  const result = await createFreedomPayProvider({ ...base, fetch: s.fetch }).startSession(session);
  assert.deepEqual([result.sessionId, result.redirectUrl], ["1022123803884", "https://customer.freedompay.kz/pay.html?customer=01a164ba"]);
  assert.deepEqual(result.provenance, { provider: "freedompay", environment: "live", merchantAccount: "12345", simulated: false });
  const [call] = s.calls;
  assert.equal(call.url, "https://api.freedompay.kz/init_payment");
  assert.equal(call.validSignature, true);
  const b = call.body;
  assert.deepEqual([b.pg_merchant_id, b.pg_order_id, b.pg_amount, b.pg_currency, b.pg_auto_clearing, b.pg_request_method], ["12345", "GRM-100234", "123456.5", "KZT", "1", "POST"]);
  assert.equal(b.pg_result_url, "https://shop.example/api/payments/webhooks/freedompay");
  assert.equal(b.pg_success_url, "https://shop.example/api/payments/return?order=2f0a3c6e-1111-4222-8333-444455556666");
  assert.equal(b.pg_failure_url, b.pg_success_url);
  assert.equal(b.pg_testing_mode, undefined, "live mode leaves the mode to the merchant settings");
  assert.match(b.pg_idempotency_key, /^[0-9a-f]{48}$/);
  assert.ok(Number(b.pg_lifetime) >= 60 && Number(b.pg_lifetime) <= 1800);
  // a retry of the same attempt sends the same idempotency key
  await createFreedomPayProvider({ ...base, fetch: s.fetch }).startSession(session);
  assert.equal(s.calls[1].body.pg_idempotency_key, b.pg_idempotency_key);
});

test("test mode sends pg_testing_mode=1", async () => {
  const s = stub(() => signedXml("init_payment", initOk));
  await createFreedomPayProvider({ ...base, testMode: true, fetch: s.fetch }).startSession(session);
  assert.equal(s.calls[0].body.pg_testing_mode, "1");
});

test("startSession refuses what it cannot trust: error answers, wrong or missing signature, foreign pages, junk", async () => {
  const start = answer => createFreedomPayProvider({ ...base, fetch: stub(answer).fetch }).startSession(session);
  await assert.rejects(start(() => xml([["pg_status", "error"], ["pg_error_code", "9998"], ["pg_error_description", "bad"]])), /code 9998/);
  await assert.rejects(start(() => xml(initOk)), /unsigned/);
  await assert.rejects(start(() => signedXml("init_payment", initOk, "another_key")), /wrong signature/);
  await assert.rejects(start(() => signedXml("get_status3.php", initOk)), /wrong signature/);
  await assert.rejects(start(() => signedXml("init_payment", [["pg_status", "ok"], ["pg_payment_id", "1"], ["pg_redirect_url", "https://evil.example/pay"]])), /outside its own domain/);
  await assert.rejects(start(() => signedXml("init_payment", [["pg_status", "ok"], ["pg_payment_id", "1"], ["pg_redirect_url", "javascript:alert(1)"]])), /payment page/);
  await assert.rejects(start(() => "<html>bad gateway</html>"), /unreadable/);
  await assert.rejects(createFreedomPayProvider({ ...base, fetch: async () => { throw new Error("socket hang up"); } }).startSession(session), /could not be reached/);
  await assert.rejects(createFreedomPayProvider({ ...base, fetch: async () => new Response("x", { status: 502 }) }).startSession(session), /HTTP 502/);
  await assert.rejects(createFreedomPayProvider({ ...base, fetch: stub("").fetch }).startSession({ ...session, merchantReference: "x".repeat(51) }), /longer/);
  await assert.rejects(createFreedomPayProvider({ ...base, fetch: stub("").fetch }).startSession({ ...session, amountMinor: "12.5" }), /Invalid minor amount/);
});

const paid = [["pg_order_id", "GRM-100234"], ["pg_payment_id", "1022123804618"], ["pg_amount", "123456.5"], ["pg_currency", "KZT"], ["pg_net_amount", "120000"], ["pg_ps_amount", "123456.5"], ["pg_ps_full_amount", "126000"],
  ["pg_description", "Order GRM-100234"], ["pg_result", "1"], ["pg_payment_date", "2026-11-01 12:30:15"], ["pg_can_reject", "1"], ["pg_payment_method", "bankcard"], ["pg_captured", "1"], ["pg_card_pan", "4400-44XX-XXXX-4440"], ["pg_salt", "bR5xQ2mL8nT4vW1z"]];

test("callback: the signature covers every received field, with the script name 'freedompay'", () => {
  const p = createFreedomPayProvider(base);
  assert.equal(p.verifySignature(signedForm(paid), new Headers()), true);
  assert.equal(p.verifySignature(signedForm([...paid, ["unknown_new_field", "x"]]), new Headers()), true, "a field this version does not know is still signed");
  assert.equal(p.verifySignature(signedForm(paid, "another_key"), new Headers()), false);
  const tampered = new URLSearchParams(new TextDecoder().decode(signedForm(paid))); tampered.set("pg_amount", "1");
  assert.equal(p.verifySignature(new TextEncoder().encode(tampered.toString()), new Headers()), false);
  assert.equal(p.verifySignature(form(paid), new Headers()), false, "no pg_sig");
  assert.equal(p.verifySignature(new TextEncoder().encode("pg_sig=zz"), new Headers()), false);
  assert.equal(p.verifySignature(new Uint8Array([0xff, 0xfe, 0x00]), new Headers()), false, "not UTF-8");
  // a repeated field is ambiguous: refused even when the rest is signed
  assert.equal(p.verifySignature(new TextEncoder().encode(new TextDecoder().decode(signedForm(paid)) + "&pg_amount=1"), new Headers()), false);
  // another script name (a callback signed for a different URL) does not verify
  const other = form([...paid, ["pg_sig", signParams("result", paid, KEY)]]);
  assert.equal(p.verifySignature(other, new Headers()), false);
});

test("callback to event: captured, failed, test payments and the amount", () => {
  const p = createFreedomPayProvider(base);
  const event = p.parseEvent(signedForm(paid));
  assert.deepEqual(event, { eventId: "fp:1022123804618:1:1", kind: "captured", merchantAccount: "12345", environment: "live", merchantReference: "GRM-100234", sessionId: "1022123804618", transactionId: "1022123804618", amountMinor: "12345650", currency: "KZT", occurredAt: null });
  const failed = p.parseEvent(signedForm([["pg_order_id", "GRM-1"], ["pg_payment_id", "7"], ["pg_amount", "1000"], ["pg_currency", "KZT"], ["pg_result", "0"], ["pg_failure_code", "99999"], ["pg_salt", "x"]]));
  assert.deepEqual([failed.kind, failed.transactionId, failed.eventId, failed.amountMinor], ["failed", null, "fp:7:0:1", "100000"]);
  const test = p.parseEvent(signedForm([...paid, ["pg_testing_mode", "1"]]));
  assert.equal(test.environment, "sandbox", "a test callback is a sandbox fact: a live adapter's context check refuses it");
  const blocked = p.parseEvent(signedForm(paid.map(([k, v]) => k === "pg_captured" ? [k, "0"] : [k, v])));
  assert.equal(blocked.kind, "authorized");
  // the amount is pg_amount, never the net amount or the amount with the client commission
  assert.equal(event.amountMinor, "12345650");
  for (const drop of ["pg_order_id", "pg_payment_id", "pg_amount", "pg_currency", "pg_result"]) assert.equal(p.parseEvent(signedForm(paid.filter(([k]) => k !== drop))), null, drop);
  assert.equal(p.parseEvent(signedForm(paid.map(([k, v]) => k === "pg_result" ? [k, "2"] : [k, v]))), null, "an unfinished payment is no fact");
  assert.equal(p.parseEvent(signedForm(paid.map(([k, v]) => k === "pg_amount" ? [k, "10.555"] : [k, v]))), null);
});

const statusFields = (extra) => [["pg_status", "ok"], ["pg_payment_id", "1022123803890"], ["pg_currency", "KZT"], ["pg_amount", "1000"], ["pg_payment_method", "bankcard"], ["pg_captured", "1"], ...extra];
const lookupRequest = { attemptId: "a", merchantReference: "GRM-100234", sessionId: "1022123803890", idempotencyKey: "k", amountMinor: "100000" };

test("lookup: success is a capture, error is a failure, in-flight is pending, anything doubtful is unknown", async () => {
  const look = async (answer, mode = false) => createFreedomPayProvider({ ...base, testMode: mode, fetch: stub(answer).fetch }).lookup(lookupRequest);
  const captured = await look((script) => signedXml(script, statusFields([["pg_payment_status", "success"]])));
  assert.equal(captured.state, "event");
  assert.deepEqual([captured.event.kind, captured.event.amountMinor, captured.event.eventId, captured.event.merchantReference, captured.event.environment], ["captured", "100000", "fp:1022123803890:1:1", "GRM-100234", "live"]);
  const callbackId = createFreedomPayProvider(base).parseEvent(signedForm([["pg_order_id", "GRM-100234"], ["pg_payment_id", "1022123803890"], ["pg_amount", "1000"], ["pg_currency", "KZT"], ["pg_result", "1"], ["pg_captured", "1"]])).eventId;
  assert.equal(captured.event.eventId, callbackId, "the lookup and the callback report one fact under one id");
  const failed = await look((script) => signedXml(script, statusFields([["pg_payment_status", "error"]]).filter(([k]) => k !== "pg_captured")));
  assert.deepEqual([failed.state, failed.event.kind], ["event", "failed"]);
  for (const status of ["new", "waiting", "process"]) assert.deepEqual(await look((script) => signedXml(script, statusFields([["pg_payment_status", status]]))), { state: "pending" });
  // a refunded or cancelled payment still says success: it is not reported as a fresh capture
  assert.deepEqual(await look((script) => signedXml(script, statusFields([["pg_payment_status", "success"], ["pg_refund_amount", "-1000"]]))), { state: "unknown" });
  assert.deepEqual(await look((script) => signedXml(script, statusFields([["pg_payment_status", "success"], ["pg_revoked_amount", "-1000"]]))), { state: "unknown" });
  assert.deepEqual(await look(() => xml([["pg_status", "error"], ["pg_error_code", "11068"], ["pg_error_description", "not found"]])), { state: "pending" });
  assert.deepEqual(await look(() => xml([["pg_status", "error"], ["pg_error_code", "9999"]])), { state: "unknown" });
  assert.deepEqual(await look((script) => signedXml(script, statusFields([["pg_payment_status", "success"]]), "another_key")), { state: "unknown" }, "a wrong signature is never a capture");
  assert.deepEqual(await look(() => "<html>"), { state: "unknown" });
  assert.deepEqual(await look((script) => signedXml(script, statusFields([["pg_payment_status", "success"], ["pg_testing_mode", "1"]])), true).then(r => r.event.environment), "sandbox");
  const s = stub((script) => signedXml(script, statusFields([["pg_payment_status", "new"]])));
  await createFreedomPayProvider({ ...base, fetch: s.fetch }).lookup(lookupRequest);
  assert.deepEqual([s.calls[0].script, s.calls[0].validSignature, s.calls[0].body.pg_order_id], ["get_status3.php", true, "GRM-100234"]);
});

test("refund: signed revoke with an idempotency key; ok, declined, in progress, rejected, unknown", async () => {
  const request = { refundId: "r", orderId: "o", idempotencyKey: "refund:0123456789abcdef", transactionExternalId: "1022123804618", amountMinor: "50050", currency: "KZT" };
  const refund = async (answer) => { const s = stub(answer); const result = await createFreedomPayProvider({ ...base, fetch: s.fetch }).refund(request); return { result, call: s.calls[0] }; };
  const ok = await refund((script) => signedXml(script, [["pg_status", "ok"], ["pg_revoke_payment_id", "1023122203652"]]));
  assert.deepEqual(ok.result, { state: "succeeded", providerRefundId: "1023122203652" });
  assert.deepEqual([ok.call.script, ok.call.validSignature, ok.call.body.pg_payment_id, ok.call.body.pg_refund_amount], ["revoke", true, "1022123804618", "500.5"]);
  assert.match(ok.call.body.pg_idempotency_key, /^[0-9a-f]{48}$/);
  const declined = await refund((script) => signedXml(script, [["pg_status", "error"], ["pg_revoke_payment_id", "9"], ["pg_failure_code", "900811"], ["pg_failure_description", "too much"]]));
  assert.equal(declined.result.state, "failed");
  assert.equal((await refund(() => xml([["pg_status", "error"], ["pg_error_code", "91021"]]))).result.state, "pending");
  assert.equal((await refund(() => xml([["pg_status", "error"], ["pg_error_code", "9994"]]))).result.state, "failed");
  // a lost or unsigned answer is unknown (thrown): the reservation is kept and retried, never marked failed
  await assert.rejects(refund(() => "<html>"), /unreadable/);
  await assert.rejects(refund((script) => signedXml(script, [["pg_status", "ok"], ["pg_revoke_payment_id", "1"]], "another_key")), /wrong signature/);
  assert.equal((await createFreedomPayProvider({ ...base, fetch: stub("").fetch }).refund({ ...request, transactionExternalId: "abc" })).state, "failed");
});
