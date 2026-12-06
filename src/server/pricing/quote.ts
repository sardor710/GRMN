import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import type { PricedQuoteDTO, DeliveryAddress, DisplayCurrency, Money, QuoteLineDTO, UsdEquivalentDTO } from "../../contracts/commerce.ts";
import { AuthFailure } from "../auth/config.ts";
import type { PickupSnapshot } from "../../lib/pickup.ts";
import { allocate, percentageHalfUp, percentageOf, usdMinorFromKzt } from "./money.ts";
import { bestCampaign, expandCategoryIds, loadActiveCampaigns, targetMatches, type Target } from "./campaigns.ts";
import { isPromotionCustomer } from "../customers/groups.ts";
import { deliveryCharge, type DeliveryLine } from "./delivery.ts";
import { BALANCE_LATERAL, preorderRemaining, sellState } from "../inventory/outstanding.ts";

// Task 13B. Server quotes: every amount is recomputed here from the active KZT prices, admin
// markdown rules, at most one coupon code, and the store's active tax and shipping policy
// versions. Nothing the client sends is a price or a total. A quote is an immutable
// checkout_quotes row that expires; checkout (Task 14A) revalidates it before use. USD is a
// display-only snapshot from the admin rate version; the payable currency is always KZT.

export const QUOTE_TTL_SECONDS = 15 * 60;
const ZERO = BigInt(0);
type Queryable = Pick<PoolClient, "query">;

const fail = (code: string, status: number, message: string): never => { throw new AuthFailure(code, status, message); };
const stale = (): never => fail("QUOTE_STALE", 409, "Prices or policies changed; request a new quote");
const unquotable = (): never => fail("CART_NOT_QUOTABLE", 409, "Some items are unavailable in the requested quantity; review your cart");
const kzt = (amount: bigint): Money => ({ amountMinor: amount.toString(), currency: "KZT" });

/** 0033: `pickup` = the customer collects the order at this store (no shipping charge). */
export interface DeliverySnapshot extends DeliveryAddress { addressId?: string; addressVersion?: number; pickup?: PickupSnapshot }
export interface QuoteRequest { market: string; displayCurrency: DisplayCurrency; couponCode: string | null; delivery: DeliverySnapshot }
export interface QuoteCart { cartId: string; cartVersion: number; userId: string | null; /** A checkout attempt whose own coupon hold must not count against it (revalidation on retry). */ checkoutAttemptId?: string }

interface OfferRow { id: string; product_id: string; price_id: string | null; price_version: number | null; amount: string | null; offered: boolean; known: number; free: number; categories: string[]; delivery_mode: "free" | "fixed"; delivery_fee: string | null; preorder_used: number; preorder_enabled: boolean; preorder_limit: number | null; request_only: boolean }
interface PromotionRow { id: string; version: number; kind: "fixed" | "percentage"; fixed: string | null; bps: number | null; scope: "all" | "categories" | "variants"; stackable: boolean; variants: string[]; products: string[]; categories: string[];
  code: string; status: string; live: boolean; minimum: string; usage_limit: number | null; per_customer_limit: number | null; legacy_used: number; used_total: number; used_by_user: number; customer_restricted: boolean }
/** 0034: the automatic campaign that priced a line (one per line). */
export interface LineCampaign { id: string; version: number; code: string | null; name: string }

