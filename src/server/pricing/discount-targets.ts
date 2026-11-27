import "server-only";
import type { Pool } from "pg";
import type { Permission, Principal } from "../context.ts";

// The target picker's data (owner 2026-11-27, plan T6.3): every non-archived category of every kind (catalogue,
// accessories & sensors, series/groups) in tree order, and every non-archived product with its live SKUs, so a whole
// product (e.g. fēnix 9) or one or two of its SKUs can be ticked.

export interface DiscountTargetsDTO {
  categories: { id: string; name: string; parentId: string | null; kind: "catalog" | "accessory" | "group" }[];
  products: { id: string; name: string; productCode: string | null; variants: { id: string; sku: string; name: string }[] }[];
}
type Authorize = (headers: Headers, permission: Permission) => Promise<Principal>;

export async function listDiscountTargets(pool: Pick<Pool, "query">, authorize: Authorize, headers: Headers): Promise<DiscountTargetsDTO> {
  await authorize(headers, "catalog:read");
  const categories = (await pool.query<{ id: string; name: string; parent_id: string | null; kind: "catalog" | "accessory" | "group" }>(
    "SELECT id::text,name,parent_id::text,kind FROM categories WHERE NOT archived ORDER BY kind,position,lower(name),id")).rows;
  const products = (await pool.query<{ id: string; name: string; product_code: string | null; variants: { id: string; sku: string | null; name: string | null }[] }>(
    `SELECT p.id::text,p.name,p.product_code,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('id',v.id,'sku',v.sku,'name',v.name) ORDER BY v.is_default DESC,v.sku,v.id) FROM product_variants v WHERE v.product_id=p.id AND v.status<>'archived'),'[]') AS variants
     FROM products p WHERE p.status<>'archived' ORDER BY lower(p.name),p.id`)).rows;
  return {
    categories: categories.map(c => ({ id: c.id, name: c.name, parentId: c.parent_id, kind: c.kind })),
    products: products.map(p => ({ id: p.id, name: p.name, productCode: p.product_code ?? null, variants: p.variants.map(v => ({ id: v.id, sku: v.sku ?? "", name: v.name ?? "" })) })),
  };
}
