import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { enqueueJob } from "../operations/outbox.ts";
import { loadEditorProduct } from "../cms/catalog-read.ts";
import { PRODUCT_HTML_FIELDS } from "../../lib/cms/product-input.ts";
import { mergedTranslations, sortedJSON } from "../cms/product-translations.ts";
import { PRODUCT_SPEC } from "../../i18n/translate-record.ts";
import { formFromPayload, type RawPayload } from "../../components/admin/product-editor/editor-state.ts";
import { savedTranslations, toTranslatableRecord, translationsFromPayload, type ProductTranslations } from "../../components/admin/product-editor/localized-field.ts";
import { isDailyLimitError, translateRecord, translationModelFromEnv, type MachineLocale, type TranslationModel } from "./machine-translate.ts";
import { memoryModel } from "./translation-memory.ts";

// Background auto-translate (owner 2026-12-13): the editor queues a job and can be closed. The worker translates the
// SAVED product into RU and KZ in rounds, fills only fields that are still empty (what staff typed is never replaced)
// and stores the result straight into product_translations. Staff come back later, reload and review.

export const TRANSLATE_PRODUCT_KIND = "translations.product";
const LOCALES: readonly MachineLocale[] = ["ru", "kk"];
const ROUND_BUDGET_MS = 40_000;
const MAX_ROUNDS = 400;
const MAX_TRANSIENT_FAILURES = 4;

export interface TranslationJobView { id: string; status: "queued" | "running" | "done" | "failed"; filled: number; remaining: number | null; error: string | null; createdAt: string; finishedAt: string | null }

const VIEW = "id::text AS id,status,filled,remaining,error,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS \"createdAt\",to_char(finished_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS \"finishedAt\"";

/** Queues a background translation of one saved product; returns the already active job when there is one. */
export async function queueProductTranslation(pool: Pool, input: { productId: string; userId: string }): Promise<TranslationJobView> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const id = randomUUID();
    const inserted = await client.query("INSERT INTO translation_jobs(id,kind,target_id,requested_by) VALUES($1,'product',$2,$3) ON CONFLICT DO NOTHING", [id, input.productId, input.userId]);
    if (inserted.rowCount === 1) await enqueueJob(client, { kind: TRANSLATE_PRODUCT_KIND, dedupeKey: id, payload: { translationJobId: id }, maxAttempts: 3 });
    const row = (await client.query<TranslationJobView>(`SELECT ${VIEW} FROM translation_jobs WHERE kind='product' AND target_id=$1 ORDER BY (status IN ('queued','running')) DESC,created_at DESC LIMIT 1`, [input.productId])).rows[0];
    await client.query("COMMIT");
    return row;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* connection already broken */ }
    throw error;
  } finally { client.release(); }
}

/** The active job of a product, else its most recent one (null when it never had one). */
export async function productTranslationStatus(pool: Pool, productId: string): Promise<TranslationJobView | null> {
  return (await pool.query<TranslationJobView>(`SELECT ${VIEW} FROM translation_jobs WHERE kind='product' AND target_id=$1 ORDER BY (status IN ('queued','running')) DESC,created_at DESC LIMIT 1`, [productId])).rows[0] ?? null;
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * `current` (what is stored, possibly typed by staff) wins wherever it has text; `generated` only fills what is absent
 * or blank. Lists merge by position and keep the longer one.
 */
export function fillMissing(current: unknown, generated: unknown): unknown {
  if (current === undefined || current === null) return generated;
  if (typeof current === "string") return current.trim() || typeof generated !== "string" ? current : generated;
  if (Array.isArray(current) && Array.isArray(generated)) {
    return Array.from({ length: Math.max(current.length, generated.length) }, (_, i) => i < current.length ? (i < generated.length ? fillMissing(current[i], generated[i]) : current[i]) : generated[i]);
  }
  if (isObject(current) && isObject(generated)) {
    const out: Record<string, unknown> = { ...current };
    for (const [key, value] of Object.entries(generated)) out[key] = key in current ? fillMissing(current[key], value) : value;
    return out;
  }
  return current;
}

/**
 * Stores generated overlays without touching anything staff already wrote: re-reads the stored rows under the
 * product row lock, fills only the gaps, validates and sanitizes like a normal save, and bumps the product version
 * when something changed so an editor that was open on the older state must reload instead of overwriting it.
 */
async function persist(pool: Pool, productId: string, userId: string | null, generated: ProductTranslations): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM products WHERE id=$1 FOR UPDATE", [productId]);
    const stored = (await client.query<{ locale: string; content: Record<string, unknown> }>("SELECT locale,content FROM product_translations WHERE product_id=$1", [productId])).rows;
    const current: Record<string, unknown> = Object.fromEntries(stored.map(row => [row.locale, row.content]));
    const filled: Record<string, unknown> = {};
    for (const locale of LOCALES) if (generated[locale]) filled[locale] = fillMissing(current[locale], generated[locale]);
    const checked = mergedTranslations(current, filled, PRODUCT_SPEC, PRODUCT_HTML_FIELDS);
    let changed = false;
    for (const locale of LOCALES) {
      const next = checked[locale];
      if (!isObject(next) || !Object.keys(next).length || sortedJSON(next) === sortedJSON(current[locale] ?? null)) continue;
      await client.query("INSERT INTO product_translations(product_id,locale,content,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(product_id,locale) DO UPDATE SET content=excluded.content,updated_by=excluded.updated_by,updated_at=clock_timestamp()", [productId, locale, JSON.stringify(next), userId]);
      changed = true;
    }
    if (changed) await client.query("UPDATE products SET version=version+1,updated_at=clock_timestamp() WHERE id=$1", [productId]);
    await client.query("COMMIT");
    return changed;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* connection already broken */ }
    throw error;
  } finally { client.release(); }
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => { const timer = setTimeout(resolve, ms); signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true }); });
const describe = (error: unknown): string => (error instanceof Error ? error.message : "Translation failed").slice(0, 300);