interface PricedLine {
  variantId: string; productId: string; quantity: number; priceId: string; priceVersion: number;
  baseUnit: bigint; markdownUnit: bigint; unit: bigint; markdownRules: string[]; campaign: LineCampaign | null;
  discount: bigint; tax: bigint; includedTax: bigint;
  /** 0037: 'stock' lines are reserved at checkout; 'preorder'/'request' lines are served from stock later. */
  supply: LineSupply;
  /** 0037: the purchase request whose offer priced this line. */
  offerId?: string;
}
export type LineSupply = "stock" | "preorder" | "request";
export interface PricedCart {
  lines: PricedLine[]; subtotal: bigint; discount: bigint; shipping: bigint; tax: bigint; includedTax: bigint; total: bigint;
  coupon: { promotionId: string; code: string; version: number; discountMinor: string } | null;
  /** 0034: campaign savings per campaign code (shown as discount lines and recorded on the order). */
  campaigns: { code: string; name: string; amountMinor: string }[];
  policyVersions: { pricing: string; tax: string; shipping: string; promotion: string | null; markdowns: string[]; exchangeRate: string | null };
  /** What the tax and shipping amounts were computed from, so a quote is reproducible on its own. */
  policies: {
    taxPolicy: { id: string; version: number; mode: "inclusive" | "exclusive"; rateBps: number; countryCode: string | null };
    shippingPolicy: { id: string; version: number; rateId: string; rateKey: string; zoneId: string; bandMinor: string; freeFromMinor: string | null; fixedFeesMinor?: string };
  };
  usd: { currency: "USD"; amountMinor: string; rateId: string; rateVersion: number; kztPerUsd: string; rateUpdatedAt: string; rounding: "half_up" } | null;
  cartHash: string;
}

const OFFERS_SQL = `SELECT v.id,v.product_id,pr.id AS price_id,pr.version AS price_version,pr.amount_minor::text AS amount,
 (p.status='published' AND v.status='active' AND NOT EXISTS(SELECT 1 FROM product_options po WHERE po.product_id=p.id AND NOT EXISTS(SELECT 1 FROM variant_option_values vo WHERE vo.variant_id=v.id AND vo.option_id=po.id))) AS offered,
 balance.known,balance.free,balance.preorder_used,v.preorder_enabled,v.preorder_limit,v.request_only,p.delivery_mode,p.delivery_fee_minor::text AS delivery_fee,
 COALESCE((SELECT array_agg(pc.category_id::text ORDER BY pc.category_id) FROM product_categories pc WHERE pc.product_id=p.id),'{}'::text[]) AS categories
 FROM product_variants v JOIN products p ON p.id=v.product_id
 LEFT JOIN prices pr ON pr.variant_id=v.id AND pr.is_active AND pr.currency='KZT' AND pr.market=$2
 ${BALANCE_LATERAL}
 WHERE v.id=ANY($1::uuid[])`;

// Usage counts are advisory here (early feedback); the atomic check is the redemption trigger at
// checkout. A reservation past its hold no longer counts, as reserveCouponQuota expires it first.
const PROMOTION_SQL = `SELECT p.id,p.version,p.code,p.kind,p.fixed_minor::text AS fixed,p.percentage_bps AS bps,p.scope,p.stackable,p.status,
 (p.status='active' AND p.currency='KZT' AND (p.starts_at IS NULL OR p.starts_at<=now()) AND (p.ends_at IS NULL OR p.ends_at>now())) AS live,
 p.minimum_spend_minor::text AS minimum,p.usage_limit,p.per_customer_limit,p.legacy_used_count AS legacy_used,
 COALESCE((SELECT array_agg(x.variant_id::text) FROM promotion_variants x WHERE x.promotion_id=p.id),'{}'::text[]) AS variants,
 COALESCE((SELECT array_agg(x.product_id::text) FROM promotion_products x WHERE x.promotion_id=p.id),'{}'::text[]) AS products,
 COALESCE((SELECT array_agg(x.category_id::text) FROM promotion_categories x WHERE x.promotion_id=p.id),'{}'::text[]) AS categories,p.customer_restricted,
 (SELECT count(*)::int FROM promotion_redemptions r WHERE r.promotion_id=p.id AND r.checkout_attempt_id IS DISTINCT FROM $3::uuid AND (r.status='used' OR (r.status='reserved' AND r.expires_at>clock_timestamp()))) AS used_total,
 (SELECT count(*)::int FROM promotion_redemptions r WHERE r.promotion_id=p.id AND $2::uuid IS NOT NULL AND r.user_id=$2::uuid AND r.checkout_attempt_id IS DISTINCT FROM $3::uuid AND (r.status='used' OR (r.status='reserved' AND r.expires_at>clock_timestamp()))) AS used_by_user
 FROM promotions p WHERE p.code=$1`;

