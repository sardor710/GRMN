// Plan 2026-12-01 (compare PDF) M2: GET /{lang}/compare/pdf?item=…[&diff=1] — the comparison as a downloadable PDF,
// built from the same reads as the compare page (getCompareItems + buildCompareRows). Products whose read failed
// are left out. With nothing to compare it sends the visitor back to the compare page.
import { getTranslations } from "next-intl/server";
import { NextResponse, type NextRequest } from "next/server";
import { isLocale } from "@/i18n/config";
import { localizedUrl, SITE_URL } from "@/i18n/seo";
import { COMPARE_DIFF_PARAM, COMPARE_PATH, buildCompareRows, parseCompareItems } from "@/lib/compare/compare-items";
import { getCompareItems } from "@/lib/compare/server";
import { buildPdfModel } from "@/lib/compare/pdf/model";
import { loadPdfImage } from "@/lib/compare/pdf/images";
import { renderComparePdf } from "@/lib/compare/pdf/render";
import { comparePdfGate } from "@/lib/compare/pdf/gate";

/** Repeat downloads of the same comparison (same language, same Almaty day) cost no render for a few minutes. */
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX_BYTES = 20 * 1024 * 1024;
const cache = new Map<string, { pdf: Buffer; expires: number }>();
function cached(key: string): Buffer | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expires > Date.now()) return hit.pdf;
  cache.delete(key);
  return null;
}
function remember(key: string, pdf: Buffer): void {
  cache.set(key, { pdf, expires: Date.now() + CACHE_TTL_MS });
  let total = [...cache.values()].reduce((n, entry) => n + entry.pdf.length, 0);
  // Map order is insertion order: drop the oldest until the cache fits.
  for (const [oldKey, entry] of cache) {
    if (total <= CACHE_MAX_BYTES) break;
    cache.delete(oldKey);
    total -= entry.pdf.length;
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ lang: string }> }): Promise<Response> {
  const { lang } = await params;
  if (!isLocale(lang)) return new NextResponse("Not found", { status: 404 });
  const query = request.nextUrl.searchParams;
  const { items } = await getCompareItems(parseCompareItems(query), lang);
  if (items.length === 0) {
    const back = new URL(localizedUrl(COMPARE_PATH, lang));
    back.search = query.toString();
    return NextResponse.redirect(back, 303);
  }

  const tc = await getTranslations({ locale: lang, namespace: "Compare" });
  const groups = buildCompareRows(items.map((item) => item.content), tc("specs"));
  const model = buildPdfModel({ items, groups, locale: lang, onlyDifferences: query.get(COMPARE_DIFF_PARAM) === "1", now: new Date() });
  const labels = { title: tc("title"), pricesAsOf: tc("pdfPricesAsOf", { date: model.pricesAsOf }), footer: tc("pdfFooter"), scan: tc("pdfScan") };

  const started = Date.now();
  // model.url holds the locale, the resolved items and diff; the file name holds the day (prices as of).
  const cacheKey = `${model.url}|${model.fileName}`;
  let pdf: Buffer | null = cached(cacheKey);
  if (!pdf) try {
    // One render at a time (see gate.ts); photos are loaded inside the slot so a queued request holds no buffers.
    pdf = await comparePdfGate.run(async (signal) => {
      // A visitor who gave up while queued (closed the tab, proxy timeout) costs no render.
      if (request.signal.aborted) return null;
      const images = await Promise.all(model.columns.map((column) => loadPdfImage(column.image, SITE_URL).catch(() => null)));
      // Rendered in a worker thread; the gate's deadline aborts it (and stops the worker).
      return renderComparePdf(model, labels, images, { signal });
    });
    if (pdf) remember(cacheKey, pdf);
  } catch (error) {
    console.error("[compare-pdf] render failed", { items: items.length, error: error instanceof Error ? error.message : String(error) });
    return new NextResponse("The PDF could not be created. Please try again.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
  if (!pdf) return new NextResponse("Busy, please try again in a few seconds.", { status: 503, headers: { "Retry-After": "10", "Cache-Control": "no-store" } });
  console.info("[compare-pdf] rendered", { locale: lang, items: items.length, rows: groups.reduce((n, group) => n + group.rows.length, 0), bytes: pdf.length, ms: Date.now() - started });
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${model.fileName}"`,
      "Content-Length": String(pdf.length),
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
