// Smart search M2 (owner 2026-12-04): one-off AI search words for published products that have none
// (src/server/search/backfill-words.ts). Dry run by default: it prints the proposed words and writes nothing.
//   docker compose -p grmn -f deploy/compose.yml --env-file <env> run --rm -T ops \
//     node --conditions=react-server scripts/ops/backfill-search-words.mjs --dry-run --limit 3
// then, after review and the owner's go: ... --apply   (staging first, then production)
// Flags: --dry-run (default) | --apply, --limit N, --only-empty (default; existing words are never overwritten).
// Needs DATABASE_URL and OPENROUTER_API_KEY (OPENROUTER_MODEL optional). One model call per second; stops on the
// OpenRouter daily limit and prints how many were done. Re-running continues with the products still empty.
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { openRouterChatFromEnv } from "../../src/server/i18n/machine-translate.ts";
import { backfillSearchWords, parseBackfillArgs } from "../../src/server/search/backfill-words.ts";

let options;
try { options = parseBackfillArgs(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exit(2); }
const model = openRouterChatFromEnv(process.env);
if (!model) { console.error("OPENROUTER_API_KEY is not set: nothing to generate with."); process.exit(1); }

const database = createDatabase(parseServerEnv({ ...process.env, DATABASE_POOL_MAX: "1", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
let failed = false;
try {
  console.error(`${options.apply ? "APPLY" : "DRY RUN"} with ${model.model}${options.limit ? `, at most ${options.limit} products` : ""}`);
  const summary = await backfillSearchWords({ pool: database.pool, chat: model.chat, apply: options.apply, limit: options.limit, log: line => console.log(line) });
  const counts = { ...summary }; delete counts.proposals;
  console.error(JSON.stringify({ mode: options.apply ? "apply" : "dry-run", model: model.model, ...counts }));
  if (summary.stoppedByDailyLimit) console.error(`Stopped by the daily limit after ${summary.generated + summary.failed} of ${summary.selected} products; run again later to continue.`);
} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : error);
} finally { await database.close(); }
process.exitCode = failed ? 1 : 0;