const sha256 = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
// Key-order independent JSON (jsonb does not keep the insertion order of object keys).
const canonical = (value: unknown): string => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value !== null && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical((value as Record<string, unknown>)[key])).join(",") + "}"
  : JSON.stringify(value);

/** Prices a cart without writing. Throws 409 for an empty or unquotable cart, an invalid coupon or a missing policy. */
export async function priceCart(db: Queryable, cart: QuoteCart, request: QuoteRequest): Promise<PricedCart> {
  // 0037: a line bought through a live staff offer (request-only model) carries the agreed price and capped quantity.
  const items = (await db.query<{ variant_id: string; quantity: number; offer_id: string | null; offer_price: string | null; offer_version: number | null; offer_quantity: number | null }>(
    `SELECT ci.variant_id,ci.quantity,ci.offer_id,r.offer_unit_price_minor::text AS offer_price,r.version AS offer_version,r.offer_quantity
     FROM cart_items ci LEFT JOIN purchase_requests r ON r.id=ci.offer_id AND r.status='offered' AND r.offer_expires_at>now() AND r.variant_id=ci.variant_id
     WHERE ci.cart_id=$1 ORDER BY ci.created_at,ci.variant_id`, [cart.cartId])).rows;
  if (!items.length) fail("CART_EMPTY", 409, "Your cart is empty");
  const offers = new Map((await db.query<OfferRow>(OFFERS_SQL, [items.map(item => item.variant_id), request.market])).rows.map(row => [row.id, row]));

  // 1. Current KZT prices and automatic campaigns (0034: one campaign per item, the largest saving wins; never stacked).
  const campaigns = await loadActiveCampaigns(db as PoolClient), usedRules = new Set<string>();
  const deliveryLines: DeliveryLine[] = [];
  const lines: (PricedLine & { categories: string[] })[] = items.map(item => {
    const offer = offers.get(item.variant_id);
    if (item.offer_id) {
      // A staff offer: the agreed unit price, no campaign, never more than the offered quantity; stock is served later.
      if (!offer || !offer.offered || item.offer_price === null || item.quantity > (item.offer_quantity ?? 0)) fail("OFFER_EXPIRED", 409, "This payment link has expired; ask us for a new one");
      const o = offer as OfferRow, unit = BigInt(item.offer_price as string);
      deliveryLines.push({ mode: o.delivery_mode, feeMinor: o.delivery_fee === null ? null : BigInt(o.delivery_fee), quantity: item.quantity });
      return {
        variantId: item.variant_id, productId: o.product_id, quantity: item.quantity, priceId: `offer:${item.offer_id}`, priceVersion: item.offer_version as number,
        baseUnit: unit, markdownUnit: ZERO, unit, markdownRules: [], campaign: null,
        discount: ZERO, tax: ZERO, includedTax: ZERO, categories: o.categories, supply: "request" as const, offerId: item.offer_id,
      };
    }
    if (!offer || !offer.offered || offer.amount === null || offer.price_id === null) unquotable();
    const o = offer as OfferRow, baseUnit = BigInt(o.amount as string);
    // 0037: stock when free stock covers the line; at zero stock a pre-order within the open places; request-only
    // models are bought only through a staff offer (Task 17).
    const state = sellState({ zeroPrice: o.amount === "0", requestOnly: o.request_only, preorderEnabled: o.preorder_enabled, preorderLimit: o.preorder_limit, preorderUsed: o.preorder_used, known: o.known, free: o.free });
    const supply: LineSupply = state === "available" && o.free >= item.quantity ? "stock"
      : state === "preorder" && item.quantity <= preorderRemaining({ preorderLimit: o.preorder_limit, preorderUsed: o.preorder_used }) ? "preorder" : unquotable();
    deliveryLines.push({ mode: o.delivery_mode, feeMinor: o.delivery_fee === null ? null : BigInt(o.delivery_fee), quantity: item.quantity });
    const best = bestCampaign(campaigns, { variantId: item.variant_id, productId: o.product_id, categories: o.categories }, baseUnit);
    const markdownUnit = best ? best.offMinor : ZERO;
    const markdownRules = best ? [`${best.campaign.id}:v${best.campaign.version}`] : [];
    markdownRules.forEach(rule => usedRules.add(rule));
    return {
      variantId: item.variant_id, productId: o.product_id, quantity: item.quantity, priceId: o.price_id as string, priceVersion: o.price_version as number,
      baseUnit, markdownUnit, unit: baseUnit - markdownUnit, markdownRules,
      campaign: best ? { id: best.campaign.id, version: best.campaign.version, code: best.campaign.code, name: best.campaign.name } : null,
      discount: ZERO, tax: ZERO, includedTax: ZERO, categories: o.categories, supply,
    };
  });
  const net = (line: PricedLine) => line.unit * BigInt(line.quantity) - line.discount;

  // 2. At most one promo code. A combinable (stackable) code applies on top of campaign prices. A code that is not
  // combinable is compared in tenge (owner 2026-11-27): the code on its covered items at base price against the campaign
  // savings on those items; the larger saving wins. If the code wins, the campaign comes off the covered items only.
  let coupon: PricedCart["coupon"] = null, discount = ZERO;
  if (request.couponCode !== null) {
    const promotion = (await db.query<PromotionRow>(PROMOTION_SQL, [request.couponCode, cart.userId, cart.checkoutAttemptId ?? null])).rows[0];
    if (!promotion || !promotion.live) fail("COUPON_INVALID", 409, "This promo code is not valid");
    const p = promotion as PromotionRow;
    if ((p.per_customer_limit !== null || p.customer_restricted) && !cart.userId) fail("COUPON_SIGN_IN_REQUIRED", 409, "Sign in to use this promo code");
    if (p.customer_restricted && !(await isPromotionCustomer(db as PoolClient, p.id, cart.userId as string))) fail("COUPON_NOT_FOR_ACCOUNT", 409, "This promo code is not available for your account");
    const target: Target = { scope: p.scope, variantIds: new Set(p.variants), productIds: new Set(p.products),
      categoryIds: new Set(p.scope === "categories" ? await expandCategoryIds(db as PoolClient, p.categories) : []) };
    // 0037: a staff offer is a final agreed price: no promo code applies to it.
    const covered = lines.filter(line => line.supply !== "request" && targetMatches(target, line));
    if (!covered.length) fail("COUPON_NOT_APPLICABLE", 409, "This promo code does not apply to the items in your cart");
    const priceOf = (line: PricedLine) => (p.stackable ? line.unit : line.baseUnit) * BigInt(line.quantity);
    const coveredSubtotal = covered.reduce((sum, line) => sum + priceOf(line), ZERO);
    if (coveredSubtotal < BigInt(p.minimum)) fail("COUPON_MINIMUM_NOT_MET", 409, "Your cart does not reach this promo code's minimum spend");
    if (p.usage_limit !== null && p.legacy_used + p.used_total >= p.usage_limit) fail("COUPON_EXHAUSTED", 409, "This promo code has been fully used");
    if (p.per_customer_limit !== null && p.used_by_user >= p.per_customer_limit) fail("COUPON_LIMIT_REACHED", 409, "You have already used this promo code");
    discount = p.kind === "percentage" ? percentageOf(coveredSubtotal, p.bps as number) : BigInt(p.fixed as string);
    if (discount > coveredSubtotal) discount = coveredSubtotal;
    if (!p.stackable) {
      const campaignOnCovered = covered.reduce((sum, line) => sum + line.markdownUnit * BigInt(line.quantity), ZERO);
      if (discount <= campaignOnCovered) throw new AuthFailure("COUPON_NOT_BETTER", 409, "Your current discount is better than this promo code",
        undefined, { currentDiscountMinor: campaignOnCovered.toString(), codeDiscountMinor: discount.toString() });
      for (const line of covered) if (line.campaign) {
        line.markdownRules.forEach(rule => usedRules.delete(rule));
        Object.assign(line, { unit: line.baseUnit, markdownUnit: ZERO, markdownRules: [], campaign: null });
      }
      // A rule still used by an uncovered line stays in the policy versions.
      lines.forEach(line => line.markdownRules.forEach(rule => usedRules.add(rule)));
    }
    allocate(discount, covered.map(net)).forEach((share, index) => { covered[index].discount = share; });
    coupon = { promotionId: p.id, code: p.code, version: p.version, discountMinor: discount.toString() };
  }
  const subtotal = lines.reduce((sum, line) => sum + line.unit * BigInt(line.quantity), ZERO);
  const goods = subtotal - discount;

  // 3. The store's active, versioned tax and shipping policies. Nothing is assumed when they are missing.
  const settings = (await db.query<{ tax_id: string | null; shipping_id: string | null; free_from: string | null }>(
    "SELECT active_tax_configuration_id AS tax_id,active_shipping_policy_id AS shipping_id,free_shipping_threshold_minor::text AS free_from FROM store_settings WHERE id=1")).rows[0];
  const taxConfig = settings?.tax_id ? (await db.query<{ version: number; mode: "inclusive" | "exclusive"; rate_bps: number; country_code: string | null }>(
    "SELECT version,mode,rate_bps,country_code FROM tax_configuration WHERE id=$1", [settings.tax_id])).rows[0] : undefined;
  const policy = settings?.shipping_id ? (await db.query<{ version: number }>("SELECT version FROM shipping_policy_versions WHERE id=$1", [settings.shipping_id])).rows[0] : undefined;
  if (!taxConfig || !policy) fail("POLICY_UNAVAILABLE", 409, "Online quotes are not available yet");
  const tc = taxConfig as NonNullable<typeof taxConfig>, sp = policy as NonNullable<typeof policy>;

  // 0033: a pickup order has no shipping charge and needs no delivery band; its policy snapshot is fixed so that
  // placement revalidation (canonical policy comparison) reproduces it exactly.
  const pickup = request.delivery.pickup !== undefined;
  const band = pickup ? { id: "pickup", key: "pickup", zone_id: "pickup", amount: "0" } : (await db.query<{ id: string; key: string; zone_id: string; amount: string }>(
    `SELECT r.id,r.key,r.zone_id,r.amount_minor::text AS amount FROM shipping_rates r JOIN shipping_zones z ON z.id=r.zone_id
     WHERE r.policy_id=$1 AND z.active AND z.countries ? $2 AND r.currency='KZT' AND r.minimum_subtotal_minor<=$3::bigint
       AND (r.maximum_subtotal_minor IS NULL OR r.maximum_subtotal_minor>=$3::bigint) AND r.minimum_weight_grams=0
     ORDER BY r.amount_minor,r.key LIMIT 1`, [settings?.shipping_id, request.delivery.countryCode, goods.toString()])).rows[0];
  if (!band) fail("SHIPPING_UNAVAILABLE", 409, "We do not deliver to this address yet");
  // A tax configuration scoped to one country prices only deliveries to that country.
  if (tc.country_code !== null && tc.country_code !== request.delivery.countryCode) fail("POLICY_UNAVAILABLE", 409, "Online quotes are not available yet for this delivery address");
  // 0037 (owner 2026-12-04): fixed-fee products pay their own fee per unit (summed); free products keep the store rule.
  const b = band as { id: string; key: string; zone_id: string; amount: string };
  const shipping = deliveryCharge(deliveryLines, { pickup, goods, freeFrom: settings?.free_from != null ? BigInt(settings.free_from) : null, bandAmount: BigInt(b.amount) });
  const fixedFees = pickup ? ZERO : deliveryCharge(deliveryLines.filter(line => line.mode === "fixed"), { pickup, goods, freeFrom: null, bandAmount: ZERO });

  const weights = lines.map(net);
  let tax = ZERO, includedTax = ZERO;
  if (tc.mode === "exclusive") {
    tax = percentageHalfUp(goods, tc.rate_bps);
    allocate(tax, weights).forEach((share, index) => { lines[index].tax = share; });
  } else {
    const denominator = BigInt(10000 + tc.rate_bps);
    includedTax = (goods * BigInt(tc.rate_bps) * BigInt(2) + denominator) / (denominator * BigInt(2));
    allocate(includedTax, weights).forEach((share, index) => { lines[index].includedTax = share; });
  }
  const total = goods + shipping + tax;

  // 4. Optional USD display from the active admin rate version only.
  let usd: PricedCart["usd"] = null;
  if (request.displayCurrency === "USD") {
    const rate = (await db.query<{ id: string; version: number; kzt_per_usd: string; created_at: Date }>(
      "SELECT r.id,r.version,r.kzt_per_usd,r.created_at FROM store_settings s JOIN exchange_rate_versions r ON r.id=s.active_exchange_rate_id WHERE s.id=1 AND s.usd_display_enabled")).rows[0];
    if (rate) usd = { currency: "USD", amountMinor: usdMinorFromKzt(total, rate.kzt_per_usd).toString(), rateId: rate.id, rateVersion: rate.version, kztPerUsd: rate.kzt_per_usd, rateUpdatedAt: rate.created_at.toISOString(), rounding: "half_up" };
  }

  const priced: PricedLine[] = lines.map(line => { const { categories, ...rest } = line; void categories; return rest; });
  return {
    lines: priced, subtotal, discount, shipping, tax, includedTax, total, coupon, usd, campaigns: campaignTotals(priced),
    policies: {
      taxPolicy: { id: settings?.tax_id as string, version: tc.version, mode: tc.mode, rateBps: tc.rate_bps, countryCode: tc.country_code },
      shippingPolicy: { id: settings?.shipping_id as string, version: sp.version, rateId: b.id, rateKey: b.key, zoneId: b.zone_id, bandMinor: b.amount, freeFromMinor: settings?.free_from ?? null, ...(fixedFees > ZERO ? { fixedFeesMinor: fixedFees.toString() } : {}) },
    },
    cartHash: sha256(priced.map(line => [line.variantId, line.quantity])),
    policyVersions: {
      pricing: sha256(priced.map(line => [line.variantId, line.quantity, line.priceId, line.priceVersion, line.markdownRules])),
      tax: `tax:v${tc.version}`, shipping: `shipping:v${sp.version}`,
      promotion: coupon ? `${coupon.promotionId}:v${coupon.version}` : null,
      markdowns: [...usedRules].sort(), exchangeRate: usd ? `rate:v${usd.rateVersion}` : null,
    },
  };
}

