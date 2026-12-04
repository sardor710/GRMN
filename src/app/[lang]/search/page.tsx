import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { SearchResultsView } from "@/components/search/SearchResultsView";
import { initPageLocale } from "@/i18n/page-locale";
import { searchIndex } from "@/lib/search/engine";
import { getSearchIndex } from "@/server/search/index-store";
import { AuthFailure } from "@/server/auth/config";
import type { SearchResponse } from "@/contracts/search";

export const dynamic = "force-dynamic";

const MAX_QUERY_CHARS = 100;
const RESULT_LIMIT = 48;
const DID_YOU_MEAN_MAX = 4;

function readQuery(value: string | string[] | undefined): string {
  const first = Array.isArray(value) ? value[0] : value;
  return (first ?? "").slice(0, MAX_QUERY_CHARS).trim();
}

export async function generateMetadata({ params }: PageProps<"/[lang]/search">): Promise<Metadata> {
  const locale = await initPageLocale(params);
  const t = await getTranslations({ locale, namespace: "SearchPage" });
  return { title: t("metaTitle"), robots: { index: false } };
}

type Outcome = { state: "prompt" } | { state: "warming" } | { state: "done"; result: SearchResponse; didYouMean: string[] };

async function run(query: string, locale: "en" | "ru" | "kk"): Promise<Outcome> {
  if (!query) return { state: "prompt" };
  try {
    const index = await getSearchIndex();
    const result = searchIndex(index, query, locale, RESULT_LIMIT);
    let didYouMean: string[] = [];
    if (result.hits.length === 0) {
      const relaxed = query.split(/\s+/u).slice(0, -1).join(" ");
      if (relaxed) didYouMean = searchIndex(index, relaxed, locale, DID_YOU_MEAN_MAX).completions.slice(0, DID_YOU_MEAN_MAX);
    }
    return { state: "done", result, didYouMean };
  } catch (error) {
    if (error instanceof AuthFailure && error.code === "SEARCH_WARMING") return { state: "warming" };
    throw error;
  }
}

export default async function SearchPage({ params, searchParams }: PageProps<"/[lang]/search">) {
  const locale = await initPageLocale(params);
  const query = readQuery((await searchParams).q);
  const outcome = await run(query, locale);
  // The first answer is rendered on the server (fast first paint, works without JavaScript); the view then keeps the
  // search bar on top and updates the results live as the words change.
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 min-[1200px]:px-0">
        <SearchResultsView
          locale={locale}
          initialQuery={query}
          initial={outcome.state === "done" ? outcome.result : null}
          initialDidYouMean={outcome.state === "done" ? outcome.didYouMean : []}
          warming={outcome.state === "warming"}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
