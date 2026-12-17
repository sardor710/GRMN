// Header search predictions: the plain logic behind `useSearchSuggestions` and `SearchPanel`.
// No imports besides types, so node:test can load this file directly.
import type { SearchLocale, SearchResponse } from "../../contracts/search";

export const SUGGEST_DEBOUNCE_MS = 120;
export const SUGGEST_CACHE_SIZE = 30;
/** Cached answers are reused for 60 s (prices and stock change). */
export const SUGGEST_CACHE_TTL_MS = 60_000;
/** The panel shows at most 6 product rows. */
export const SUGGEST_LIMIT = 6;

/** The live results page asks for as many products as the server-rendered page shows. */
export const RESULTS_LIMIT = 48;

/** `/api/search` for the raw input (untrimmed: a trailing space tells the server the word is finished). */
export function suggestionsUrl(query: string, locale: SearchLocale, limit: number = SUGGEST_LIMIT): string {
  return `/api/search?q=${encodeURIComponent(query)}&lang=${locale}&limit=${limit}`;
}

/** The full results page, without the locale prefix (callers localize it). */
export function searchPageHref(query: string): string {
  return `/search?q=${encodeURIComponent(query)}`;
}

/** The longest query the results page works with (same cap as the server page and the box). */
export const MAX_QUERY_CHARS = 100;

/** `?q=` as the server page reads it: capped and trimmed; a missing value is the empty query. */
export function readUrlQuery(value: string | null | undefined): string {
  return (value ?? "").slice(0, MAX_QUERY_CHARS).trim();
}

/** What the results view keeps in step with the address: the `?q=` last seen, the box text, and whether the user typed. */
export interface QuerySync {
  seenUrl: string;
  query: string;
  touched: boolean;
  /** Texts typed since the address last matched the box: the page's own late `?q=` updates, not new searches. */
  pending?: string[];
}

const MAX_PENDING = 20;

/**
 * The results view seeds its box once from the server prop, so a header search (same page, new `?q=`) must re-seed it.
 * Called with the current `?q=` on every render: an unchanged address keeps the state (same object); an address that
 * echoes the box, or a text typed since the address last matched it (the page's own replaceState arriving after more
 * typing), is only recorded; any other change is a new search from outside, so the box takes the address and shows the
 * server answer again (touched off).
 */
export function syncQueryWithUrl(state: QuerySync, urlQuery: string): QuerySync {
  if (urlQuery === state.seenUrl) return state;
  if (urlQuery === state.query.trim()) return { seenUrl: urlQuery, query: state.query, touched: state.touched };
  if (state.pending?.includes(urlQuery)) return { ...state, seenUrl: urlQuery };
  return { seenUrl: urlQuery, query: urlQuery, touched: false };
}

/** The state after the user types `value` in the results box. */
export function typeQuery(state: QuerySync, value: string): QuerySync {
  const query = value.slice(0, MAX_QUERY_CHARS);
  const text = query.trim();
  const pending = (state.pending ?? []).filter((item) => item !== text);
  return { seenUrl: state.seenUrl, query, touched: true, pending: [...pending, text].slice(-MAX_PENDING) };
}

/** A small least-recently-used map whose entries expire (a Map keeps insertion order; reads move the key to the end). */
export class LruCache<V> {
  private readonly entries = new Map<string, { value: V; at: number }>();
  private readonly size: number;
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(size: number, options: { ttlMs?: number; now?: () => number } = {}) {
    this.size = size;
    this.ttlMs = options.ttlMs ?? SUGGEST_CACHE_TTL_MS;
    this.now = options.now ?? Date.now;
  }

  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) return undefined;
    this.entries.delete(key);
    if (this.now() - entry.at > this.ttlMs) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, { value, at: this.now() });
    while (this.entries.size > this.size) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}

export interface SuggestionsState {
  data: SearchResponse | null;
  loading: boolean;
}

interface FetchResult {
  ok: boolean;
  json(): Promise<unknown>;
}