// Savings per campaign code (codes shown uppercase; a campaign saved before 0034 without a code is named by its name).
function campaignTotals(lines: readonly { campaign?: LineCampaign | null; baseUnit?: bigint; unit?: bigint; quantity: number }[]): PricedCart["campaigns"] {
  const totals = new Map<string, { code: string; name: string; amount: bigint }>();
  for (const line of lines) {
    if (!line.campaign || line.baseUnit === undefined || line.unit === undefined) continue;
    const code = (line.campaign.code ?? line.campaign.name).toUpperCase(), entry = totals.get(code) ?? { code, name: line.campaign.name, amount: ZERO };
    entry.amount += (line.baseUnit - line.unit) * BigInt(line.quantity); totals.set(code, entry);
  }
  return [...totals.values()].sort((a, b) => a.code.localeCompare(b.code)).map(e => ({ code: e.code, name: e.name, amountMinor: e.amount.toString() }));
}

interface QuoteRow {
  id: string; cart_id: string; cart_version: number; display_currency: DisplayCurrency; lines_snapshot: StoredLine[]; policy_versions: StoredPolicies;
  usd_snapshot: PricedCart["usd"]; subtotal_minor: string; discount_minor: string; shipping_minor: string; tax_minor: string; total_minor: string; expires_at: Date;
}
interface StoredLine { variantId: string; productId: string; quantity: number; priceId: string; priceVersion: number; baseUnitMinor: string; markdownUnitMinor: string; unitMinor: string; markdownRules: string[]; discountMinor: string; taxMinor: string; includedTaxMinor: string; totalMinor: string; campaign?: LineCampaign; supply?: LineSupply; offerId?: string }
type StoredPolicies = PricedCart["policyVersions"] & PricedCart["policies"] & { coupon: PricedCart["coupon"]; request: Omit<QuoteRequest, "delivery"> };

