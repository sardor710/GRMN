// Owner 2026-12-06 (plan M4): the product editor's Series field is a type-ahead. Matching ignores case, accents
// (fēnix = fenix) and extra spaces, so typing "marq" offers MARQ and a differently written name never creates a copy.

export interface SeriesOption { key: string; name: string }

/** Lower case, no accents, single spaces. */
export function normalizeSeries(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Options containing the query (names starting with it first) and the option whose name equals it, if any. */
export function matchSeries(query: string, series: readonly SeriesOption[]): { matches: SeriesOption[]; exact: SeriesOption | null } {
  const wanted = normalizeSeries(query);
  if (!wanted) return { matches: [...series], exact: null };
  const scored = series.map(option => ({ option, name: normalizeSeries(option.name) })).filter(entry => entry.name.includes(wanted));
  scored.sort((a, b) => Number(!a.name.startsWith(wanted)) - Number(!b.name.startsWith(wanted)));
  return { matches: scored.map(entry => entry.option), exact: scored.find(entry => entry.name === wanted)?.option ?? null };
}
