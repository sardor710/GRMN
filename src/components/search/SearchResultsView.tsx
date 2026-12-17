"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ProductCard } from "@/components/ProductCard";
import { Link } from "@/i18n/navigation";
import type { SearchLocale, SearchResponse } from "@/contracts/search";
import { searchHitHref, searchHitToProduct } from "@/lib/search/view";
import { GhSearchIcon } from "../home/header-icons";
import { createSuggestionsClient, LruCache, MAX_QUERY_CHARS, readUrlQuery, RESULTS_LIMIT, suggestionsUrl, syncQueryWithUrl, type QuerySync, type SuggestionsClient, type SuggestionsState } from "./search-helpers";

/** Results update a little after the last keystroke, so a fast typist sends one request, not one per letter. */
const LIVE_DEBOUNCE_MS = 150;
const DID_YOU_MEAN_MAX = 4;

const resultsCache = new LruCache<SearchResponse>(20);

interface Props {
  locale: SearchLocale;
  initialQuery: string;
  /** The server-rendered answer for `initialQuery` (null when the query is empty or the index is warming). */
  initial: SearchResponse | null;
  initialDidYouMean: string[];
  warming: boolean;
}

/** Live answers from /api/search with the same debounce/abort/cache client as the header dropdown, 48 products each. */
function useLiveResults(query: string, locale: SearchLocale, enabled: boolean): SuggestionsState {
  const [state, setState] = useState<SuggestionsState>({ data: null, loading: false });
  const clientRef = useRef<SuggestionsClient | null>(null);
  useEffect(() => {
    const client = createSuggestionsClient({
      fetch: (url, init) => fetch(url, init),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
      cache: resultsCache,
      onState: setState,
      delay: LIVE_DEBOUNCE_MS,
      limit: RESULTS_LIMIT,
    });
    clientRef.current = client;
    return () => {
      client.dispose();
      clientRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (enabled) clientRef.current?.update(query, locale);
  }, [query, locale, enabled]);
  return state;
}

/** "Did you mean": completions for the query without its last word, asked only when a query finds nothing. */
function useDidYouMean(query: string, locale: SearchLocale, noHits: boolean, seed: { query: string; words: string[] }) {
  const [found, setFound] = useState(seed);
  const relaxed = query.trim().split(/\s+/u).slice(0, -1).join(" ");
  useEffect(() => {
    if (!noHits || !relaxed || found.query === query.trim()) return;
    const abort = new AbortController();
    fetch(suggestionsUrl(relaxed, locale, DID_YOU_MEAN_MAX), { signal: abort.signal, headers: { Accept: "application/json" } })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: SearchResponse | null) => setFound({ query: query.trim(), words: body?.completions.slice(0, DID_YOU_MEAN_MAX) ?? [] }))
      .catch(() => {});
    return () => abort.abort();
  }, [noHits, relaxed, query, locale, found.query]);
  return noHits && found.query === query.trim() ? found.words : [];
}

/**
 * The search results page body (garmin.com style): the search bar stays on top and the results below follow every
 * change of the words, without reloading the page. The address keeps ?q= in step, so the page can be shared or
 * reloaded, and Back still leaves the search page in one step (the address is replaced, not pushed).
 */
