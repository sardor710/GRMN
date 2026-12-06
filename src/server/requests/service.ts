import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AuthFailure } from "../auth/config.ts";

// Owner 2026-12-04 (plan F5): request-only models. A customer sends a request (Request button); staff call, agree the
// price and delivery time, and make a 72 h offer. The offer link (/<lang>/pay/<token>) puts the variant into the
// visitor's cart at the agreed price; the normal checkout places and pays the order (demo provider until Freedom Pay),
// and the request becomes 'paid' with the order. Only the SHA-256 of the offer token is stored.
export const OFFER_HOURS = 72;
export type RequestStatus = "new" | "contacted" | "offered" | "paid" | "declined";
export interface PurchaseRequestDTO {
  id: string; status: RequestStatus; createdAt: string; updatedAt: string; version: number;
  contactName: string; contactPhone: string; userId: string | null; staffNote: string;
  product: { id: string; name: string; productCode: string; image: string | null }; variant: { id: string; sku: string; name: string | null };
  offer: { unitPriceMinor: string; quantity: number; deliveryText: string | null; expiresAt: string; expired: boolean } | null;
  /** The order placed through the offer; `paid` once its payment is captured. */
  order: { id: string; orderNumber: string; paid: boolean } | null;
}
export interface OfferViewDTO {
  state: "valid" | "expired" | "paid" | "unavailable";
  productName?: string; productCode?: string; variantName?: string | null; sku?: string; image?: string | null;
  unitPriceMinor?: string; quantity?: number; deliveryText?: string | null; expiresAt?: string;
}
type Authorize = (headers: Headers, permission: "orders:read" | "orders:fulfill") => Promise<{ userId: string }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const OFFER_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const PHONE = /^\+[1-9][0-9]{7,14}$/;
const fail = (code: string, status: number, message: string): never => { throw new AuthFailure(code, status, message); };
const invalid = (message = "Invalid or unknown fields"): never => fail("INVALID_INPUT", 400, message);
const notFound = (): never => fail("NOT_FOUND", 404, "Not found");
export const offerTokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

const createInput = z.strictObject({
  variantId: z.string().regex(UUID),
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().regex(PHONE).optional(),
}).refine(value => (value.name === undefined) === (value.phone === undefined), "Name and phone go together");
const listInput = z.strictObject({ status: z.enum(["new", "contacted", "offered", "paid", "declined", "open"]).optional() });
const versioned = { requestId: z.string().regex(UUID), expectedVersion: z.number().int().min(1) };
const offerInput = z.strictObject({
  ...versioned,
  unitPriceMinor: z.string().regex(/^[1-9][0-9]{0,11}$/),
  quantity: z.number().int().min(1).max(99),
  deliveryText: z.string().trim().max(200).optional(),
});
const noteInput = z.strictObject({ ...versioned, note: z.string().max(2000) });
const plainInput = z.strictObject(versioned);

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  return result.success ? result.data : invalid(result.error.issues[0]?.message);
}
async function inTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query("BEGIN"); const value = await work(client); await client.query("COMMIT"); return value; }
  catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

// 0037 review: a request whose order was cancelled or expired unpaid is open again (shown as contacted; a new offer can be made).
const EFFECTIVE_STATUS = "CASE WHEN r.status='paid' AND o.order_status='cancelled' THEN 'contacted' ELSE r.status END";
const REQUEST_SQL = `SELECT r.id,${EFFECTIVE_STATUS} AS status,o.payment_status AS order_payment_status,r.created_at,r.updated_at,r.version,r.contact_name,r.contact_phone,r.user_id,r.staff_note,
  r.offer_unit_price_minor::text AS offer_price,r.offer_quantity,r.offer_delivery_text,r.offer_expires_at,(r.offer_expires_at<=now()) AS offer_expired,
  p.id AS product_id,p.name AS product_name,p.product_code,v.id AS variant_id,v.sku,v.name AS variant_name,o.id AS order_id,o.order_number,
  COALESCE((SELECT COALESCE(m.source_path,m.storage_key) FROM product_media pm JOIN media_assets m ON m.id=pm.media_id WHERE pm.product_id=p.id AND (pm.variant_id=v.id OR pm.variant_id IS NULL) AND m.status='ready' AND m.visibility='public' AND m.kind='image' ORDER BY (pm.variant_id IS NOT NULL) DESC,pm.is_primary DESC,pm.position,pm.id LIMIT 1),p.legacy_content->>'image') AS image
 FROM purchase_requests r JOIN products p ON p.id=r.product_id JOIN product_variants v ON v.id=r.variant_id LEFT JOIN orders o ON o.id=r.order_id`;
