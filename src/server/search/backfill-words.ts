import "server-only";
import type { Pool } from "pg";
import { isDailyLimitError, type ChatFunction } from "../i18n/machine-translate.ts";
import { SEARCH_WORD_LOCALES, type SearchWords } from "../../lib/catalog/search-words.ts";
import { generateSearchWords } from "./generate-words.ts";

// Smart search M2 (owner 2026-12-04): one-off backfill of AI search words for published products that have none.
// Sequential and paced (one model call per second); a daily-limit answer stops the run; a product whose answer cannot
// be read is counted and skipped. A word set is written only while the row still has no words, so words staff typed
// meanwhile are never overwritten, and the write bumps the product version so an editor opened earlier cannot wipe it. scripts/ops/backfill-search-words.mjs parses the flags and wires the real model.

export interface BackfillProposal { productId: string; publicKey: string; name: string; words: SearchWords }
export interface BackfillSummary {
  selected: number; generated: number; written: number; skipped: number; failed: number;
  stoppedByDailyLimit: boolean; proposals: BackfillProposal[]; errors: { name: string; message: string }[];
}

interface Row { id: string; public_key: string; name: string; family: string | null; categories: string[] | null; options: string[] | null }

const SELECT = `SELECT p.id::text AS id,p.public_key,p.name,p.family,
  ARRAY(SELECT c.name FROM product_categories pc JOIN categories c ON c.id=pc.category_id WHERE pc.product_id=p.id ORDER BY pc.is_primary DESC,c.position,c.key) AS categories,
  ARRAY(SELECT ov.label FROM option_values ov JOIN product_options po ON po.id=ov.option_id WHERE ov.product_id=p.id ORDER BY po.position,po.key,ov.position,ov.key) AS options
  FROM products p WHERE p.status='published' AND p.search_words='{}'::jsonb ORDER BY p.created_at,p.id LIMIT $1`;

/** Only languages with words are stored ({} = none). */
const stored = (words: Record<string, string[]>): SearchWords =>
  Object.fromEntries(SEARCH_WORD_LOCALES.filter(locale => words[locale]?.length).map(locale => [locale, words[locale]]));

export async function backfillSearchWords(deps: {
  pool: Pick<Pool, "query">; chat: ChatFunction; apply: boolean; limit?: number;
  delayMs?: number; sleep?: (ms: number) => Promise<void>; log?: (line: string) => void;
}): Promise<BackfillSummary> {
  const { pool, chat, apply } = deps;
  const delayMs = deps.delayMs ?? 1000;
  const sleep = deps.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const log = deps.log ?? (() => {});
  const limit = deps.limit !== undefined && Number.isInteger(deps.limit) && deps.limit > 0 ? deps.limit : null;
  const rows = (await pool.query<Row>(SELECT, [limit])).rows;
  const summary: BackfillSummary = { selected: rows.length, generated: 0, written: 0, skipped: 0, failed: 0, stoppedByDailyLimit: false, proposals: [], errors: [] };
  for (const [index, row] of rows.entries()) {
    if (index > 0) await sleep(delayMs);
    let words: SearchWords;
    try {
      words = stored(await generateSearchWords(chat, { name: row.name, family: row.family, categories: row.categories ?? [], options: row.options ?? [] }));
    } catch (error) {
      if (isDailyLimitError(error)) {
        summary.stoppedByDailyLimit = true;
        log(`STOP daily limit reached after ${index} of ${rows.length} products: ${(error as Error).message}`);
        break;
      }
      const message = error instanceof Error ? error.message : String(error);
      summary.failed++;
      summary.errors.push({ name: row.name, message });
      log(`FAIL ${row.name}: ${message}`);
      continue;
    }
    summary.generated++;
    summary.proposals.push({ productId: row.id, publicKey: row.public_key, name: row.name, words });
    if (!apply) { log(`PROPOSE ${row.name}: ${JSON.stringify(words)}`); continue; }
    // Bumps version and updated_at like an admin save (writeProduct), so an editor opened before the run gets the normal
    // VERSION_CONFLICT on save instead of silently writing its empty words back.
    // One row the database refuses is counted and skipped; it must not stop every later run at the same product.
    let result;
    try {
      result = await pool.query("UPDATE products SET search_words=$1,version=version+1,updated_at=clock_timestamp() WHERE id=$2 AND search_words='{}'", [JSON.stringify(words), row.id]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      summary.failed++;
      summary.errors.push({ name: row.name, message });
      log(`FAIL ${row.name}: ${message}`);
      continue;
    }
    if (result.rowCount) { summary.written++; log(`WRITE ${row.name}: ${JSON.stringify(words)}`); }
    else { summary.skipped++; log(`SKIP ${row.name}: it got search words meanwhile`); }
  }
  return summary;
}

/**
 * Flags of scripts/ops/backfill-search-words.mjs: --dry-run (default) or --apply, --limit N, --only-empty (the
 * default and the only mode: products that already have words are never touched). Anything else throws.
 */
export function parseBackfillArgs(argv: readonly string[]): { apply: boolean; limit: number | undefined } {
  let apply: boolean | undefined, limit: number | undefined;
  const setMode = (value: boolean) => {
    if (apply !== undefined && apply !== value) throw new Error("Use either --dry-run or --apply, not both");
    apply = value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") setMode(false);
    else if (arg === "--apply") setMode(true);
    else if (arg === "--only-empty" || arg === "--only-empty=true") continue;
    else if (arg === "--only-empty=false" || arg === "--no-only-empty") throw new Error("Only products without search words are filled; overwriting existing words is not supported");
    else if (arg === "--limit" || arg.startsWith("--limit=")) {
      const text = arg === "--limit" ? argv[++i] : arg.slice("--limit=".length);
      if (!text || !/^[1-9][0-9]*$/.test(text)) throw new Error("--limit needs a whole number of products, at least 1");
      limit = Number(text);
    } else throw new Error(`Unknown flag: ${arg.slice(0, 40)} (use --dry-run, --apply, --limit N, --only-empty)`);
  }
  return { apply: apply ?? false, limit };
}
