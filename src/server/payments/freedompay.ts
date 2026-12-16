import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { LookupRequest, PaymentEvent, PaymentProvenance, PaymentProvider, ProviderEnvironment, ProviderLookup, RefundRequest, RefundResult, SessionRequest, SessionResult } from "./provider.ts";

// Owner 2026-12-15: FreedomPay (Kazakhstan) card payments through the Merchant API payment page
// (https://docs.freedompay.kz, "Merchant API"). The shopper is redirected to FreedomPay's own page and enters the
// card there, so card data never reaches this server (no PCI DSS certificate needed). Money facts reach the store
// only as signed result callbacks (webhook) or authenticated status lookups (reconciliation).
//
// - Every request and every successful response is signed: pg_sig = md5(script;values sorted by name;secret key).
//   Callbacks are signed the same way; their script name is the last segment of OUR result URL, "freedompay".
// - One-step payment (pg_auto_clearing=1): the amount is captured at once. A two-step payment is never requested.
// - Test mode (FREEDOMPAY_TEST_MODE=1) uses the `sandbox` environment: pg_testing_mode=1 is sent, test callbacks
//   (pg_testing_mode=1) are accepted only by a test-mode adapter and live callbacks only by a live one, and checkout
//   with a test-mode adapter is for signed-in staff only. Test payments take no real money.
// - Owner 2026-12-16: live (real money) checkout is ALSO staff-only until FREEDOMPAY_PUBLIC=1, so staff can make real
//   payments while shoppers keep their usual method (demo purchases stay open next to a staff-only adapter).
// - Amounts are exact integer math on tiyn (1 KZT = 100). pg_amount (not the net or the client-commission amount) is
//   compared with the attempt by the payment service.
// - Not verified against the real FreedomPay service yet (no merchant credentials at build time); the documented
//   signature vectors, the callback fields and the response shapes are covered by tests with a local stub.

export const FREEDOMPAY_NAME = "freedompay";
/** The last segment of the result URL: the script name callbacks are signed with. */
export const FREEDOMPAY_SCRIPT = FREEDOMPAY_NAME;
export const DEFAULT_API_BASE = "https://api.freedompay.kz";
const DEFAULT_LIFETIME_SECONDS = 1500; // shorter than the 30 minute stock hold of a card order
const TIMEOUT_MS = 15_000;

// ── Signature (the documented algorithm; see "Signature" in the Merchant API overview)

/** Ordered parameters: a value is a string or nested ordered parameters (a list is a node list keyed "0", "1", …). */
export type FpNode = readonly [key: string, value: string | readonly FpNode[]];

/** Names get a 3-digit position among their siblings; nested names extend the parent name. pg_sig never takes part. */
export function flattenParams(nodes: readonly FpNode[], parent = "", into = new Map<string, string>()): Map<string, string> {
  nodes.forEach(([key, value], index) => {
    if (key === "pg_sig") return;
    const name = `${parent}${key}${String(index + 1).padStart(3, "0")}`;
    if (typeof value === "string") into.set(name, value); else flattenParams(value, name, into);
  });
  return into;
}

/** md5 of `script;value;value;…;secret`, values ordered by flattened name; 32 lowercase hex characters. */
export function signParams(script: string, nodes: readonly FpNode[], secretKey: string): string {
  const flat = flattenParams(nodes);
  const values = [...flat.keys()].sort().map(name => flat.get(name) as string);
  return createHash("md5").update([script, ...values, secretKey].join(";")).digest("hex");
}

const HEX32 = /^[0-9a-f]{32}$/;
function sameSignature(given: string | undefined, expected: string): boolean {
  if (typeof given !== "string" || !HEX32.test(given.toLowerCase())) return false;
  return timingSafeEqual(Buffer.from(given.toLowerCase()), Buffer.from(expected));
}

// ── Money: exact, no floating point

