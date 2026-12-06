"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { TaxonomyLoadError, cachedTaxonomy, loadTaxonomy } from "./taxonomy-cache";

export { invalidateTaxonomy, loadTaxonomy } from "./taxonomy-cache";

export function useTaxonomy() {
  const t = useTranslations("products.catalog.taxonomy");
  const [state, setState] = useState<{ nodes: ReturnType<typeof cachedTaxonomy>; error: unknown }>({ nodes: cachedTaxonomy(), error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (cachedTaxonomy() && attempt === 0) return;
    let active = true;
    loadTaxonomy(attempt > 0)
      .then((nodes) => { if (active) setState({ nodes, error: null }); })
      .catch((error: unknown) => { if (active) setState({ nodes: null, error: error ?? true }); });
    return () => { active = false; };
  }, [attempt]);
  // Shown in the admin language; a network failure ("Failed to fetch") reads as the generic message.
  const error = state.error === null ? null
    : state.error instanceof TaxonomyLoadError
      ? state.error.reason === "postgres" ? t("needsPostgres") : state.error.reason === "invalid" ? t("invalid") : t("loadHttp", { status: state.error.status ?? 0 })
      : t("loadFailed");
  return { nodes: state.nodes, error, loading: !state.nodes && !state.error, retry: () => setAttempt((value) => value + 1) };
}