function storedLines(priced: PricedCart): StoredLine[] {
  return priced.lines.map(line => ({
    variantId: line.variantId, productId: line.productId, quantity: line.quantity, priceId: line.priceId, priceVersion: line.priceVersion,
    baseUnitMinor: line.baseUnit.toString(), markdownUnitMinor: line.markdownUnit.toString(), unitMinor: line.unit.toString(), markdownRules: line.markdownRules,
    discountMinor: line.discount.toString(), taxMinor: line.tax.toString(), includedTaxMinor: line.includedTax.toString(),
    totalMinor: (line.unit * BigInt(line.quantity) - line.discount + line.tax).toString(),
    // Only present when a campaign priced the line, so quotes stored before 0034 still compare equal.
    ...(line.campaign ? { campaign: line.campaign } : {}),
    // 0037: only non-stock lines carry their supply, so stock-only quotes stored before 0037 still compare equal.
    ...(line.supply !== "stock" ? { supply: line.supply } : {}),
    ...(line.offerId ? { offerId: line.offerId } : {}),
  }));
}

function toDTO(row: QuoteRow): PricedQuoteDTO {
  const policies = row.policy_versions, usd = row.usd_snapshot;
  const lines: QuoteLineDTO[] = row.lines_snapshot.map(line => ({
    variantId: line.variantId, quantity: line.quantity, baseUnitPrice: kzt(BigInt(line.baseUnitMinor)), unitPrice: kzt(BigInt(line.unitMinor)),
    discount: kzt(BigInt(line.discountMinor)), tax: kzt(BigInt(line.taxMinor)), includedTax: kzt(BigInt(line.includedTaxMinor)), total: kzt(BigInt(line.totalMinor)),
    ...(line.campaign ? { campaign: { code: (line.campaign.code ?? line.campaign.name).toUpperCase(), name: line.campaign.name } } : {}),
  }));
  const campaigns = campaignTotals(row.lines_snapshot.map(line => ({ campaign: line.campaign, baseUnit: BigInt(line.baseUnitMinor), unit: BigInt(line.unitMinor), quantity: line.quantity })))
    .map(c => ({ code: c.code, name: c.name, amount: kzt(BigInt(c.amountMinor)) }));
  const usdEquivalent: UsdEquivalentDTO | null = usd ? { amountMinor: usd.amountMinor, currency: "USD", exchangeRate: { id: usd.rateId, version: usd.rateVersion, kztPerUsd: usd.kztPerUsd, updatedAt: usd.rateUpdatedAt } } : null;
  return {
    id: row.id, cartId: row.cart_id, cartVersion: row.cart_version, payableCurrency: "KZT", displayCurrency: row.display_currency, lines,
    subtotal: kzt(BigInt(row.subtotal_minor)), discount: kzt(BigInt(row.discount_minor)), shipping: kzt(BigInt(row.shipping_minor)), tax: kzt(BigInt(row.tax_minor)),
    includedTax: kzt(row.lines_snapshot.reduce((sum, line) => sum + BigInt(line.includedTaxMinor), ZERO)), total: kzt(BigInt(row.total_minor)),
    coupon: policies.coupon ? { code: policies.coupon.code, discount: kzt(BigInt(policies.coupon.discountMinor)) } : null, campaigns,
    usdEquivalent, expiresAt: row.expires_at.toISOString(),
    policyVersions: { pricing: policies.pricing, tax: policies.tax, shipping: policies.shipping, promotion: policies.promotion, markdowns: policies.markdowns, exchangeRate: policies.exchangeRate },
  };
}