/** "123456" tiyn -> "1234.56"; whole tenge have no decimals ("1234"). */
export function minorToAmount(minor: string): string {
  if (!/^(0|[1-9][0-9]{0,17})$/.test(minor)) throw new RangeError("Invalid minor amount");
  const hundred = BigInt(100), zero = BigInt(0), value = BigInt(minor), whole = value / hundred, cents = value % hundred;
  return cents === zero ? whole.toString() : `${whole}.${cents.toString().padStart(2, "0").replace(/0$/, "")}`;
}
/** "1234.5" -> "123450" tiyn; null when it is not an amount with at most two decimals. */
export function amountToMinor(amount: string | undefined): string | null {
  const match = typeof amount === "string" ? /^(0|[1-9][0-9]{0,15})(?:\.([0-9]{1,2}))?$/.exec(amount.trim()) : null;
  if (!match) return null;
  const minor = BigInt(match[1]) * BigInt(100) + BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  return minor > BigInt(0) ? minor.toString() : null;
}

// ── Response XML: <response><pg_x>value</pg_x>…</response>, nested elements kept in document order

const ENTITY = /&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos);/gi;
function decode(text: string): string {
  return text.replace(ENTITY, (_, name: string) => {
    const lower = name.toLowerCase();
    if (lower === "amp") return "&"; if (lower === "lt") return "<"; if (lower === "gt") return ">"; if (lower === "quot") return '"'; if (lower === "apos") return "'";
    const code = lower.startsWith("#x") ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return Number.isInteger(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
  });
}
const TAG = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w.:-]*)[^>]*?(\/?)>|([^<]+)/g;

/** The children of the root <response> element, or null when the body is not such a document. */
export function parseResponseXml(body: string): FpNode[] | null {
  const text = body.replace(/^﻿/, "").replace(/<\?xml[^>]*\?>/i, "").replace(/<!--[\s\S]*?-->/g, "");
  const stack: { name: string; nodes: FpNode[]; text: string }[] = [];
  let root: FpNode[] | null = null;
  TAG.lastIndex = 0;
  for (let match = TAG.exec(text); match; match = TAG.exec(text)) {
    const [, cdata, closing, name, selfClosing, plain] = match;
    if (cdata !== undefined) { if (stack.length) stack[stack.length - 1].text += cdata; continue; }
    if (plain !== undefined) { if (stack.length) stack[stack.length - 1].text += decode(plain); else if (plain.trim()) return null; continue; }
    if (!closing) {
      if (selfClosing) { if (!stack.length) return null; stack[stack.length - 1].nodes.push([name, ""]); continue; }
      stack.push({ name, nodes: [], text: "" }); continue;
    }
    const open = stack.pop();
    if (!open || open.name !== name) return null;
    if (!stack.length) { if (name !== "response" || root) return null; root = open.nodes; continue; }
    // A leaf keeps its text exactly; an element with children ignores the whitespace between them.
    stack[stack.length - 1].nodes.push([name, open.nodes.length ? open.nodes : open.text]);
  }
  return stack.length ? null : root;
}

const scalar = (nodes: readonly FpNode[], key: string): string | undefined => {
  const found = nodes.find(([name]) => name === key);
  return found && typeof found[1] === "string" ? found[1] : undefined;
};

// ── Configuration

