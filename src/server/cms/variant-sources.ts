import "server-only";
import type { PoolClient } from "pg";
import { CONTENT_BLOCKS, effectiveVariantContent, parseVariantContent, type ContentBlock, type ProductContentDTO, type VariantContentSources } from "../../lib/catalog/variant-content.ts";
import { copyBlock } from "../../lib/cms/variant-content-edit.ts";
import type { LinkedBlockInfo } from "../../lib/cms/types.ts";

// Admin side of Migration 0045 (content_sources): who a variant's blocks are linked to, and who links to it.

type Query = Pick<PoolClient, "query">;
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const spec = (value: unknown) => { const r = record(value); return typeof r.label === "string" && typeof r.value === "string" ? [{ label: r.label, value: r.value }] : []; };

/** A product row's English blocks (specs, in the box, overview and grouped specs from legacy_content) as the resolver wants them. */
export function productContentFromRow(row: { specs: unknown; in_the_box: unknown; overview_html: unknown; spec_groups: unknown }): ProductContentDTO {
  const groups = (Array.isArray(row.spec_groups) ? row.spec_groups : []).flatMap(group => { const g = record(group); return typeof g.title === "string" ? [{ title: g.title, items: (Array.isArray(g.items) ? g.items : []).flatMap(spec) }] : []; });
  const box = (Array.isArray(row.in_the_box) ? row.in_the_box : []).flatMap(item => typeof item === "string" ? (item.trim() ? [item] : []) : (typeof record(item).label === "string" && String(record(item).label).trim() ? [String(record(item).label)] : []));
  return { specs: (Array.isArray(row.specs) ? row.specs : []).flatMap(spec), specGroups: groups, overviewHtml: typeof row.overview_html === "string" ? row.overview_html : "", inTheBox: box };
}

/** The blocks each variant links to, with the source's name/SKU/product and its current English text (a missing source is flagged). */
export async function readLinkedContent(client: Query, sources: ReadonlyMap<string, VariantContentSources>): Promise<Map<string, Partial<Record<ContentBlock, LinkedBlockInfo>>>> {
  const ids = [...new Set([...sources.values()].flatMap(own => Object.values(own)))];
  const out = new Map<string, Partial<Record<ContentBlock, LinkedBlockInfo>>>();
  if (!ids.length) return out;
  const rows = (await client.query<Record<string, unknown>>(
    `SELECT v.id::text AS id,v.sku,v.name,v.content_overrides,p.public_key,p.name AS product_name,p.specs,p.in_the_box,p.legacy_content->'overviewHtml' AS overview_html,p.legacy_content->'specGroups' AS spec_groups
     FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=ANY($1::uuid[])`, [ids])).rows;
  const found = new Map(rows.map(row => [String(row.id), row]));
  for (const [variantId, own] of sources) {
    const info: Partial<Record<ContentBlock, LinkedBlockInfo>> = {};
    for (const block of CONTENT_BLOCKS) {
      const sourceId = own[block];
      if (!sourceId) continue;
      const row = found.get(sourceId);
      if (!row) { info[block] = { sourceId, sku: "", title: "", productKey: "", productName: "", missing: true }; continue; }
      const effective = effectiveVariantContent(productContentFromRow(row as never), { content: parseVariantContent(row.content_overrides) });
      info[block] = { sourceId, sku: String(row.sku), title: row.name == null ? "" : String(row.name), productKey: String(row.public_key), productName: String(row.product_name), content: copyBlock(effective, block) };
    }
    if (Object.keys(info).length) out.set(variantId, info);
  }
  return out;
}

/** Variants (anywhere) that currently link to each of `ids`; deleting or archiving a source makes them show the main model's block. */
export async function readLinkedByCounts(client: Query, ids: readonly string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = (await client.query<{ source: string; n: number }>(
    "SELECT s.value AS source,count(DISTINCT v.id)::int AS n FROM product_variants v CROSS JOIN LATERAL jsonb_each_text(v.content_sources) s WHERE s.value=ANY($1::text[]) AND v.id::text<>s.value GROUP BY s.value", [[...ids]])).rows;
  return new Map(rows.map(row => [row.source, row.n]));
}
