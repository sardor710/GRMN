"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import type { CategoryTree } from "../categories/category-api";
import { TaxonomyLoadError, cachedCategoryTree, loadCategoryTree } from "./taxonomy-cache";
import { useTaxonomy } from "./useTaxonomy";

/**
 * Both inputs of the category picker in one hook: `tree` is the Admin ▸ Categories tree, `nodes` the flat
 * taxonomy. `loading` stays true until both are present; `error` is whichever failed first.
 */
export function useCategoryTree() {
  const t = useTranslations("products.catalog.taxonomy");
  const flat = useTaxonomy();
  const [state, setState] = useState<{ tree: CategoryTree | null; error: unknown }>({ tree: cachedCategoryTree(), error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (cachedCategoryTree() && attempt === 0) return;
    let active = true;
    loadCategoryTree(attempt > 0)
      .then((tree) => { if (active) setState({ tree, error: null }); })
      .catch((error: unknown) => { if (active) setState({ tree: null, error: error ?? true }); });
    return () => { active = false; };
  }, [attempt]);
  const treeError = state.error === null ? null
    : state.error instanceof TaxonomyLoadError
      ? state.error.reason === "postgres" ? t("needsPostgres") : state.error.reason === "invalid" ? t("invalid") : t("loadHttp", { status: state.error.status ?? 0 })
      : t("loadFailed");
  const error = treeError ?? flat.error;
  const { nodes, retry: retryNodes } = flat;
  return {
    tree: state.tree,
    nodes,
    error,
    loading: !error && !(state.tree && nodes),
    retry: () => { setAttempt((value) => value + 1); retryNodes(); },
  };
}