type RequestRow = Record<string, unknown> & { id: string; status: RequestStatus; created_at: Date; updated_at: Date; version: number; offer_expires_at: Date | null };
function dto(row: RequestRow): PurchaseRequestDTO {
  return {
    id: row.id, status: row.status, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(), version: row.version,
    contactName: String(row.contact_name), contactPhone: String(row.contact_phone), userId: (row.user_id as string | null) ?? null, staffNote: String(row.staff_note ?? ""),
    product: { id: String(row.product_id), name: String(row.product_name), productCode: String(row.product_code), image: (row.image as string | null) ?? null },
    variant: { id: String(row.variant_id), sku: String(row.sku), name: (row.variant_name as string | null) ?? null },
    offer: row.offer_price && row.offer_expires_at ? { unitPriceMinor: String(row.offer_price), quantity: Number(row.offer_quantity), deliveryText: (row.offer_delivery_text as string | null) ?? null, expiresAt: row.offer_expires_at.toISOString(), expired: Boolean(row.offer_expired) } : null,
    order: row.order_id && row.status === "paid" ? { id: String(row.order_id), orderNumber: String(row.order_number), paid: ["paid", "partially_refunded"].includes(String(row.order_payment_status)) } : null,
  };
}
async function readRequest(db: Pick<Pool, "query">, id: string): Promise<PurchaseRequestDTO> {
  const row = (await db.query<RequestRow>(`${REQUEST_SQL} WHERE r.id=$1`, [id])).rows[0];
  return row ? dto(row) : notFound();
}

/** Storefront: a customer asks for a request-only model. Signed-in customers may omit name and phone (taken from the account). */
export async function createRequest(pool: Pool, actor: { userId: string | null }, input: unknown): Promise<{ requestId: string }> {
  const command = parse(createInput, input);
  return inTransaction(pool, async client => {
    const variant = (await client.query<{ product_id: string; request_only: boolean; sellable: boolean }>(
      "SELECT v.product_id,v.request_only,(v.status='active' AND p.status='published') AS sellable FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=$1", [command.variantId])).rows[0];
    if (!variant || !variant.sellable) notFound();
    if (!variant!.request_only) fail("NOT_REQUEST_ONLY", 409, "This model can be bought directly");
    let name = command.name ?? null, phone = command.phone ?? null;
    if (!name && actor.userId) {
      const account = (await client.query<{ name: string | null; phone: string | null }>("SELECT name,phone_number AS phone FROM users WHERE id=$1", [actor.userId])).rows[0];
      if (account?.phone && PHONE.test(account.phone)) { phone = account.phone; name = account.name?.trim() || account.phone; }
    }
    if (!name || !phone) fail("CONTACT_REQUIRED", 400, "Leave your name and phone number");
    // One open request per phone and variant: a repeat click returns the same request instead of piling up.
    const open = (await client.query<{ id: string }>("SELECT id FROM purchase_requests WHERE variant_id=$1 AND contact_phone=$2 AND status IN ('new','contacted') LIMIT 1", [command.variantId, phone])).rows[0];
    if (open) return { requestId: open.id };
    const id = randomUUID();
    await client.query("INSERT INTO purchase_requests(id,product_id,variant_id,user_id,contact_name,contact_phone) VALUES($1,$2,$3,$4,$5,$6)",
      [id, variant!.product_id, command.variantId, actor.userId, (name as string).slice(0, 120), phone]);
    return { requestId: id };
  });
}