const QUOTE_COLUMNS = "id,cart_id,cart_version,display_currency,lines_snapshot,policy_versions,usd_snapshot,subtotal_minor::text,discount_minor::text,shipping_minor::text,tax_minor::text,total_minor::text,expires_at";

/** Prices the cart and stores an immutable quote. Runs inside the caller's transaction with the cart row locked. */
export async function createQuote(client: Queryable, cart: QuoteCart, request: QuoteRequest, ttlSeconds = QUOTE_TTL_SECONDS): Promise<PricedQuoteDTO> {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 24 * 60 * 60) throw new RangeError("Quote lifetime must be 1 second to 1 day");
  const priced = await priceCart(client, cart, request);
  const { market, displayCurrency, couponCode } = request;
  const policies: StoredPolicies = { ...priced.policyVersions, ...priced.policies, coupon: priced.coupon, request: { market, displayCurrency, couponCode } };
  const row = (await client.query<QuoteRow>(
    `INSERT INTO checkout_quotes(id,cart_id,cart_version,cart_hash,currency,display_currency,delivery_snapshot,lines_snapshot,policy_versions,usd_snapshot,subtotal_minor,discount_minor,shipping_minor,tax_minor,total_minor,expires_at)
     VALUES(gen_random_uuid(),$1,$2,$3,'KZT',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,clock_timestamp()+make_interval(secs=>$14)) RETURNING ${QUOTE_COLUMNS}`,
    [cart.cartId, cart.cartVersion, priced.cartHash, priced.usd ? "USD" : "KZT", JSON.stringify(request.delivery), JSON.stringify(storedLines(priced)), JSON.stringify(policies),
      priced.usd ? JSON.stringify(priced.usd) : null, priced.subtotal.toString(), priced.discount.toString(), priced.shipping.toString(), priced.tax.toString(), priced.total.toString(), ttlSeconds])).rows[0];
  return toDTO(row);
}

