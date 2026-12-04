import "server-only";
import type { Pool } from "pg";
import type { SearchCategoryDoc, SearchDoc, SearchLocale, SearchVariantDoc } from "../../contracts/search.ts";
import { variantOptionValues, type EditorOption } from "../../lib/catalog/variant-labels.ts";
import { campaignPrice, imageSQL, publicImage } from "../catalog/service.ts";
import { resolveSerialRequirements } from "../fulfillment/serial-policy.ts";
import { loadActiveCampaigns, type Campaign } from "../pricing/campaigns.ts";

// Smart search M3 (plan 2026-12-04, T3.1): the documents of the in-memory search index, read in one SQL query.
// - Products: published, with at least one catalog_variant_offers row in the market (the storefront's "has an offer").
// - Names: English column plus product_translations ru/kk `content.name` (blank or missing → English).
// - Categories: product_categories → non-archived categories with a slug, ru/kk from category_translations.
// - Variants: the market's offers (amount, available) with the active KZT compare-at price, the option value labels
//   and their ru/kk `valueLabels` overlay (matched like the product page: option key + English label → editor value
//   id), and the first image by the catalogue's rule (`imageSQL`: variant media first, then product media; the
//   legacy single image only when the product has no media rows, as the cards do).
// - kind: the packing serial rule (resolveSerialRequirements): serial required → "device", otherwise "accessory".
// - Prices: the same selling and struck price as the catalogue cards: the active automatic campaigns are loaded once
//   per build and applied per variant with campaignPrice (catalog/service.ts), with the same variant, product and
//   product_categories ids. Campaign start/end show up with the store's 60 s refresh.
//   Variants are listed in the cards' `chosen` order (available, cheapest base price, variant id), so the engine's
//   default variant (first available cheapest) is the variant the card shows.

type Row = Record<string, unknown>;
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const filled = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const minor = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
const LOCALES: readonly SearchLocale[] = ["en", "ru", "kk"];
const OVERLAY_LOCALES = ["ru", "kk"] as const;

const DOCS_SQL = `SELECT p.id::text AS id,p.product_code,p.name,p.family,p.search_words,
 COALESCE((SELECT array_agg(pc.category_id::text ORDER BY pc.category_id) FROM product_categories pc WHERE pc.product_id=p.id),'{}'::text[]) AS category_ids,
 CASE WHEN jsonb_typeof(p.legacy_content->'options')='array' THEN p.legacy_content->'options' ELSE '[]'::jsonb END AS editor_options,
 COALESCE((SELECT jsonb_object_agg(t.locale,t.content) FROM product_translations t WHERE t.product_id=p.id AND t.locale IN ('ru','kk')),'{}'::jsonb) AS translations,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('slug',c.slug,'en',c.name,
   'ru',(SELECT ct.name FROM category_translations ct WHERE ct.category_id=c.id AND ct.locale='ru'),
   'kk',(SELECT ct.name FROM category_translations ct WHERE ct.category_id=c.id AND ct.locale='kk')) ORDER BY pc.is_primary DESC,c.position,c.key)
  FROM product_categories pc JOIN categories c ON c.id=pc.category_id WHERE pc.product_id=p.id AND NOT c.archived AND c.slug IS NOT NULL),'[]'::jsonb) AS categories,
 (SELECT jsonb_agg(jsonb_build_object('id',v.id::text,'sku',v.sku,'amount',o.amount_minor::text,'compare',pr.compare_at_minor::text,'available',o.available,
   'options',COALESCE((SELECT jsonb_object_agg(po.key,ov.label) FROM variant_option_values vo JOIN product_options po ON po.id=vo.option_id JOIN option_values ov ON ov.id=vo.option_value_id WHERE vo.variant_id=v.id),'{}'::jsonb),
   'image',CASE WHEN EXISTS(SELECT 1 FROM product_media pm WHERE pm.product_id=p.id AND (pm.variant_id=v.id OR pm.variant_id IS NULL))
     THEN (SELECT im.image->>'url' FROM (${imageSQL} LIMIT 1) im) ELSE p.legacy_content->>'image' END
  ) ORDER BY o.available DESC,o.amount_minor,v.id::text)
  FROM catalog_variant_offers o JOIN product_variants v ON v.id=o.variant_id
  LEFT JOIN prices pr ON pr.variant_id=v.id AND pr.is_active AND pr.currency='KZT' AND pr.market=o.market
  WHERE o.product_id=p.id AND o.market=$1) AS variants
FROM products p
WHERE p.status='published' AND EXISTS(SELECT 1 FROM catalog_variant_offers x WHERE x.product_id=p.id AND x.market=$1)
ORDER BY p.name,p.id`;