/** Storefront: what an offer link shows. Never throws for an unknown token (state "unavailable"). */
export async function readOffer(db: Pick<Pool, "query">, token: string): Promise<OfferViewDTO> {
  if (!OFFER_TOKEN.test(token)) return { state: "unavailable" };
  const row = (await db.query<RequestRow>(`${REQUEST_SQL} WHERE r.offer_token_hash=$1`, [offerTokenHash(token)])).rows[0];
  if (!row) return { state: "unavailable" };
  const view = dto(row);
  const base = { productName: view.product.name, productCode: view.product.productCode, variantName: view.variant.name, sku: view.variant.sku, image: view.product.image };
  if (view.status === "paid") return { state: "paid", ...base };
  if (view.status !== "offered" || !view.offer) return { state: "unavailable" };
  return { state: view.offer.expired ? "expired" : "valid", ...base, unitPriceMinor: view.offer.unitPriceMinor, quantity: view.offer.quantity, deliveryText: view.offer.deliveryText, expiresAt: view.offer.expiresAt };
}

/** The live offer behind a token, locked, for putting it into a cart. */
export async function lockLiveOffer(client: PoolClient, token: string): Promise<{ requestId: string; variantId: string; quantity: number }> {
  if (!OFFER_TOKEN.test(token)) notFound();
  const row = (await client.query<{ id: string; variant_id: string; offer_quantity: number; live: boolean; status: string }>(
    "SELECT id,variant_id,offer_quantity,(offer_expires_at>now()) AS live,status FROM purchase_requests WHERE offer_token_hash=$1 FOR UPDATE", [offerTokenHash(token)])).rows[0];
  if (!row) notFound();
  if (row!.status === "paid") fail("OFFER_USED", 409, "This offer has already been paid");
  if (row!.status !== "offered" || !row!.live) fail("OFFER_EXPIRED", 409, "This payment link has expired; ask us for a new one");
  return { requestId: row!.id, variantId: row!.variant_id, quantity: row!.offer_quantity };
}