/** Worker body for one queued job. A failure leaves everything translated so far stored, and reports the cause to the editor. */
export async function runProductTranslation(pool: Pool, jobId: string, signal: AbortSignal, model: TranslationModel | null = translationModelFromEnv()): Promise<boolean> {
  const job = (await pool.query<{ target_id: string; requested_by: string | null }>("UPDATE translation_jobs SET status='running',started_at=COALESCE(started_at,clock_timestamp()) WHERE id=$1 AND status IN ('queued','running') RETURNING target_id,requested_by", [jobId])).rows[0];
  if (!job) return true;
  const fail = async (message: string) => { await pool.query("UPDATE translation_jobs SET status='failed',error=$2,finished_at=clock_timestamp() WHERE id=$1", [jobId, message]); };
  if (!model) { await fail("Automatic translation is not configured (ANTHROPIC_API_KEY or OPENROUTER_API_KEY)."); return true; }
  try {
    const payload = await loadEditorProduct(pool, job.target_id, { relations: false });
    const form = formFromPayload(payload as unknown as RawPayload);
    const record = toTranslatableRecord(form);
    const { translations: initial, ...source } = record;
    const translating = memoryModel(model, pool);
    let current: Record<string, unknown> = isObjectRecord(initial) ? initial : {}, filledTotal = 0, transient = 0, remaining: number | null = null;
    for (let round = 1; round <= MAX_ROUNDS && !signal.aborted; round++) {
      let result;
      try {
        result = await translateRecord({ record: source, spec: PRODUCT_SPEC, htmlFields: ["overviewHtml"], existing: current, locales: LOCALES, model: translating, budgetMs: ROUND_BUDGET_MS });
      } catch (error) {
        // A free model sometimes stalls on a round: retry a few times; everything finished so far is already stored.
        if (isDailyLimitError(error) || ++transient > MAX_TRANSIENT_FAILURES) throw error;
        await sleep(5000, signal);
        continue;
      }
      transient = 0;
      current = result.translations;
      filledTotal += result.filled;
      remaining = result.remaining;
      await persist(pool, job.target_id, job.requested_by, savedTranslations({ ...form, translations: translationsFromPayload(current) }));
      await pool.query("UPDATE translation_jobs SET filled=$2,remaining=$3 WHERE id=$1", [jobId, filledTotal, remaining]);
      if (!result.remaining) break;
      if (!result.filled) throw new Error("Translation stalled: the service returned nothing for the remaining fields. Press the button again later.");
    }
    if (signal.aborted) { await pool.query("UPDATE translation_jobs SET status='queued' WHERE id=$1 AND status='running'", [jobId]); return false; } // the queue runs it again
    await pool.query("UPDATE translation_jobs SET status='done',remaining=0,filled=$2,finished_at=clock_timestamp() WHERE id=$1", [jobId, filledTotal]);
    return true;
  } catch (error) {
    await fail(describe(error));
    return true;
  }
}

function isObjectRecord(value: unknown): value is Record<string, unknown> { return isObject(value); }
