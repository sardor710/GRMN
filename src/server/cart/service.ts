import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import type { DatabaseHandle } from "../db/client.ts";
import type { Principal } from "../context.ts";
import type { Availability, CartDTO, CheckoutQuoteDTO, CheckoutResultDTO, CheckoutStatusDTO, CartLineDTO, CartNoticeCode, Money } from "../../contracts/commerce.ts";
import { AuthFailure } from "../auth/config.ts";
import { publicImage } from "../catalog/service.ts";
import { createQuote, QUOTE_TTL_SECONDS, type DeliverySnapshot } from "../pricing/quote.ts";
import { bestCampaign, loadActiveCampaigns } from "../pricing/campaigns.ts";
import { pendingPaymentRedirect, placeOrder, readCheckoutStatus } from "../checkout/service.ts";
import { availablePaymentMethods, cardPayments } from "../payments/demo-mode.ts";
import { captureSandboxOrder, startPaymentSession } from "../payments/service.ts";
import type { PaymentProviders } from "../payments/provider.ts";
import { checkKzAddress, DELIVERY_COUNTRY } from "../account/address-rules.ts";
import { findKzCityAnywhere, resolveKzRegion } from "../../lib/kz-regions.ts";
import { pickupSnapshotOf } from "../../lib/pickup.ts";
import { readStorePickup } from "../settings/service.ts";
import { BALANCE_LATERAL, preorderRemaining, sellState } from "../inventory/outstanding.ts";
import { createRequest, lockLiveOffer, OFFER_TOKEN } from "../requests/service.ts";

// Server carts (Task 13A). A guest cart is opened only by a random capability held in an HttpOnly
// cookie; only its HMAC digest is stored. A signed-in shopper always uses the account cart, and the
// guest cart is folded into it once by merge(). Prices are never taken from the client: every view
// re-reads the active KZT price, and the price the shopper last saw drives price-change notices.

export const CART_COOKIE = "grmn-cart";
export const MAX_LINE_QUANTITY = 99;
export const MAX_CART_LINES = 100;
const GUEST_TTL = "30 days", ACCOUNT_TTL = "90 days";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const PRODUCT_KEY = /^[^\s/?#\\]{1,200}$/u;

const invalid = (message = "Invalid or unknown fields"): never => { throw new AuthFailure("INVALID_INPUT", 400, message); };
const unavailable = (): never => { throw new AuthFailure("NOT_FOUND", 404, "This product is not available"); };
const outOfStock = (): never => { throw new AuthFailure("OUT_OF_STOCK", 409, "Not enough stock for this quantity"); };
const requestOnly = (): never => { throw new AuthFailure("REQUEST_ONLY", 409, "This model is sold on request; send a request instead"); };
const preorderLimit = (): never => { throw new AuthFailure("PREORDER_LIMIT", 409, "Not enough pre-order places left for this quantity"); };
/** 0037: a stock line needs that much free stock; at zero stock a pre-order line needs that many open places. */
function canHold(offer: { availability: Availability; free: number; preorderRemaining: number }, quantity: number): void {
  if (offer.availability === "request") requestOnly();
  if (offer.availability === "available") { if (quantity > offer.free) outOfStock(); return; }
  if (offer.availability === "preorder") { if (quantity > offer.preorderRemaining) preorderLimit(); return; }
  if (offer.availability === "preorder_full") preorderLimit();
  outOfStock();
}
const conflict = (): never => { throw new AuthFailure("VERSION_CONFLICT", 409, "Your cart changed; reload and try again"); };
// 0039 (owner 2026-12-06): a pre-order is bought on its own, from a separate one-product pre-order cart.
const refusePreorderLine = (): never => { throw new AuthFailure("PREORDER_USE_BUTTON", 409, "Pre-order items are bought on their own: use the Pre-order button"); };
const notPreorder = (): never => { throw new AuthFailure("NOT_PREORDER", 409, "This product is not open for pre-order"); };
const singleProduct = (): never => { throw new AuthFailure("PREORDER_SINGLE_PRODUCT", 409, "A pre-order holds one product only"); };

/** "cart" = the regular cart (carts.status 'active'); "preorder" = the one-product pre-order cart (status 'preorder'). */
export type CartKind = "cart" | "preorder";
const STATUS: Record<CartKind, "active" | "preorder"> = { cart: "active", preorder: "preorder" };

const version = z.number().int().min(0).max(2147483647);
const quantity = z.number().int().min(1).max(MAX_LINE_QUANTITY);
const addInput = z.strictObject({ variantId: z.string().regex(UUID).optional(), productKey: z.string().regex(PRODUCT_KEY).optional(), quantity, expectedCartVersion: version })
  .refine(value => (value.variantId === undefined) !== (value.productKey === undefined));
const setInput = z.strictObject({ quantity: z.number().int().min(0).max(MAX_LINE_QUANTITY), expectedCartVersion: version });
const versionInput = z.strictObject({ expectedCartVersion: version });
const startInput = z.strictObject({ variantId: z.string().regex(UUID), quantity });
const importInput = z.strictObject({ items: z.array(z.strictObject({ id: z.string().min(1).max(200), quantity })).max(MAX_CART_LINES) });
const line = (max: number) => z.string().trim().min(1).max(max);
const inlineAddress = z.strictObject({
  recipientName: line(200), phone: z.string().regex(/^[+][1-9][0-9]{7,14}$/), countryCode: z.string().regex(/^[A-Z]{2}$/), city: line(200), line1: line(300),
  line2: z.string().trim().max(300).optional(), region: z.string().trim().max(200).optional(), postalCode: z.string().trim().max(20).optional(),
});
const quoteInput = z.strictObject({
  cartVersion: version, displayCurrency: z.enum(["KZT", "USD"]),
  delivery: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("inline"), address: inlineAddress }),
    z.strictObject({ kind: z.literal("saved"), addressId: z.string().regex(UUID), version: z.number().int().min(1).max(2147483647) }),
    // 0033 (owner 2026-11-26): pick up at the store; only the contact is sent, the store comes from Settings.
    z.strictObject({ kind: z.literal("pickup"), contact: z.strictObject({ recipientName: line(200), phone: z.string().regex(/^[+][1-9][0-9]{7,14}$/) }) }),
  ]),
  couponCode: z.string().trim().regex(/^[\p{L}\p{N}_-]{1,64}$/u).transform(code => code.toLowerCase()).optional(),
  paymentCurrency: z.string().max(16).optional(),
});