export interface FreedomPayConfig {
  /** FreedomPay merchant id (digits), the "merchant account" of every record this adapter makes. */
  merchantId: string;
  /** The payment secret key from the FreedomPay personal account ("Developers"). Never logged. */
  secretKey: string;
  /** https://api.freedompay.kz (Kazakhstan). */
  apiBase?: string;
  /** The store's public origin, e.g. https://garmin.2well.cloud: result and return URLs are built from it. */
  siteOrigin: string;
  /** True: pg_testing_mode=1, environment "sandbox", staff-only checkout. */
  testMode?: boolean;
  /**
   * Owner 2026-12-16: real (live) card payments stay staff-only until FREEDOMPAY_PUBLIC=1 opens them to every shopper.
   * Fail-closed: a missing variable never opens real-money checkout. Test mode is always staff-only.
   */
  public?: boolean;
  lifetimeSeconds?: number;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

type Env = Readonly<Record<string, string | undefined>>;
const FREEDOMPAY_HOST = /(^|\.)freedompay\.(kz|kg|uz)$/i;

/** The adapter's configuration from the environment, or null when FreedomPay is not configured (no id and no key). */
export function freedomPayConfigFromEnv(env: Env): FreedomPayConfig | null {
  const merchantId = env.FREEDOMPAY_MERCHANT_ID?.trim(), secretKey = env.FREEDOMPAY_SECRET_KEY?.trim();
  if (!merchantId && !secretKey) return null;
  if (!merchantId || !/^[0-9]{1,12}$/.test(merchantId)) throw new Error("FREEDOMPAY_MERCHANT_ID must be the numeric FreedomPay merchant id");
  if (!secretKey || secretKey.length < 8) throw new Error("FREEDOMPAY_SECRET_KEY is missing or too short");
  const apiBase = (env.FREEDOMPAY_API_URL?.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
  let api: URL;
  try { api = new URL(apiBase); } catch { throw new Error("FREEDOMPAY_API_URL is not a URL"); }
  if (api.protocol !== "https:" || !FREEDOMPAY_HOST.test(api.hostname) || api.pathname !== "/" ) throw new Error("FREEDOMPAY_API_URL must be an https FreedomPay host such as https://api.freedompay.kz");
  let origin: URL;
  try { origin = new URL(env.AUTH_BASE_URL ?? ""); } catch { throw new Error("FreedomPay needs AUTH_BASE_URL (the public https origin of the store)"); }
  if (origin.protocol !== "https:" && env.NODE_ENV === "production") throw new Error("FreedomPay needs an https AUTH_BASE_URL in production");
  const lifetime = env.FREEDOMPAY_LIFETIME_SECONDS ? Number(env.FREEDOMPAY_LIFETIME_SECONDS) : DEFAULT_LIFETIME_SECONDS;
  if (!Number.isInteger(lifetime) || lifetime < 60 || lifetime > 1800) throw new Error("FREEDOMPAY_LIFETIME_SECONDS must be 60..1800 (the stock hold of a card order is 30 minutes)");
  return { merchantId, secretKey, apiBase: api.origin, siteOrigin: origin.origin, testMode: env.FREEDOMPAY_TEST_MODE === "1", public: env.FREEDOMPAY_PUBLIC === "1", lifetimeSeconds: lifetime };
}

// ── The adapter

const salt = () => randomBytes(12).toString("base64url").replace(/[^A-Za-z0-9]/g, "a");
/** pg_idempotency_key: a fixed-width hex digest of the store's own key, so its characters never matter. */
const idempotencyKey = (scope: string, key: string) => createHash("sha256").update(`freedompay:${scope}:${key}`).digest("hex").slice(0, 48);

/** A failure to learn the outcome (network, gateway, unreadable or unsigned answer): the caller must treat the result as unknown. */
export class FreedomPayUnknown extends Error {}

export function createFreedomPayProvider(config: FreedomPayConfig): PaymentProvider {
  const environment: ProviderEnvironment = config.testMode ? "sandbox" : "live";
  const merchantAccount = config.merchantId;
  const base = (config.apiBase ?? DEFAULT_API_BASE).replace(/\/+$/, "");
  const doFetch = config.fetch ?? fetch;
  const provenance: PaymentProvenance = Object.freeze({ provider: FREEDOMPAY_NAME, environment, merchantAccount, simulated: false });

  /** Signs and sends one request; returns the verified response fields. Error answers carry pg_error_code and are unsigned. */
  async function call(script: string, fields: readonly FpNode[]): Promise<{ nodes: readonly FpNode[]; ok: boolean }> {
    const nodes: FpNode[] = [["pg_merchant_id", config.merchantId], ...fields, ["pg_salt", salt()]];
    const body = new URLSearchParams();
    for (const [key, value] of nodes) body.set(key, value as string);
    body.set("pg_sig", signParams(script, nodes, config.secretKey));
    let text: string;
    try {
      const response = await doFetch(`${base}/${script}`, {
        method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "text/xml, application/xml" }, body: body.toString(),
        signal: AbortSignal.timeout(config.timeoutMs ?? TIMEOUT_MS), redirect: "error",
      });
      if (response.status !== 200) throw new FreedomPayUnknown(`FreedomPay answered HTTP ${response.status}`);
      text = await response.text();
    } catch (error) {
      throw error instanceof FreedomPayUnknown ? error : new FreedomPayUnknown("FreedomPay could not be reached");
    }
    const parsed = parseResponseXml(text);
    if (!parsed) throw new FreedomPayUnknown("FreedomPay returned an unreadable answer");
    const status = scalar(parsed, "pg_status"), signature = scalar(parsed, "pg_sig");
    // An unsigned answer is only ever an error; never use it to confirm anything.
    if (signature === undefined) {
      if (status === "error" || scalar(parsed, "pg_error_code") !== undefined) return { nodes: parsed, ok: false };
      throw new FreedomPayUnknown("FreedomPay returned an unsigned answer");
    }
    if (!sameSignature(signature, signParams(script, parsed, config.secretKey))) throw new FreedomPayUnknown("FreedomPay returned an answer with a wrong signature");
    return { nodes: parsed, ok: status === "ok" };
  }

  function eventFrom(fields: ReadonlyMap<string, string>): PaymentEvent | null {
    const orderId = fields.get("pg_order_id"), paymentId = fields.get("pg_payment_id");
    const amountMinor = amountToMinor(fields.get("pg_amount")), currency = fields.get("pg_currency");
    const result = fields.get("pg_result");
    if (!orderId || !paymentId || !amountMinor || !currency || (result !== "1" && result !== "0")) return null;
    const captured = fields.get("pg_captured");
    // A successful result that is not captured is a blocked (two-step) amount: authorized, not money yet.
    const kind: PaymentEvent["kind"] = result === "0" ? "failed" : captured === "0" ? "authorized" : "captured";
    return {
      // The same fact reaches the store as a callback and as a status lookup: one event id for both.
      eventId: `fp:${paymentId}:${result}:${captured === "0" ? 0 : 1}`,
      kind, merchantAccount, environment: fields.get("pg_testing_mode") === "1" ? "sandbox" : "live",
      merchantReference: orderId, sessionId: paymentId, transactionId: kind === "failed" ? null : paymentId,
      amountMinor, currency,
      // pg_payment_date has no time zone; the service stamps the receipt time instead.
      occurredAt: null,
    };
  }

  const callbackFields = (rawBody: Uint8Array): FpNode[] | null => {
    let form: URLSearchParams;
    try { form = new URLSearchParams(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)); } catch { return null; }
    const nodes: FpNode[] = [];
    for (const [key, value] of form) {
      if (!/^[A-Za-z0-9_.\[\]-]{1,100}$/.test(key) || nodes.some(([name]) => name === key)) return null; // a repeated field is ambiguous: refuse it
      nodes.push([key, value]);
    }
    return nodes;
  };