function editorOptions(value: unknown): EditorOption[] {
  return array(value).flatMap((entry) => {
    const o = obj(entry);
    if (typeof o.id !== "string" || typeof o.key !== "string") return [];
    const values = array(o.values).flatMap((x) => {
      const v = obj(x);
      return typeof v.id === "string" && typeof v.label === "string" ? [{ id: v.id, label: v.label }] : [];
    });
    return [{ id: o.id, key: o.key, values }];
  });
}

const stringRecord = (value: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(obj(value)).filter((e): e is [string, string] => typeof e[1] === "string"));

function words(value: unknown): Record<SearchLocale, string[]> {
  const stored = obj(value);
  return Object.fromEntries(LOCALES.map((l) => [l, array(stored[l]).filter((w): w is string => typeof w === "string" && w.trim() !== "")])) as Record<SearchLocale, string[]>;
}

function toDoc(row: Row, device: boolean, campaigns: readonly Campaign[]): SearchDoc {
  const english = String(row.name);
  const productId = String(row.id);
  const categoryIds = array(row.category_ids).filter((id): id is string => typeof id === "string");
  const translations = obj(row.translations);
  const overlays = OVERLAY_LOCALES.map((locale) => ({ locale, content: obj(translations[locale]) }));
  const names = { en: english, ru: english, kk: english };
  for (const { locale, content } of overlays) names[locale] = filled(content.name) ?? english;
  const categories: SearchCategoryDoc[] = array(row.categories).map((entry) => {
    const c = obj(entry), en = String(c.en);
    return { slug: String(c.slug), names: { en, ru: filled(c.ru) ?? en, kk: filled(c.kk) ?? en } };
  });
  const options = editorOptions(row.editor_options);
  const variants: SearchVariantDoc[] = array(row.variants).map((entry) => {
    const v = obj(entry), selected = stringRecord(v.options);
    const order = Object.keys(selected).map((key) => ({ key, name: key }));
    const labels = new Set(Object.values(selected));
    for (const { content } of overlays) {
      for (const value of variantOptionValues(selected, order, { editorOptions: options, valueLabels: stringRecord(content.valueLabels) })) labels.add(value.value);
    }
    const price = campaignPrice(campaigns, { variantId: String(v.id), productId, categories: categoryIds }, String(v.amount), v.compare == null ? null : String(v.compare));
    return {
      sku: String(v.sku),
      labels: [...labels],
      amountMinor: minor(price.amount) ?? 0,
      compareAtMinor: minor(price.compare),
      available: v.available === true,
      image: publicImage(v.image),
    };
  });
  return {
    productId,
    productCode: String(row.product_code),
    kind: device ? "device" : "accessory",
    names,
    family: filled(row.family),
    categories,
    words: words(row.search_words),
    variants,
  };
}

export async function loadSearchDocs(pool: Pick<Pool, "query">, market = "default"): Promise<SearchDoc[]> {
  const [rows, campaigns] = await Promise.all([pool.query<Row>(DOCS_SQL, [market]).then((r) => r.rows), loadActiveCampaigns(pool as Parameters<typeof loadActiveCampaigns>[0])]);
  const serial = await resolveSerialRequirements(pool as Parameters<typeof resolveSerialRequirements>[0], rows.map((row) => String(row.id)));
  return rows.map((row) => toDoc(row, serial.get(String(row.id))?.required ?? true, campaigns));
}
