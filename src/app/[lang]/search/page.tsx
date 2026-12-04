import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { ProductCard } from "@/components/ProductCard";
import { Link } from "@/i18n/navigation";
import { initPageLocale } from "@/i18n/page-locale";
import { searchIndex } from "@/lib/search/engine";
import { searchHitHref, searchHitToProduct } from "@/lib/search/view";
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
  const t = await getTranslations({ locale, namespace: "SearchPage" });
  const query = readQuery((await searchParams).q);
  const outcome = await run(query, locale);
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 min-[1200px]:px-0">
        {outcome.state === "prompt" && <p className="py-16 text-center text-[16px] leading-[24px] text-black">{t("prompt")}</p>}
        {outcome.state === "warming" && (
          <p role="status" className="py-16 text-center text-[16px] leading-[24px] text-black">{t("warming")}</p>
        )}
        {outcome.state === "done" && (
          <>
            <h1 className="text-[28px] font-bold leading-[36px] text-black">
              {t("title", { query })}
            </h1>
            <p className="mt-1 text-[14px] leading-[21px] text-garmin-text-muted" role="status">
              {t("count", { count: outcome.result.hits.length })}
            </p>
            {outcome.result.categories.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2" aria-label={t("categories")}>
                {outcome.result.categories.map((category) => (
                  <li key={category.slug}>
                    <Link href={`/c/${category.slug}`} className="g-btn g-btn--secondary">{category.name}</Link>
                  </li>
                ))}
              </ul>
            )}
            {outcome.result.hits.length === 0 ? (
              <div className="py-16 text-center text-[16px] leading-[24px] text-black">
                <p>{t("empty", { query })}</p>
                {outcome.didYouMean.length > 0 && (
                  <div className="mt-4">
                    <p className="font-bold">{t("didYouMean")}</p>
                    <ul className="mt-2 flex flex-wrap justify-center gap-2">
                      {outcome.didYouMean.map((completion) => (
                        <li key={completion}>
                          <Link href={`/search?q=${encodeURIComponent(completion)}`} className="underline">{completion}</Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap justify-between gap-y-4 pt-4 min-[1200px]:justify-start min-[1200px]:gap-y-0 min-[1200px]:pt-0">
                {outcome.result.hits.map((hit) => (
                  <div
                    key={hit.productCode}
                    className="w-full min-[480px]:w-[calc(50%-.5rem)] min-[1200px]:mt-4 min-[1200px]:ml-4 min-[1200px]:w-[calc(33.3333%-1.35em)] min-[1200px]:first:ml-0"
                  >
                    <ProductCard product={searchHitToProduct(hit, locale)} href={searchHitHref(hit)} />
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