export interface SuggestionsClientOptions {
  fetch: (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<FetchResult>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  cache: LruCache<SearchResponse>;
  onState: (state: SuggestionsState) => void;
  delay?: number;
  /** Products per answer (default SUGGEST_LIMIT, the header dropdown). */
  limit?: number;
}

export interface SuggestionsClient {
  update(query: string, locale: SearchLocale): void;
  dispose(): void;
}

function isSearchResponse(value: unknown): value is SearchResponse {
  if (!value || typeof value !== "object") return false;
  const body = value as Partial<SearchResponse>;
  return typeof body.query === "string" && Array.isArray(body.hits) && Array.isArray(body.completions) && Array.isArray(body.categories);
}

/**
 * Debounced, cancellable suggestions. Every `update` cancels the pending timer and request; only the newest
 * request may publish (a sequence number guards fetches that ignore the abort signal). While loading the last data
 * stays; after an error it stays only if it answers the same (trimmed) query, so no stale rows sit under a new query.
 */
export function createSuggestionsClient(options: SuggestionsClientOptions): SuggestionsClient {
  const delay = options.delay ?? SUGGEST_DEBOUNCE_MS;
  const limit = options.limit ?? SUGGEST_LIMIT;
  let data: SearchResponse | null = null;
  let timer: unknown = null;
  let controller: AbortController | null = null;
  let sequence = 0;
  let disposed = false;

  const publish = (loading: boolean) => {
    if (!disposed) options.onState({ data, loading });
  };
  const cancel = () => {
    sequence += 1;
    if (timer !== null) options.clearTimer(timer);
    timer = null;
    controller?.abort();
    controller = null;
  };

  return {
    update(query, locale) {
      cancel();
      if (!query.trim()) {
        data = null;
        publish(false);
        return;
      }
      const key = `${locale}\u0000${limit}\u0000${query}`;
      const cached = options.cache.get(key);
      if (cached) {
        data = cached;
        publish(false);
        return;
      }
      const mine = sequence;
      publish(true);
      timer = options.setTimer(() => {
        timer = null;
        const abort = new AbortController();
        controller = abort;
        options
          .fetch(suggestionsUrl(query, locale, limit), { signal: abort.signal, headers: { Accept: "application/json" } })
          .then(async (response) => {
            if (!response.ok) return null;
            const body: unknown = await response.json();
            return isSearchResponse(body) ? body : null;
          })
          .catch(() => null)
          .then((body) => {
            if (mine !== sequence) return;
            controller = null;
            if (body) {
              options.cache.set(key, body);
              data = body;
            } else if (data && data.query !== query.trim()) {
              data = null;
            }
            publish(false);
          });
      }, delay);
    },
    dispose() {
      cancel();
      disposed = true;
    },
  };
}

/** Next active option in a list of `count` (wrapping); -1 is "none". */
export function moveActive(current: number, count: number, step: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0) return step === 1 ? 0 : count - 1;
  return (current + step + count) % count;
}

export interface HighlightPart {
  text: string;
  match: boolean;
}

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Splits `text` around the first case- and diacritic-insensitive occurrence of the trimmed `query`. */
export function splitHighlight(text: string, query: string): HighlightPart[] {
  const needle = fold(query.trim());
  if (!needle) return [{ text, match: false }];
  // Fold per character and remember which original character each folded unit came from.
  const chars = Array.from(text);
  const owners: number[] = [];
  const starts: number[] = [];
  let folded = "";
  let offset = 0;
  chars.forEach((char, index) => {
    starts.push(offset);
    const part = fold(char);
    folded += part;
    for (let i = 0; i < part.length; i += 1) owners.push(index);
    offset += char.length;
  });
  starts.push(offset);
  const at = folded.indexOf(needle);
  if (at < 0) return [{ text, match: false }];
  const from = starts[owners[at]];
  const to = starts[owners[at + needle.length - 1] + 1];
  return [
    { text: text.slice(0, from), match: false },
    { text: text.slice(from, to), match: true },
    { text: text.slice(to), match: false },
  ].filter((part) => part.text);
}