/**
 * Checkout's guard: the quote must belong to this cart revision, be unexpired, and still match a
 * fresh pricing of the same cart (prices, markdowns, coupon, tax and shipping). USD is display
 * only, so a rate change does not invalidate the KZT amounts.
 */
export async function revalidateQuote(client: Queryable, input: { quoteId: string; cartId: string; cartVersion: number; checkoutAttemptId?: string }): Promise<PricedQuoteDTO> {
  const row = (await client.query<QuoteRow & { expired: boolean }>(`SELECT ${QUOTE_COLUMNS},expires_at<=clock_timestamp() AS expired,delivery_snapshot FROM checkout_quotes WHERE id=$1 AND cart_id=$2 AND cart_version=$3`,
    [input.quoteId, input.cartId, input.cartVersion])).rows[0] as (QuoteRow & { expired: boolean; delivery_snapshot: DeliverySnapshot }) | undefined;
  if (!row) return stale();
  if (row.expired) fail("QUOTE_EXPIRED", 409, "This quote has expired; request a new quote");
  const cart = (await client.query<{ version: number; user_id: string | null; status: string }>("SELECT version,user_id,status FROM carts WHERE id=$1", [input.cartId])).rows[0];
  // 0039: a pre-order cart (status 'preorder') is bought the same way; ownership was checked by the caller.
  if (!cart || (cart.status !== "active" && cart.status !== "preorder") || cart.version !== input.cartVersion) stale();
  const request = row.policy_versions.request;
  // A 409 from pricing (out of stock, coupon used up, policy withdrawn) keeps its own code.
  const p = await priceCart(client, { cartId: input.cartId, cartVersion: input.cartVersion, userId: cart.user_id, checkoutAttemptId: input.checkoutAttemptId }, { ...request, displayCurrency: "KZT", delivery: row.delivery_snapshot });
  const stored = row.policy_versions;
  const same = p.total.toString() === row.total_minor && p.subtotal.toString() === row.subtotal_minor && p.discount.toString() === row.discount_minor &&
    p.shipping.toString() === row.shipping_minor && p.tax.toString() === row.tax_minor && p.policyVersions.pricing === stored.pricing &&
    p.policyVersions.tax === stored.tax && p.policyVersions.shipping === stored.shipping && p.policyVersions.promotion === stored.promotion &&
    canonical(p.policies) === canonical({ taxPolicy: stored.taxPolicy, shippingPolicy: stored.shippingPolicy }) &&
    canonical(storedLines(p)) === canonical(row.lines_snapshot);
  if (!same) stale();
  return toDTO(row);
}