export function SearchResultsView({ locale, initialQuery, initial, initialDidYouMean, warming }: Props) {
  const t = useTranslations("SearchPage");
  const th = useTranslations("Header");
  const urlQuery = readUrlQuery(useSearchParams().get("q"));
  // The box text is seeded from the server prop only once; a header search changes ?q= without remounting this view,
  // so every render compares the address with what was last seen and re-seeds the box (and the server answer) on a new search.
  const [sync, setSync] = useState<QuerySync>({ seenUrl: initialQuery, query: initialQuery, touched: false });
  const synced = syncQueryWithUrl(sync, urlQuery);
  if (synced !== sync) setSync(synced);
  const { query, touched } = synced;
  const inputRef = useRef<HTMLInputElement>(null);
  const live = useLiveResults(query, locale, touched);

  const trimmed = query.trim();
  const data = touched ? live.data : initial;
  const loading = touched && live.loading;
  const shown = data && data.query === trimmed ? data : data && loading ? data : null;
  const noHits = !!shown && !loading && shown.hits.length === 0;
  const didYouMean = useDidYouMean(query, locale, noHits, { query: initialQuery, words: initialDidYouMean });

  // Keep ?q= in step with the settled query (replace, so typing never fills the history).
  useEffect(() => {
    if (!touched || loading) return;
    const url = new URL(window.location.href);
    if (trimmed) url.searchParams.set("q", trimmed);
    else url.searchParams.delete("q");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [touched, loading, trimmed]);

  // An empty search page puts the cursor in the bar; with results already shown it does not pop the phone keyboard.
  useEffect(() => {
    if (!initialQuery) inputRef.current?.focus();
  }, [initialQuery]);

  const change = (value: string) => {
    setSync({ ...synced, touched: true, query: value.slice(0, MAX_QUERY_CHARS) });
  };

  return (
    <>
      <form
        role="search"
        className="mx-auto w-full max-w-[800px]"
        onSubmit={(event) => {
          event.preventDefault();
          inputRef.current?.blur();
        }}
      >
        <label htmlFor="search-page-input" className="sr-only">{th("searchHeading")}</label>
        <div className="flex items-center gap-3 border-b-2 border-black pb-2">
          <GhSearchIcon className="h-5 w-5 flex-none" aria-hidden="true" />
          <input
            ref={inputRef}
            id="search-page-input"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            value={query}
            placeholder={th("searchPlaceholder")}
            onChange={(event) => change(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[20px] leading-[28px] text-black outline-none placeholder:text-garmin-text-muted [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label={t("clear")}
              onClick={() => {
                change("");
                inputRef.current?.focus();
              }}
              className="flex h-8 w-8 flex-none items-center justify-center text-[26px] leading-none text-black"
            >
              ×
            </button>
          )}
        </div>
      </form>

      <div className="mt-8" aria-busy={loading}>
        {!trimmed && <p className="py-16 text-center text-[16px] leading-[24px] text-black">{t("prompt")}</p>}
        {trimmed && !shown && !loading && (warming || touched) && (
          <p role="status" className="py-16 text-center text-[16px] leading-[24px] text-black">{t("warming")}</p>
        )}
        {trimmed && shown && (
          <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <h1 className="text-[28px] font-bold leading-[36px] text-black">{t("title", { query: shown.query })}</h1>
            <p className="mt-1 text-[14px] leading-[21px] text-garmin-text-muted" role="status">
              {t("count", { count: shown.hits.length })}
            </p>
            {shown.categories.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2" aria-label={t("categories")}>
                {shown.categories.map((category) => (
                  <li key={category.slug}>
                    <Link href={`/c/${category.slug}`} className="g-btn g-btn--secondary">{category.name}</Link>
                  </li>
                ))}
              </ul>
            )}
            {shown.hits.length === 0 ? (
              <div className="py-16 text-center text-[16px] leading-[24px] text-black">
                <p>{t("empty", { query: shown.query })}</p>
                {didYouMean.length > 0 && (
                  <div className="mt-4">
                    <p className="font-bold">{t("didYouMean")}</p>
                    <ul className="mt-2 flex flex-wrap justify-center gap-2">
                      {didYouMean.map((completion) => (
                        <li key={completion}>
                          <button type="button" className="underline" onClick={() => change(completion)}>{completion}</button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <ul className="mt-4 grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 min-[1200px]:grid-cols-3">
                {shown.hits.map((hit) => (
                  <li key={hit.productCode}>
                    <ProductCard product={searchHitToProduct(hit, locale)} href={searchHitHref(hit)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </>
  );
}
