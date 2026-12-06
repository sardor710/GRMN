"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { responseError, type CustomerOption } from "./targets-client";

/**
 * Customers (accounts without a staff role) by name or phone, debounced 250 ms. Results belong to the term they were
 * fetched for, so a stale answer is never shown for a newer term and nothing is set synchronously in the effect.
 */
export function useCustomerSearch(query: string): { term: string; results: CustomerOption[]; searching: boolean; error: string | null } {
  const t = useTranslations("discounts.customers");
  const term = query.trim();
  const [answer, setAnswer] = useState<{ term: string; customers: CustomerOption[]; error: string | null }>({ term: "", customers: [], error: null });

  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/admin/customer-groups?search=${encodeURIComponent(term)}`, { signal: controller.signal }).then(async response => {
        if (!response.ok) throw new Error(await responseError(response, "", ""));
        const data = (await response.json()) as { customers?: CustomerOption[] };
        setAnswer({ term, customers: data.customers ?? [], error: null });
      }).catch(error => {
        if (!controller.signal.aborted) setAnswer({ term, customers: [], error: error instanceof Error ? error.message : "" });
      });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term]);

  const current = term.length >= 2 && answer.term === term;
  return { term, results: current ? answer.customers : [], searching: term.length >= 2 && !current, error: current && answer.error !== null ? answer.error || t("searchUnavailable") : null };
}