export function createRequestsService({ pool, authorize, baseURL, now = () => new Date() }: { pool: Pool; authorize: Authorize; baseURL: string; now?: () => Date }) {
  const audit = (client: PoolClient, actor: string, action: string, id: string, changes: Record<string, unknown>) =>
    client.query("INSERT INTO audit_events(id,actor_user_id,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,$2,$3,'purchase_request',$4,$5,$6)",
      [randomUUID(), actor, action, id, `${action}:${randomUUID()}`, JSON.stringify(changes)]);
  async function locked(client: PoolClient, requestId: string, expectedVersion: number) {
    const row = (await client.query<{ status: RequestStatus; version: number }>(
      `SELECT ${EFFECTIVE_STATUS} AS status,r.version FROM purchase_requests r LEFT JOIN orders o ON o.id=r.order_id WHERE r.id=$1 FOR UPDATE OF r`, [requestId])).rows[0] ?? notFound();
    if (row!.version !== expectedVersion) fail("VERSION_CONFLICT", 409, "This request changed; reload and try again");
    return row!;
  }
  const links = (token: string) => ({ ru: `${baseURL}/ru/pay/${token}`, kk: `${baseURL}/kz/pay/${token}`, en: `${baseURL}/en/pay/${token}` });
  return {
    async list(headers: Headers, input: unknown): Promise<{ items: PurchaseRequestDTO[]; counts: Record<RequestStatus, number> }> {
      await authorize(headers, "orders:read");
      const { status } = parse(listInput, input);
      const where = status === "open" ? `WHERE ${EFFECTIVE_STATUS} IN ('new','contacted','offered')` : status ? `WHERE ${EFFECTIVE_STATUS}=$1` : "";
      const rows = (await pool.query<RequestRow>(`${REQUEST_SQL} ${where} ORDER BY r.created_at DESC LIMIT 300`, status && status !== "open" ? [status] : [])).rows;
      const counts = { new: 0, contacted: 0, offered: 0, paid: 0, declined: 0 } as Record<RequestStatus, number>;
      for (const row of (await pool.query<{ status: RequestStatus; n: number }>(`SELECT ${EFFECTIVE_STATUS} AS status,count(*)::int AS n FROM purchase_requests r LEFT JOIN orders o ON o.id=r.order_id GROUP BY 1`)).rows) counts[row.status] = row.n;
      return { items: rows.map(dto), counts };
    },
    async markContacted(headers: Headers, input: unknown): Promise<PurchaseRequestDTO> {
      const principal = await authorize(headers, "orders:fulfill");
      const command = parse(plainInput, input);
      await inTransaction(pool, async client => {
        const row = await locked(client, command.requestId, command.expectedVersion);
        if (row.status !== "new") fail("REQUEST_STATE", 409, "Only a new request can be marked as contacted");
        await client.query("UPDATE purchase_requests SET status='contacted',version=version+1,updated_at=now() WHERE id=$1", [command.requestId]);
        await audit(client, principal.userId, "request.contacted", command.requestId, {});
      });
      return readRequest(pool, command.requestId);
    },
    async note(headers: Headers, input: unknown): Promise<PurchaseRequestDTO> {
      const principal = await authorize(headers, "orders:fulfill");
      const command = parse(noteInput, input);
      await inTransaction(pool, async client => {
        await locked(client, command.requestId, command.expectedVersion);
        // The version is the offer's price version (quoted carts compare it), so a note leaves it alone.
        await client.query("UPDATE purchase_requests SET staff_note=$2,updated_at=now() WHERE id=$1", [command.requestId, command.note]);
        await audit(client, principal.userId, "request.note", command.requestId, {});
      });
      return readRequest(pool, command.requestId);
    },
    /** Confirms the agreed price, quantity and delivery time; returns the 72 h payment links (shown once, then only re-made). */
    async offer(headers: Headers, input: unknown): Promise<{ request: PurchaseRequestDTO; links: { ru: string; kk: string; en: string } }> {
      const principal = await authorize(headers, "orders:fulfill");
      const command = parse(offerInput, input);
      const token = randomBytes(32).toString("base64url");
      await inTransaction(pool, async client => {
        const row = await locked(client, command.requestId, command.expectedVersion);
        if (row.status === "paid" || row.status === "declined") fail("REQUEST_STATE", 409, "This request is closed");
        await client.query(`UPDATE purchase_requests SET status='offered',offer_unit_price_minor=$2::bigint,offer_quantity=$3,offer_delivery_text=$4,offer_token_hash=$5,
            offer_expires_at=$6::timestamptz+make_interval(hours=>${OFFER_HOURS}),offer_created_by=$7,order_id=NULL,version=version+1,updated_at=now() WHERE id=$1`,
          [command.requestId, command.unitPriceMinor, command.quantity, command.deliveryText?.trim() || null, offerTokenHash(token), now().toISOString(), principal.userId]);
        // A cart still holding the old offer loses it (its price may differ).
        await client.query("DELETE FROM cart_items WHERE offer_id=$1 AND cart_id IN (SELECT id FROM carts WHERE status IN ('active','preorder'))", [command.requestId]);
        await audit(client, principal.userId, "request.offer", command.requestId, { unitPriceMinor: command.unitPriceMinor, quantity: command.quantity });
      });
      return { request: await readRequest(pool, command.requestId), links: links(token) };
    },
    async decline(headers: Headers, input: unknown): Promise<PurchaseRequestDTO> {
      const principal = await authorize(headers, "orders:fulfill");
      const command = parse(plainInput, input);
      await inTransaction(pool, async client => {
        const row = await locked(client, command.requestId, command.expectedVersion);
        if (row.status === "paid") fail("REQUEST_STATE", 409, "A paid request cannot be declined; cancel its order instead");
        await client.query("UPDATE purchase_requests SET status='declined',offer_token_hash=NULL,order_id=NULL,version=version+1,updated_at=now() WHERE id=$1", [command.requestId]);
        await client.query("DELETE FROM cart_items WHERE offer_id=$1 AND cart_id IN (SELECT id FROM carts WHERE status IN ('active','preorder'))", [command.requestId]);
        await audit(client, principal.userId, "request.declined", command.requestId, {});
      });
      return readRequest(pool, command.requestId);
    },
  };
}
export type RequestsService = ReturnType<typeof createRequestsService>;
