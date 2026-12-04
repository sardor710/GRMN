import "server-only";
import type { SearchDoc } from "../../contracts/search.ts";
import { buildSearchIndex, type SearchIndex } from "../../lib/search/engine.ts";
import { AuthFailure } from "../auth/config.ts";

// Smart search M3 (plan 2026-12-04, T3.2): one in-memory search index per server process.
// - State lives on globalThis.__grmnSearchIndex, not in module variables: Next may bundle the admin catalogue
//   routes, /api/search and /search separately, and only a process-global lets an admin save reach every copy.
// - getSearchIndex(): the first call builds and waits. Later calls return the cached index at once; when it is older
//   than 60 s they start one background rebuild (stale-while-revalidate, single-flight).
// - invalidateSearchIndex(): the next getSearchIndex() waits for a fresh build. It is synchronous, never throws and
//   never touches the database. A generation counter keeps an invalidate that lands during a build: that build's
//   result is used, and the next call still builds again.
// - Failures: with no good index yet → 503 SEARCH_WARMING (Retry-After 2). After a good build → the last good index
//   keeps being served; for 5 s after a failure, callers don't wait on another attempt (it runs in the background).
//   One fixed console.error line at most once per minute; driver errors are never logged (they may hold the URL).
// - Who invalidates: src/server/cms/catalog-service.ts after each committed admin write (product save, quick edit,
//   SKU delete, category writes) and after a dashboard restock. Everything else relies on the 60 s refresh: bulk
//   product actions, the Garmin import, inventory/order stock changes, translation saves, and campaign
//   changes (admin campaign edits and scheduled start/end: hit prices follow the active campaigns within 60 s).

const TTL_MS = 60_000;
const FAILURE_BACKOFF_MS = 5_000;
const LOG_EVERY_MS = 60_000;

type Loader = () => Promise<SearchDoc[]>;

interface Build {
  generation: number;
  promise: Promise<SearchIndex>;
}

interface StoreState {
  index: SearchIndex | null;
  /** Generation the current index was built for. */
  indexGeneration: number;
  builtAt: number;
  /** Incremented by every invalidate; the index is stale when indexGeneration < generation. */
  generation: number;
  inFlight: Build | null;
  failedAt: number | null;
  loggedAt: number | null;
  loader: Loader | null;
  now: () => number;
}

declare global {
  var __grmnSearchIndex: StoreState | undefined;
}

const defaultLoader: Loader = async () => {
  // Loaded lazily, so the admin catalogue service does not pull the storefront reader in at import time.
  const [{ loadSearchDocs }, { getDatabase }] = await Promise.all([import("./index-load.ts"), import("../db/client.ts")]);
  return loadSearchDocs(getDatabase().pool);
};

function fresh(input: { loader?: Loader | null; now?: () => number } = {}): StoreState {
  return { index: null, indexGeneration: 0, builtAt: 0, generation: 0, inFlight: null, failedAt: null, loggedAt: null, loader: input.loader ?? null, now: input.now ?? Date.now };
}

function state(): StoreState {
  globalThis.__grmnSearchIndex ??= fresh();
  return globalThis.__grmnSearchIndex;
}

function logFailure(s: StoreState): void {
  const now = s.now();
  if (s.loggedAt !== null && now - s.loggedAt < LOG_EVERY_MS) return;
  s.loggedAt = now;
  console.error("Search index build failed (database unavailable?); serving the last good index if there is one");
}

/** Single-flight: joins the build in flight when it is for the current generation, else starts a newer one. */
function rebuild(s: StoreState): Promise<SearchIndex> {
  if (s.inFlight && s.inFlight.generation >= s.generation) return s.inFlight.promise;
  const generation = s.generation;
  const build = { generation } as Build;
  build.promise = (async () => {
    try {
      const index = buildSearchIndex(await (s.loader ?? defaultLoader)());
      if (generation >= s.indexGeneration) {
        s.index = index;
        s.indexGeneration = generation;
        s.builtAt = s.now();
      }
      s.failedAt = null;
      return s.index ?? index;
    } catch (error) {
      s.failedAt = s.now();
      throw error;
    } finally {
      if (s.inFlight === build) s.inFlight = null;
    }
  })();
  s.inFlight = build;
  return build.promise;
}

const warming = () => new AuthFailure("SEARCH_WARMING", 503, "Search is starting up; try again shortly", 2);
const recentlyFailed = (s: StoreState): boolean => s.failedAt !== null && s.now() - s.failedAt < FAILURE_BACKOFF_MS;

function background(s: StoreState): void {
  rebuild(s).catch(() => logFailure(s));
}

export async function getSearchIndex(): Promise<SearchIndex> {
  const s = state();
  const current = s.index;
  if (!current) {
    if (recentlyFailed(s)) {
      background(s);
      throw warming();
    }
    try {
      return await rebuild(s);
    } catch {
      if (s.index) return s.index;
      logFailure(s);
      throw warming();
    }
  }
  if (s.indexGeneration < s.generation) {
    // Invalidated by an admin write: wait for a fresh build, unless one just failed (then serve the old index).
    if (recentlyFailed(s)) {
      background(s);
      return current;
    }
    try {
      return await rebuild(s);
    } catch {
      logFailure(s);
      return s.index ?? current;
    }
  }
  if (s.now() - s.builtAt >= TTL_MS && !recentlyFailed(s)) background(s);
  return current;
}

export function invalidateSearchIndex(): void {
  const s = globalThis.__grmnSearchIndex;
  if (s) s.generation++;
}

/** Tests only: drops the cached index and sets the loader (and clock) used by the next builds. */
export function resetSearchIndexForTests(input: { loader?: Loader | null; now?: () => number } = {}): void {
  globalThis.__grmnSearchIndex = fresh(input);
}