/** The raw inline delivery address of a quote request, if it has one (checked before the strict schema). */
function inlineAddressOf(input: unknown): Record<string, unknown> | null {
  const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  const delivery = record(record(input)?.delivery);
  return delivery?.kind === "inline" ? record(delivery.address) : null;
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  return result.success ? result.data : invalid();
}

export type CartCookie = { token: string } | { clear: true };
export interface CartResult { cart: CartDTO; cookie?: CartCookie }
type Notice = { code: CartNoticeCode; variantId: string };
interface Actor { userId: string | null; staff?: boolean; token: string | null; tokenHash: string | null }
interface CartRow { id: string; version: number; expires_at: Date }
interface Offer { variantId: string; productKey: string; productCode: string; sku: string; name: string; variantName: string; image: string | null; amount: string | null; availability: Availability; free: number; /** 0037: pre-order units still open. */ preorderRemaining: number; /** 0038 */ preorderEta: string | null }
type Queryable = Pick<PoolClient, "query">;

const money = (amountMinor: string | bigint): Money => ({ amountMinor: String(amountMinor), currency: "KZT" });

// One bounded read for every variant a cart touches: offer eligibility (published product, active
// complete variant, active KZT price in the market) and free stock across live locations.
const OFFER_SQL = `SELECT v.id,v.sku,v.name AS variant_name,p.public_key,p.product_code,p.name,p.id AS product_id,
 COALESCE((SELECT array_agg(pc.category_id::text) FROM product_categories pc WHERE pc.product_id=p.id),'{}'::text[]) AS categories,
 CASE WHEN p.status='published' AND v.status='active' AND NOT EXISTS(SELECT 1 FROM product_options po WHERE po.product_id=p.id AND NOT EXISTS(SELECT 1 FROM variant_option_values vo WHERE vo.variant_id=v.id AND vo.option_id=po.id)) THEN pr.amount_minor::text END AS amount,
 balance.known,balance.free,balance.preorder_used,v.preorder_enabled,v.preorder_limit,v.request_only,to_char(v.preorder_eta,'YYYY-MM-DD') AS preorder_eta,
 COALESCE((SELECT COALESCE(m.source_path,m.storage_key) FROM product_media pm JOIN media_assets m ON m.id=pm.media_id WHERE pm.product_id=p.id AND (pm.variant_id=v.id OR pm.variant_id IS NULL) AND m.status='ready' AND m.visibility='public' AND m.kind='image' ORDER BY (pm.variant_id IS NOT NULL) DESC,pm.is_primary DESC,pm.position,pm.id LIMIT 1),p.legacy_content->>'image') AS image
 FROM product_variants v JOIN products p ON p.id=v.product_id
 LEFT JOIN prices pr ON pr.variant_id=v.id AND pr.is_active AND pr.currency='KZT' AND pr.market=$2
 ${BALANCE_LATERAL}
 WHERE v.id=ANY($1::uuid[])`;

export interface CartServiceOptions {
  database: Pick<DatabaseHandle, "pool">;
  secret: string;
  /** The signed-in principal, or null for a guest. Must throw for a session that is present but not admitted. */
  identify: (headers: Headers) => Promise<Principal | null>;
  market?: string;
  /** Quote lifetime (Task 13B); 15 minutes by default. */
  quoteTtlSeconds?: number;
  /** The trusted client address for the unpaid-order limit; null skips the per-address limit (no trusted proxy). */
  clientAddress?: (headers: Headers) => string | null;
  /** The registered payment adapters (payments/providers.ts). With the D03a sandbox adapter, "Demo checkout" is a demo purchase captured at once. */
  payments?: PaymentProviders;
}

