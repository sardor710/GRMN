"use client";

import { useEffect, useRef, useState } from "react";
import type { SearchLocale, SearchResponse } from "@/contracts/search";
import { createSuggestionsClient, LruCache, SUGGEST_CACHE_SIZE, type SuggestionsClient, type SuggestionsState } from "./search-helpers";

// One cache per page load, shared by every mount (the panel unmounts when the search closes).
const sharedCache = new LruCache<SearchResponse>(SUGGEST_CACHE_SIZE);

/**
 * As-you-type predictions from `/api/search`: 120 ms debounce, the previous request aborted on new input,
 * nothing sent for an empty query, the last 30 answers cached for 60 s. While loading the previous data stays, so the
 * dropdown never flashes empty; after an error it stays only for the same query.
 */
export function useSearchSuggestions(query: string, locale: SearchLocale): SuggestionsState {
  const [state, setState] = useState<SuggestionsState>({ data: null, loading: false });
  const clientRef = useRef<SuggestionsClient | null>(null);

  useEffect(() => {
    const client = createSuggestionsClient({
      fetch: (url, init) => fetch(url, init),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
      cache: sharedCache,
      onState: setState,
    });
    clientRef.current = client;
    return () => {
      client.dispose();
      clientRef.current = null;
    };
  }, []);

  useEffect(() => {
    clientRef.current?.update(query, locale);
  }, [query, locale]);

  // An empty query never shows stale data, even before the client has published.
  return query.trim() ? state : { data: null, loading: false };
}