  return {
    name: FREEDOMPAY_NAME, environment, merchantAccount, simulated: false, webhooks: true, staffOnly: config.testMode === true || config.public !== true,

    async startSession(request: SessionRequest): Promise<SessionResult> {
      if (request.currency !== "KZT") throw new RangeError("FreedomPay takes tenge only");
      if (request.merchantReference.length > 50) throw new RangeError("The merchant reference is longer than FreedomPay allows");
      const returnUrl = `${config.siteOrigin}/api/payments/return?order=${encodeURIComponent(request.orderId)}`;
      const fields: FpNode[] = [
        ["pg_order_id", request.merchantReference], ["pg_amount", minorToAmount(request.amountMinor)], ["pg_currency", "KZT"],
        ["pg_description", `Order ${request.merchantReference}`],
        ["pg_result_url", `${config.siteOrigin}/api/payments/webhooks/${FREEDOMPAY_NAME}`], ["pg_request_method", "POST"],
        ["pg_success_url", returnUrl], ["pg_success_url_method", "GET"], ["pg_failure_url", returnUrl], ["pg_failure_url_method", "GET"],
        ["pg_auto_clearing", "1"], ["pg_lifetime", String(config.lifetimeSeconds ?? DEFAULT_LIFETIME_SECONDS)],
        ["pg_idempotency_key", idempotencyKey("init", request.idempotencyKey)],
        ...(config.testMode ? [["pg_testing_mode", "1"] as FpNode] : []),
      ];
      const answer = await call("init_payment", fields);
      const paymentId = scalar(answer.nodes, "pg_payment_id"), redirect = scalar(answer.nodes, "pg_redirect_url");
      if (!answer.ok) throw new Error(`FreedomPay refused the payment (code ${scalar(answer.nodes, "pg_error_code") ?? "?"})`);
      if (!paymentId || !/^[0-9]{1,30}$/.test(paymentId) || !redirect) throw new FreedomPayUnknown("FreedomPay returned no payment page");
      let page: URL;
      try { page = new URL(redirect); } catch { throw new FreedomPayUnknown("FreedomPay returned an invalid payment page address"); }
      if (page.protocol !== "https:" || !FREEDOMPAY_HOST.test(page.hostname)) throw new FreedomPayUnknown("FreedomPay returned a payment page outside its own domain");
      return { sessionId: paymentId, redirectUrl: page.toString(), provenance: { ...provenance } };
    },

    verifySignature(rawBody: Uint8Array): boolean {
      const nodes = callbackFields(rawBody);
      if (!nodes) return false;
      return sameSignature(scalar(nodes, "pg_sig"), signParams(FREEDOMPAY_SCRIPT, nodes, config.secretKey));
    },

    parseEvent(rawBody: Uint8Array): PaymentEvent | null {
      const nodes = callbackFields(rawBody);
      if (!nodes) return null;
      return eventFrom(new Map(nodes.flatMap(([key, value]) => typeof value === "string" ? [[key, value] as const] : [])));
    },

    async lookup(request: LookupRequest): Promise<ProviderLookup> {
      let answer;
      try { answer = await call("get_status3.php", [["pg_order_id", request.merchantReference]]); }
      catch (error) { if (error instanceof FreedomPayUnknown) return { state: "unknown" }; throw error; }
      if (!answer.ok) return { state: scalar(answer.nodes, "pg_error_code") === "11068" ? "pending" : "unknown" };
      const status = scalar(answer.nodes, "pg_payment_status");
      if (status === "new" || status === "waiting" || status === "process") return { state: "pending" };
      if (status !== "success" && status !== "error") return { state: "unknown" };
      const fields = new Map(answer.nodes.flatMap(([key, value]) => typeof value === "string" ? [[key, value] as const] : []));
      // A refunded or cancelled payment still reports success: only an untouched capture is reported as captured.
      if (status === "success" && (Number(fields.get("pg_refund_amount") ?? 0) !== 0 || Number(fields.get("pg_revoked_amount") ?? 0) !== 0)) return { state: "unknown" };
      fields.set("pg_result", status === "success" ? "1" : "0");
      fields.set("pg_order_id", request.merchantReference);
      const event = eventFrom(fields);
      return event ? { state: "event", event } : { state: "unknown" };
    },

    async refund(request: RefundRequest): Promise<RefundResult> {
      if (!/^[0-9]{1,30}$/.test(request.transactionExternalId)) return { state: "failed", providerRefundId: null };
      const answer = await call("revoke", [
        ["pg_payment_id", request.transactionExternalId], ["pg_refund_amount", minorToAmount(request.amountMinor)],
        ["pg_idempotency_key", idempotencyKey("revoke", request.idempotencyKey)],
      ]);
      if (answer.ok) return { state: "succeeded", providerRefundId: scalar(answer.nodes, "pg_revoke_payment_id") ?? null };
      // 91021: a refund of this payment is already being processed. Anything else is a definitive refusal.
      if (scalar(answer.nodes, "pg_error_code") === "91021") return { state: "pending", providerRefundId: null };
      return { state: "failed", providerRefundId: scalar(answer.nodes, "pg_revoke_payment_id") ?? null };
    },
  };
}