export function createCartService({ database, secret, identify, market = "default", quoteTtlSeconds = QUOTE_TTL_SECONDS, clientAddress, payments }: CartServiceOptions) {
  // The methods checkout offers now (Task 3.1 setting; sandbox replaces demo while demo purchases are enabled, D03a).
  const sandboxEnabled = Boolean(payments?.get("sandbox"));
  const offeredMethods = (db: Parameters<typeof availablePaymentMethods>[0], staff = false) => availablePaymentMethods(db, process.env, sandboxEnabled, cardPayments(payments), staff);
  if (!/^[a-f0-9]{64}$/i.test(secret)) throw new Error("Cart services require the validated auth secret");
  const digest = (token: string) => createHmac("sha256", secret).update("grmn-cart-capability:v1:" + token).digest("hex");
  // The guest pre-order cart is opened by the same capability cookie, under its own digest.
  const preorderDigest = (token: string) => createHmac("sha256", secret).update("grmn-cart-capability:v1:preorder:" + token).digest("hex");
  const hashFor = (who: Actor, kind: CartKind): string | null => kind === "cart" ? who.tokenHash : who.token ? preorderDigest(who.token) : null;

  function readToken(headers: Headers): string | null {
    for (const part of (headers.get("cookie") ?? "").split(";")) {
      const [name, ...value] = part.trim().split("=");
      if (name === CART_COOKIE) { const token = value.join("="); return TOKEN.test(token) ? token : null; }
    }
    return null;
  }
  async function actor(headers: Headers): Promise<Actor> {
    const principal = await identify(headers), token = readToken(headers);
    // Staff = a signed-in principal holding staff permissions (customers hold none; requirePrincipal already
    // refuses a staff session without MFA admission).
    return { userId: principal?.userId ?? null, staff: (principal?.permissions.length ?? 0) > 0, token, tokenHash: token ? digest(token) : null };
  }

  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await database.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if ((error as { code?: unknown }).code === "23514" && /100 lines/.test(String((error as Error).message))) throw new AuthFailure("CART_LIMIT", 409, `A cart holds at most ${MAX_CART_LINES} products`);
      throw error;
    } finally { client.release(); }
  }

  // The active, unexpired cart for the actor. With `lock`, the row is locked and a lapsed cart is retired.
  async function loadCart(db: Queryable, who: Actor, lock: boolean, kind: CartKind = "cart"): Promise<CartRow | null> {
    const hash = hashFor(who, kind), status = STATUS[kind];
    if (!who.userId && !hash) return null;
    const row = (who.userId
      ? await db.query<CartRow>(`SELECT id,version,expires_at FROM carts WHERE user_id=$1 AND market=$2 AND currency='KZT' AND status=$3${lock ? " FOR UPDATE" : ""}`, [who.userId, market, status])
      : await db.query<CartRow>(`SELECT id,version,expires_at FROM carts WHERE guest_token_hash=$1 AND user_id IS NULL AND status=$2${lock ? " FOR UPDATE" : ""}`, [hash, status])).rows[0];
    if (!row) return null;
    if (row.expires_at.getTime() > Date.now()) return row;
    if (lock) await db.query("UPDATE carts SET status='expired' WHERE id=$1", [row.id]);
    return null;
  }
  // `inserted` is false when a concurrent request created the account cart first; that cart is then locked.
  async function createCart(client: PoolClient, who: Actor, kind: CartKind = "cart"): Promise<{ cart: CartRow; token?: string; inserted: boolean }> {
    const status = STATUS[kind];
    if (who.userId) {
      const inserted = (await client.query<CartRow>(`INSERT INTO carts(id,user_id,market,status,expires_at) VALUES(gen_random_uuid(),$1,$2,$3,clock_timestamp()+interval '${ACCOUNT_TTL}') ON CONFLICT DO NOTHING RETURNING id,version,expires_at`, [who.userId, market, status])).rows[0];
      if (inserted) return { cart: inserted, inserted: true };
      const cart = await loadCart(client, who, true, kind);
      return cart ? { cart, inserted: false } : conflict();
    }
    // 0039: a guest who already holds the other cart keeps its capability, so neither cart is orphaned. An older
    // finished cart under the same digest (converted, merged or expired) is retired to a random digest first.
    const sibling = who.token ? await loadCart(client, who, false, kind === "cart" ? "preorder" : "cart") : null;
    if (who.token && sibling) {
      const hash = hashFor(who, kind) as string;
      await client.query("UPDATE carts SET guest_token_hash=$2 WHERE guest_token_hash=$1 AND user_id IS NULL AND status<>$3", [hash, randomBytes(32).toString("hex"), status]);
      // A concurrent request (double click) may have created it first: then that cart is locked and used.
      const cart = (await client.query<CartRow>(`INSERT INTO carts(id,guest_token_hash,market,status,expires_at) VALUES(gen_random_uuid(),$1,$2,$3,clock_timestamp()+interval '${GUEST_TTL}') ON CONFLICT (guest_token_hash) DO NOTHING RETURNING id,version,expires_at`, [hash, market, status])).rows[0];
      if (cart) return { cart, inserted: true };
      const existing = await loadCart(client, who, true, kind);
      return existing ? { cart: existing, inserted: false } : conflict();
    }
    const token = randomBytes(32).toString("base64url");
    const hash = kind === "cart" ? digest(token) : preorderDigest(token);
    const cart = (await client.query<CartRow>(`INSERT INTO carts(id,guest_token_hash,market,status,expires_at) VALUES(gen_random_uuid(),$1,$2,$3,clock_timestamp()+interval '${GUEST_TTL}') RETURNING id,version,expires_at`, [hash, market, status])).rows[0];
    return { cart, token, inserted: true };
  }

  async function offers(db: Queryable, variantIds: readonly string[]): Promise<Map<string, Offer>> {
    if (!variantIds.length) return new Map();
    const rows = (await db.query<{ id: string; sku: string; variant_name: string; public_key: string; product_code: string; name: string; product_id: string; categories: string[]; amount: string | null; known: number; free: number; preorder_used: number; preorder_enabled: boolean; preorder_limit: number | null; preorder_eta: string | null; request_only: boolean; image: string | null }>(OFFER_SQL, [variantIds, market])).rows;
    // 0034 (owner 2026-11-27): the cart shows the same automatic-campaign price as the product page and checkout.
    const campaigns = rows.some(row => row.amount !== null) ? await loadActiveCampaigns(db as PoolClient) : [];
    const priced = (row: (typeof rows)[number]) => {
      if (row.amount === null) return null;
      const base = BigInt(row.amount), best = bestCampaign(campaigns, { variantId: row.id, productId: row.product_id, categories: row.categories }, base);
      return best ? (base - best.offMinor).toString() : row.amount;
    };
    return new Map(rows.map(row => [row.id, {
      variantId: row.id, productKey: row.public_key, productCode: row.product_code, sku: row.sku, name: row.name, variantName: row.variant_name, image: publicImage(row.image), amount: priced(row), free: row.free,
      preorderRemaining: preorderRemaining({ preorderLimit: row.preorder_limit, preorderUsed: row.preorder_used }), preorderEta: row.preorder_enabled ? row.preorder_eta : null,
      availability: row.amount === null ? "unavailable" : sellState({ zeroPrice: row.amount === "0", requestOnly: row.request_only, preorderEnabled: row.preorder_enabled, preorderLimit: row.preorder_limit, preorderUsed: row.preorder_used, known: row.known, free: row.free }),
    } satisfies Offer]));
  }
  async function offerFor(db: Queryable, variantId: string): Promise<Offer> {
    const offer = (await offers(db, [variantId])).get(variantId);
    return offer && offer.amount !== null ? offer : unavailable();
  }
  async function variantForKey(db: Queryable, productKey: string): Promise<string> {
    const row = (await db.query<{ id: string }>("SELECT v.id FROM products p JOIN product_variants v ON v.product_id=p.id AND v.status='active' WHERE p.public_key=$1 AND p.status='published' ORDER BY v.is_default DESC,v.id LIMIT 1", [productKey])).rows[0];
    return row?.id ?? unavailable();
  }

  async function view(db: Queryable, who: Actor, cart: CartRow | null, notices: Notice[] = [], pendingMerge = false): Promise<CartDTO> {
    const owner = who.userId ? "account" : "guest";
    // Task 3.1: the checkout methods offered now (only demo while demo checkout is on, otherwise only manual).
    const paymentMethods = await offeredMethods(db, who.staff && who.userId !== null);
    if (!cart) return { id: null, version: 0, owner, lines: [], subtotal: money("0"), expiresAt: null, pendingMerge, notices, paymentMethods };
    // 0037: a line bought through a staff offer (request-only model) shows the agreed price while the offer is live.
    const rows = (await db.query<{ variant_id: string; quantity: number; seen: string | null; offer_price: string | null }>(
      `SELECT ci.variant_id,ci.quantity,ci.seen_unit_price_minor::text AS seen,
        (SELECT r.offer_unit_price_minor::text FROM purchase_requests r WHERE r.id=ci.offer_id AND r.status='offered' AND r.offer_expires_at>now() AND r.variant_id=ci.variant_id AND ci.quantity<=r.offer_quantity) AS offer_price
       FROM cart_items ci WHERE ci.cart_id=$1 ORDER BY ci.created_at,ci.variant_id`, [cart.id])).rows;
    const current = await offers(db, rows.map(row => row.variant_id)), all = [...notices];
    const notice = (code: CartNoticeCode, variantId: string) => { if (!all.some(n => n.code === code && n.variantId === variantId)) all.push({ code, variantId }); };
    let subtotal = BigInt(0);
    const lines = rows.map((row): CartLineDTO => {
      const offer = current.get(row.variant_id), amount = row.offer_price ?? offer?.amount ?? null;
      const availability: Availability = row.offer_price ? "available" : offer?.availability ?? "unavailable";
      const changed = amount !== null && row.seen !== null && row.seen !== amount;
      if (availability === "unavailable") notice("item_unavailable", row.variant_id);
      if (changed) notice("price_changed", row.variant_id);
      if (amount !== null && (availability === "available" || availability === "preorder")) subtotal += BigInt(amount) * BigInt(row.quantity);
      return {
        variantId: row.variant_id, productKey: offer?.productKey ?? "", productCode: offer?.productCode ?? "", sku: offer?.sku ?? "", name: offer?.name ?? "Unavailable product", variantName: offer?.variantName ?? "", image: offer?.image ?? null,
        quantity: row.quantity, unitPrice: amount === null ? null : money(amount), previousUnitPrice: changed ? money(row.seen as string) : null,
        lineTotal: amount === null ? null : money(BigInt(amount) * BigInt(row.quantity)), availability,
        ...(availability === "preorder" ? { preorderEta: offer?.preorderEta ?? null } : {}),
      };
    });
    return { id: cart.id, version: cart.version, owner, lines, subtotal: money(subtotal), expiresAt: cart.expires_at.toISOString(), pendingMerge, notices: all, paymentMethods };
  }

  // Runs one cart mutation under the cart row lock with an optimistic version check. A cart is only
  // created when `create` is true; creation counts as the first version.
  async function mutate(headers: Headers, expected: number | null, create: boolean, work: (client: PoolClient, cart: CartRow) => Promise<Notice[] | void>, kind: CartKind = "cart"): Promise<CartResult> {
    const who = await actor(headers);
    return transaction(async client => {
      let cart = await loadCart(client, who, true, kind), cookie: CartCookie | undefined;
      if (expected !== null && (cart?.version ?? 0) !== expected) conflict();
      let fresh = false;
      if (!cart) {
        if (!create) return { cart: await view(client, who, null) };
        const created = await createCart(client, who, kind);
        if (!created.inserted && expected !== null) conflict();
        cart = created.cart; fresh = created.inserted;
        if (created.token) cookie = { token: created.token };
      }
      const notices = (await work(client, cart)) ?? [];
      const updated = fresh ? cart : (await client.query<CartRow>(`UPDATE carts SET version=version+1,expires_at=clock_timestamp()+interval '${who.userId ? ACCOUNT_TTL : GUEST_TTL}',updated_at=clock_timestamp() WHERE id=$1 RETURNING id,version,expires_at`, [cart.id])).rows[0];
      return { cart: await view(client, who, updated, notices), ...(cookie ? { cookie } : {}) };
    });
  }

  async function lineQuantity(client: Queryable, cartId: string, variantId: string): Promise<number | null> {
    return (await client.query<{ quantity: number }>("SELECT quantity FROM cart_items WHERE cart_id=$1 AND variant_id=$2", [cartId, variantId])).rows[0]?.quantity ?? null;
  }
  async function lineCount(client: Queryable, cartId: string): Promise<number> {
    return (await client.query<{ n: number }>("SELECT count(*)::int AS n FROM cart_items WHERE cart_id=$1", [cartId])).rows[0].n;
  }
  async function writeLine(client: Queryable, cartId: string, variantId: string, quantity: number, seen: string | null) {
    await client.query("INSERT INTO cart_items(cart_id,variant_id,quantity,seen_unit_price_minor) VALUES($1,$2,$3,$4) ON CONFLICT (cart_id,variant_id) DO UPDATE SET quantity=EXCLUDED.quantity,seen_unit_price_minor=EXCLUDED.seen_unit_price_minor,updated_at=clock_timestamp() WHERE cart_items.offer_id IS NULL", [cartId, variantId, quantity, seen]);
    // 0037: a staff-offer line is never changed here (import/merge of the same variant leaves it as offered).
  }
  const cartFull = (): never => { throw new AuthFailure("CART_LIMIT", 409, `A cart holds at most ${MAX_CART_LINES} products`); };

  async function getCart(headers: Headers, kind: CartKind = "cart"): Promise<CartResult> {
    const who = await actor(headers), pool = database.pool;
    const cart = await loadCart(pool, who, false, kind);
    let pendingMerge = false, cookie: CartCookie | undefined;
    if (who.tokenHash && who.token) {
      // 0039: the capability opens both guest carts (regular and pre-order); either keeps it alive and either triggers the merge.
      const guestActor: Actor = { userId: null, token: who.token, tokenHash: who.tokenHash };
      const guests = await Promise.all((["cart", "preorder"] as const).map(other => !who.userId && other === kind ? cart : loadCart(pool, guestActor, false, other)));
      const guest = guests.some(Boolean);
      if (guest && who.userId) pendingMerge = true;
      // A guest cart converted by checkout keeps its capability for a day: a checkout whose response
      // was lost is retried with the same key and must still identify the same guest (14A review I1).
      if (!guest && !(await pool.query("SELECT 1 FROM carts WHERE guest_token_hash = ANY($1::text[]) AND status='converted' AND updated_at>clock_timestamp()-interval '1 day'", [[who.tokenHash, preorderDigest(who.token)]])).rowCount) cookie = { clear: true };
    }
    return { cart: await view(pool, who, cart, [], pendingMerge), ...(cookie ? { cookie } : {}) };
  }

  return {
    getCart,

    async addLine(headers: Headers, input: unknown): Promise<CartResult> {
      const command = parse(addInput, input);
      return mutate(headers, command.expectedCartVersion, true, async (client, cart) => {
        const variantId = command.variantId ?? await variantForKey(client, command.productKey as string);
        const offer = await offerFor(client, variantId), existing = await lineQuantity(client, cart.id, variantId);
        if (offer.availability === "preorder") refusePreorderLine();
        const next = (existing ?? 0) + command.quantity;
        if (next > MAX_LINE_QUANTITY) invalid(`At most ${MAX_LINE_QUANTITY} of one product per cart`);
        canHold(offer, next);
        if (existing === null && await lineCount(client, cart.id) >= MAX_CART_LINES) cartFull();
        await writeLine(client, cart.id, variantId, next, offer.amount);
      });
    },

    async setLine(headers: Headers, variantId: string, input: unknown, kind: CartKind = "cart"): Promise<CartResult> {
      if (!UUID.test(variantId)) invalid();
      const command = parse(setInput, input);
      return mutate(headers, command.expectedCartVersion, kind === "cart" && command.quantity > 0, async (client, cart) => {
        if (command.quantity === 0) { await client.query("DELETE FROM cart_items WHERE cart_id=$1 AND variant_id=$2", [cart.id, variantId]); return; }
        // 0039: the pre-order cart only changes the quantity of its one product (Pre-order starts it).
        if (kind === "preorder" && await lineQuantity(client, cart.id, variantId) === null) singleProduct();
        // 0037: a staff-offer line keeps the offered quantity (remove it, or ask for a new offer).
        if ((await client.query("SELECT 1 FROM cart_items WHERE cart_id=$1 AND variant_id=$2 AND offer_id IS NOT NULL", [cart.id, variantId])).rowCount) requestOnly();
        const offer = await offerFor(client, variantId), existing = await lineQuantity(client, cart.id, variantId);
        // 0039 review: a regular-cart line that turned into a pre-order (its stock sold out) cannot be raised either.
        if (kind === "cart" && offer.availability === "preorder" && command.quantity > (existing ?? 0)) refusePreorderLine();
        if (command.quantity > (existing ?? 0)) canHold(offer, command.quantity);
        if (existing === null && await lineCount(client, cart.id) >= MAX_CART_LINES) cartFull();
        await writeLine(client, cart.id, variantId, command.quantity, offer.amount);
      }, kind);
    },

    /** 0039 (owner 2026-12-06): the Pre-order button. The shopper's pre-order cart now holds exactly this product
     *  (anything there before is replaced); the regular cart is not touched. */
    async startPreorder(headers: Headers, input: unknown): Promise<CartResult> {
      const command = parse(startInput, input);
      return mutate(headers, null, true, async (client, cart) => {
        const offer = await offerFor(client, command.variantId);
        if (offer.availability !== "preorder" && offer.availability !== "preorder_full") notPreorder();
        canHold(offer, command.quantity);
        await client.query("DELETE FROM cart_items WHERE cart_id=$1", [cart.id]);
        await writeLine(client, cart.id, command.variantId, command.quantity, offer.amount);
      }, "preorder");
    },

    /** 0037: a customer asks for a request-only model (the Request button). */
    async request(headers: Headers, input: unknown): Promise<{ requestId: string }> {
      const who = await actor(headers);
      return createRequest(database.pool, { userId: who.userId }, input);
    },

    /** 0037: puts a live staff offer (request-only model) into the cart at the agreed price and quantity. */
    async addOfferLine(headers: Headers, input: unknown): Promise<CartResult> {
      const body = input as { token?: unknown } | null;
      if (!body || typeof body !== "object" || Object.keys(body).some(key => key !== "token") || typeof body.token !== "string" || !OFFER_TOKEN.test(body.token)) invalid();
      const token = (body as { token: string }).token;
      return mutate(headers, null, true, async (client, cart) => {
        const live = await lockLiveOffer(client, token);
        const existing = await lineQuantity(client, cart.id, live.variantId);
        if (existing === null && await lineCount(client, cart.id) >= MAX_CART_LINES) cartFull();
        await client.query(`INSERT INTO cart_items(cart_id,variant_id,quantity,offer_id) VALUES($1,$2,$3,$4)
          ON CONFLICT (cart_id,variant_id) DO UPDATE SET quantity=EXCLUDED.quantity,offer_id=EXCLUDED.offer_id,seen_unit_price_minor=NULL,updated_at=clock_timestamp()`,
          [cart.id, live.variantId, live.quantity, live.requestId]);
      });
    },

    async clear(headers: Headers, input: unknown): Promise<CartResult> {
      const command = parse(versionInput, input);
      return mutate(headers, command.expectedCartVersion, false, async (client, cart) => { await client.query("DELETE FROM cart_items WHERE cart_id=$1", [cart.id]); });
    },

    // The shopper has seen the current prices; price-change notices stop until a price moves again.
    async acknowledge(headers: Headers, input: unknown): Promise<CartResult> {
      const command = parse(versionInput, input);
      return mutate(headers, command.expectedCartVersion, false, async (client, cart) => {
        const lines = (await client.query<{ variant_id: string }>("SELECT variant_id FROM cart_items WHERE cart_id=$1 ORDER BY variant_id", [cart.id])).rows;
        const current = await offers(client, lines.map(line => line.variant_id));
        for (const line of lines) {
          const amount = current.get(line.variant_id)?.amount;
          if (amount != null) await client.query("UPDATE cart_items SET seen_unit_price_minor=$3 WHERE cart_id=$1 AND variant_id=$2 AND seen_unit_price_minor IS DISTINCT FROM $3::bigint", [cart.id, line.variant_id, amount]);
        }
      });
    },

    // Task 13B: an immutable server quote for the shopper's current cart revision. Only the cart
    // version, delivery address, display currency and an optional coupon code are accepted; every
    // amount is computed on the server and the payable currency is always KZT.
    async quote(headers: Headers, input: unknown, kind: CartKind = "cart"): Promise<CheckoutQuoteDTO> {
      const payment = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>).paymentCurrency : undefined;
      if (payment !== undefined && payment !== "KZT") throw new AuthFailure("UNSUPPORTED_CURRENCY", 400, "Payment is accepted in KZT only");
      // M8.5: delivery is Kazakhstan only. A typed address gets the clear country/region reason
      // before the strict schema, and its region is stored as a kz-regions code.
      const inline = inlineAddressOf(input);
      const kz = inline ? checkKzAddress(inline) : null;
      if (kz && !kz.ok) invalid(kz.message);
      const command = parse(quoteInput, input), who = await actor(headers);
      let delivery: DeliverySnapshot;
      if (command.delivery.kind === "inline") delivery = { ...command.delivery.address, countryCode: DELIVERY_COUNTRY, ...(kz?.ok ? { region: kz.value.region } : {}) };
      else if (command.delivery.kind === "pickup") {
        const store = await readStorePickup(database.pool);
        if (!store.enabled) throw new AuthFailure("PICKUP_UNAVAILABLE", 409, "Store pickup is not available right now; choose delivery");
        // The order address is the store (older images show it as the delivery address); pickup carries the full copy.
        delivery = { recipientName: command.delivery.contact.recipientName, phone: command.delivery.contact.phone, countryCode: DELIVERY_COUNTRY, city: "Almaty", region: "almaty",
          line1: `${store.name.ru}, ${store.address.ru}`.slice(0, 300), pickup: pickupSnapshotOf(store) };
      } else {
        if (!who.userId) throw new AuthFailure("UNAUTHENTICATED", 401, "Sign in to use a saved address");
        const saved = (await database.pool.query<{ version: number; recipient_name: string; phone: string; country_code: string; city: string; line1: string; line2: string | null; region: string | null; postal_code: string | null }>(
          "SELECT version,recipient_name,phone,country_code,city,line1,line2,region,postal_code FROM customer_addresses WHERE id=$1 AND user_id=$2", [command.delivery.addressId, who.userId])).rows[0];
        if (!saved) throw new AuthFailure("NOT_FOUND", 404, "Not found");
        if (saved.version !== command.delivery.version) conflict();
        // Older saved addresses may be outside Kazakhstan: they must be edited in the account first.
        if (saved.country_code !== DELIVERY_COUNTRY) throw new AuthFailure("ADDRESS_NOT_DELIVERABLE", 400, "We deliver only within Kazakhstan; edit this saved address in your account to ship in Kazakhstan");
        const region = resolveKzRegion(saved.region)?.code ?? (saved.region || findKzCityAnywhere(saved.city)?.region.code || null);
        delivery = { addressId: command.delivery.addressId, addressVersion: saved.version, recipientName: saved.recipient_name, phone: saved.phone, countryCode: DELIVERY_COUNTRY, city: saved.city, line1: saved.line1,
          ...(saved.line2 ? { line2: saved.line2 } : {}), ...(region ? { region } : {}), ...(saved.postal_code ? { postalCode: saved.postal_code } : {}) };
      }
      return transaction(async client => {
        const cart = await loadCart(client, who, true, kind);
        if ((cart?.version ?? 0) !== command.cartVersion) conflict();
        if (!cart) throw new AuthFailure("CART_EMPTY", 409, "Your cart is empty");
        // 0039 review (owner rule): the regular cart never checks out a pre-order line — an older cart, or a line whose
        // stock sold out after it was added. The cart page offers to buy it on its own (Pre-order this item).
        if (kind === "cart") {
          const lines = (await client.query<{ variant_id: string }>("SELECT variant_id FROM cart_items WHERE cart_id=$1 AND offer_id IS NULL", [cart.id])).rows;
          const current = await offers(client, lines.map(line => line.variant_id));
          if (lines.some(line => current.get(line.variant_id)?.availability === "preorder")) refusePreorderLine();
        }
        const quote = await createQuote(client, { cartId: cart.id, cartVersion: cart.version, userId: who.userId },
          { market, displayCurrency: command.displayCurrency, couponCode: command.couponCode ?? null, delivery }, quoteTtlSeconds);
        return { ...quote, paymentMethod: (await offeredMethods(client, who.staff && who.userId !== null))[0] };
      });
    },

    // Task 14A: places one order for the actor's quoted cart revision (demo, sandbox or manual, Task 3.1, D03a).
    // The idempotency key comes from the Idempotency-Key header; a retried key returns the same order.
    // A sandbox order (D03a demo purchase) is captured right after it committed; if that step fails, the
    // error is returned and a retry with the same key captures the same order once (worker reconciliation
    // would also complete it). A demo order is captured inside placeOrder (Task 3.2).
    async checkout(headers: Headers, idempotencyKey: string, input: unknown, kind: CartKind = "cart"): Promise<CheckoutResultDTO> {
      const who = await actor(headers);
      // Review 2026-12-06: a regular-cart line that turned into a pre-order after the quote (sold out meanwhile) is not
      // bought here either (the same rule as quote()).
      if (kind === "cart") {
        const cart = await loadCart(database.pool, who, false);
        if (cart) {
          const lines = (await database.pool.query<{ variant_id: string }>("SELECT variant_id FROM cart_items WHERE cart_id=$1 AND offer_id IS NULL", [cart.id])).rows;
          const current = await offers(database.pool, lines.map(line => line.variant_id));
          if (lines.some(line => current.get(line.variant_id)?.availability === "preorder")) refusePreorderLine();
        }
      }
      const placed = await placeOrder(database.pool, secret, { userId: who.userId, guestTokenHash: who.userId ? null : hashFor(who, kind), staff: who.staff }, idempotencyKey, input,
        { clientAddress: clientAddress?.(headers) ?? null, cartStatus: STATUS[kind], ...(payments ? { payments } : {}) });
      // Owner 2026-12-15: a card order opens its FreedomPay session right now, so the shopper is sent to the payment page
      // in the same response. If FreedomPay is slow or down the order still stands: the worker job retries the session
      // and the receipt polls until the payment page address is there.
      if (payments?.get("freedompay") && placed.paymentMode === "live" && placed.status === "pending_payment" && !placed.paymentRedirectUrl) {
        const attempt = (await database.pool.query<{ id: string }>("SELECT id FROM payment_attempts WHERE order_id=$1 AND provider='freedompay' AND status='created' ORDER BY created_at DESC,id DESC LIMIT 1", [placed.orderId])).rows[0];
        if (attempt) {
          try { await startPaymentSession(database.pool, payments, attempt.id); }
          catch (error) { console.error(`[payments] FreedomPay session for order ${placed.orderNumber} did not start now; the worker retries:`, error instanceof Error ? error.message : error); }
          return { ...placed, paymentRedirectUrl: await pendingPaymentRedirect(database.pool, placed.orderId) };
        }
      }
      if (placed.paymentMode !== "sandbox" || !payments) return placed;
      await captureSandboxOrder(database.pool, payments, placed.orderId);
      const now = (await database.pool.query<{ order_status: CheckoutResultDTO["status"]; payment_status: string }>("SELECT order_status,payment_status FROM orders WHERE id=$1", [placed.orderId])).rows[0];
      return now ? { ...placed, status: now.order_status, paymentState: now.payment_status === "paid" ? "captured" : placed.paymentState } : placed;
    },

    // Task 14A: the polling contract after checkout (owning session, or a guest status token).
    async checkoutStatus(headers: Headers, input: unknown): Promise<CheckoutStatusDTO> {
      const who = await actor(headers);
      return readCheckoutStatus(database.pool, { userId: who.userId, guestTokenHash: null }, input);
    },

    // One-time import of a browser-stored cart. Ids are variant ids or product keys; names and prices
    // are not accepted. A repeated import keeps the larger quantity, so a retry never doubles a line.
    async importLegacy(headers: Headers, input: unknown): Promise<CartResult> {
      const command = parse(importInput, input), notices: Notice[] = [], wanted = new Map<string, number>();
      const pool = database.pool;
      for (const item of command.items) {
        let variantId: string | null = null;
        try { variantId = UUID.test(item.id) ? item.id : PRODUCT_KEY.test(item.id) ? await variantForKey(pool, item.id) : null; } catch { variantId = null; }
        const offer = variantId ? (await offers(pool, [variantId])).get(variantId) : undefined;
        // 0039: pre-order products are bought on their own, never imported into the regular cart.
        if (!variantId || !offer || offer.amount === null || offer.availability === "preorder") { notices.push({ code: "item_unavailable", variantId: item.id }); continue; }
        wanted.set(variantId, Math.max(wanted.get(variantId) ?? 0, item.quantity));
      }
      if (!wanted.size) { const result = await getCart(headers); return { ...result, cart: { ...result.cart, notices: [...result.cart.notices, ...notices] } }; }
      return mutate(headers, null, true, async (client, cart) => {
        const current = await offers(client, [...wanted.keys()]);
        let count = await lineCount(client, cart.id);
        for (const [variantId, imported] of wanted) {
          const offer = current.get(variantId);
          if (!offer || offer.amount === null || offer.availability === "preorder") { notices.push({ code: "item_unavailable", variantId }); continue; }
          const existing = await lineQuantity(client, cart.id, variantId);
          if (existing === null && count >= MAX_CART_LINES) { notices.push({ code: "quantity_adjusted", variantId }); continue; }
          if (existing === null) count++;
          if (existing === null || imported > existing) await writeLine(client, cart.id, variantId, imported, offer.amount);
        }
        return notices;
      });
    },

    // Folds the guest cart into the account cart exactly once. The guest row lock serialises retries
    // and concurrent calls; a guest cart that is no longer active (already merged, by anyone) adds
    // nothing. The guest capability is retired either way.
    async merge(headers: Headers): Promise<CartResult> {
      const who = await actor(headers);
      if (!who.userId) throw new AuthFailure("UNAUTHENTICATED", 401, "Sign in is required");
      if (!who.tokenHash) return { cart: await view(database.pool, who, await loadCart(database.pool, who, false)) };
      return transaction(async client => {
        // 0039: a guest pre-order cart becomes the account's pre-order cart (its one product replaces the account's).
        const guestPre = await loadCart(client, { userId: null, token: who.token, tokenHash: who.tokenHash }, true, "preorder");
        if (guestPre) {
          let accountPre = await loadCart(client, who, true, "preorder"), createdPre = false;
          if (!accountPre) { const made = await createCart(client, who, "preorder"); accountPre = made.cart; createdPre = made.inserted; }
          await client.query("DELETE FROM cart_items WHERE cart_id=$1", [accountPre.id]);
          await client.query("INSERT INTO cart_items(cart_id,variant_id,quantity,seen_unit_price_minor) SELECT $2,variant_id,quantity,seen_unit_price_minor FROM cart_items WHERE cart_id=$1 AND offer_id IS NULL", [guestPre.id, accountPre.id]);
          await client.query("UPDATE carts SET status='merged',merged_into_cart_id=$2,updated_at=clock_timestamp() WHERE id=$1", [guestPre.id, accountPre.id]);
          if (!createdPre) await client.query(`UPDATE carts SET version=version+1,expires_at=clock_timestamp()+interval '${ACCOUNT_TTL}',updated_at=clock_timestamp() WHERE id=$1`, [accountPre.id]);
        }
        const guest = await loadCart(client, { userId: null, token: who.token, tokenHash: who.tokenHash }, true);
        if (!guest) return { cart: await view(client, who, await loadCart(client, who, false)), cookie: { clear: true } };
        let account = await loadCart(client, who, true), created = false;
        if (!account) { const made = await createCart(client, who); account = made.cart; created = made.inserted; }
        const notices: Notice[] = [];
        const lines = (await client.query<{ variant_id: string; quantity: number; offer_id: string | null }>("SELECT variant_id,quantity,offer_id FROM cart_items WHERE cart_id=$1 ORDER BY variant_id", [guest.id])).rows;
        const current = await offers(client, lines.map(line => line.variant_id));
        let count = await lineCount(client, account.id);
        for (const line of lines) {
          // 0037: a staff-offer line moves as it is (agreed price, offered quantity), replacing the account's line.
          if (line.offer_id) {
            if (await lineQuantity(client, account.id, line.variant_id) === null) count++;
            await client.query(`INSERT INTO cart_items(cart_id,variant_id,quantity,offer_id) VALUES($1,$2,$3,$4)
              ON CONFLICT (cart_id,variant_id) DO UPDATE SET quantity=EXCLUDED.quantity,offer_id=EXCLUDED.offer_id,seen_unit_price_minor=NULL,updated_at=clock_timestamp()`, [account.id, line.variant_id, line.quantity, line.offer_id]);
            continue;
          }
          const offer = current.get(line.variant_id);
          // 0039 review: a pre-order line never moves into the account's regular cart (pre-orders are bought on their own).
          if (!offer || offer.amount === null || offer.availability === "preorder") { notices.push({ code: "item_unavailable", variantId: line.variant_id }); continue; }
          const existing = await lineQuantity(client, account.id, line.variant_id);
          if (existing === null && count >= MAX_CART_LINES) { notices.push({ code: "quantity_adjusted", variantId: line.variant_id }); continue; }
          if (existing === null) count++;
          const total = (existing ?? 0) + line.quantity, next = Math.min(MAX_LINE_QUANTITY, total);
          if (next < total) notices.push({ code: "quantity_adjusted", variantId: line.variant_id });
          await writeLine(client, account.id, line.variant_id, next, offer.amount);
        }
        await client.query("UPDATE carts SET status='merged',merged_into_cart_id=$2,updated_at=clock_timestamp() WHERE id=$1", [guest.id, account.id]);
        const updated = created ? account : (await client.query<CartRow>(`UPDATE carts SET version=version+1,expires_at=clock_timestamp()+interval '${ACCOUNT_TTL}',updated_at=clock_timestamp() WHERE id=$1 RETURNING id,version,expires_at`, [account.id])).rows[0];
        return { cart: await view(client, who, updated, notices), cookie: { clear: true } };
      });
    },
  };
}

export type CartService = ReturnType<typeof createCartService>;
