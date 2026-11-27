import "server-only";
import type { PoolClient } from "pg";
import { percentageOf } from "./money.ts";

// Owner 2026-11-27 (plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md, T3.1): automatic discount campaigns
// on price_adjustment_rules. The quote (checkout) and the catalog read service (product pages, cards, feeds) both price
// with these two functions, so the page price always equals the checkout price. One campaign per item: the largest saving
// in tenge wins and campaigns never stack (the old `stackable` flag is ignored), so every discounted sale has one campaign.
// Targets: "all"; "categories" (ids expanded to every descendant, so a parent tick reaches products filed in a child);
// "variants" = chosen SKUs (price_adjustment_variants) and whole products (price_adjustment_products, later SKUs included).

type Queryable = Pick<PoolClient, "query">;
export interface Target { scope: "all" | "categories" | "variants"; variantIds: Set<string>; productIds: Set<string>; categoryIds: Set<string> }
export interface Campaign extends Target { id: string; version: number; code: string | null; name: string; kind: "fixed" | "percentage"; fixedMinor: bigint | null; bps: number | null }
export interface PricingLine { variantId: string; productId: string; categories: string[] }

export function targetMatches(target: Target, line: PricingLine): boolean {
  if (target.scope === "all") return true;
  if (target.scope === "variants") return target.variantIds.has(line.variantId) || target.productIds.has(line.productId);
  return line.categories.some(category => target.categoryIds.has(category));
}

/** Saving per unit, capped at the unit price. */
export function campaignOff(campaign: Pick<Campaign, "kind" | "fixedMinor" | "bps">, unit: bigint): bigint {
  const off = campaign.kind === "percentage" ? percentageOf(unit, campaign.bps as number) : (campaign.fixedMinor as bigint);
  return off > unit ? unit : off;
}

export function bestCampaign(campaigns: readonly Campaign[], line: PricingLine, baseUnit: bigint): { campaign: Campaign; offMinor: bigint } | null {
  let best: { campaign: Campaign; offMinor: bigint } | null = null;
  for (const campaign of campaigns) {
    if (!targetMatches(campaign, line)) continue;
    const offMinor = campaignOff(campaign, baseUnit);
    if (offMinor <= BigInt(0)) continue;
    if (!best || offMinor > best.offMinor || (offMinor === best.offMinor && campaign.id < best.campaign.id)) best = { campaign, offMinor };
  }
  return best;
}

/** Every category id at or below the given ones (archived included: a filed product keeps its discount). */
export async function expandCategoryIds(db: Queryable, ids: readonly string[]): Promise<string[]> {
  if (!ids.length) return [];
  return (await db.query<{ id: string }>(`WITH RECURSIVE down AS (SELECT id FROM categories WHERE id=ANY($1::uuid[])
    UNION SELECT c.id FROM categories c JOIN down d ON c.parent_id=d.id) SELECT id::text FROM down`, [ids])).rows.map(r => r.id);
}

const CAMPAIGNS_SQL = `WITH RECURSIVE live AS (
   SELECT r.id,r.version,r.code,r.name,r.kind,r.fixed_minor::text AS fixed,r.percentage_bps AS bps,r.scope FROM price_adjustment_rules r
   WHERE r.status='active' AND r.currency='KZT' AND (r.starts_at IS NULL OR r.starts_at<=now()) AND (r.ends_at IS NULL OR r.ends_at>now())),
 cats AS (SELECT x.rule_id,x.category_id AS id FROM price_adjustment_categories x JOIN live ON live.id=x.rule_id
   UNION SELECT cats.rule_id,c.id FROM categories c JOIN cats ON c.parent_id=cats.id)
 SELECT live.*,
  COALESCE((SELECT array_agg(x.variant_id::text) FROM price_adjustment_variants x WHERE x.rule_id=live.id),'{}'::text[]) AS variants,
  COALESCE((SELECT array_agg(x.product_id::text) FROM price_adjustment_products x WHERE x.rule_id=live.id),'{}'::text[]) AS products,
  COALESCE((SELECT array_agg(DISTINCT cats.id::text) FROM cats WHERE cats.rule_id=live.id),'{}'::text[]) AS categories
 FROM live ORDER BY live.id`;

/** Active, in-window KZT campaigns with their targets resolved. */
export async function loadActiveCampaigns(db: Queryable): Promise<Campaign[]> {
  const rows = (await db.query<{ id: string; version: number; code: string | null; name: string; kind: "fixed" | "percentage"; fixed: string | null; bps: number | null; scope: Target["scope"]; variants: string[]; products: string[]; categories: string[] }>(CAMPAIGNS_SQL)).rows;
  return rows.map(r => ({
    id: r.id, version: r.version, code: r.code, name: r.name, kind: r.kind, fixedMinor: r.fixed === null ? null : BigInt(r.fixed), bps: r.bps, scope: r.scope,
    variantIds: new Set(r.variants), productIds: new Set(r.products), categoryIds: new Set(r.categories),
  }));
}
