// Smart search M2 (owner 2026-12-04): a product's admin "Search words" per language, stored in
// products.search_words (migration 0036) as {en?: string[], ru?: string[], kk?: string[]}.
// Pure helpers shared by the admin save (strict: over-cap input is refused), the AI generator and the
// backfill (lenient: extra words are dropped) and the editor panel (text ↔ list). No server-only imports.

export const SEARCH_WORD_LOCALES = ["en", "ru", "kk"] as const;
export type SearchWordLocale = (typeof SEARCH_WORD_LOCALES)[number];
/** An absent language means "no words" (an empty list is never stored). */
export type SearchWords = Partial<Record<SearchWordLocale, string[]>>;

export const MAX_SEARCH_WORDS = 30;
export const MAX_SEARCH_WORD_LENGTH = 40;

/** Separators of the editor text (a word must not contain one, or join → split would change the list) and control/format characters (jsonb refuses NUL). */
const UNSAFE = /[\p{Cc}\p{Cf},;\n\r]/gu;

/** Turns separators and control characters into spaces, trims (and collapses inner whitespace), drops empties and non-strings, dedupes case-insensitively (first spelling wins). */
export function cleanWordList(list: readonly unknown[]): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const word = item.replace(UNSAFE, " ").replace(/\s+/g, " ").trim();
    const key = word.toLowerCase();
    if (!word || seen.has(key)) continue;
    seen.add(key);
    out.push(word);
  }
  return out;
}

export type SearchWordsResult = { ok: true; words: SearchWords } | { ok: false; message: string };

/**
 * Normalises a search-words value. "strict" refuses more than 30 words in a language or a word over
 * 40 characters (the admin save answers 400); "lenient" drops over-long words and keeps the first 30.
 * Unknown languages are refused in strict mode and ignored in lenient mode.
 */
export function normalizeSearchWords(value: unknown, mode: "strict" | "lenient"): SearchWordsResult {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return { ok: false, message: "Search words must be an object of en/ru/kk lists" };
  const input = value as Record<string, unknown>;
  const words: SearchWords = {};
  for (const [key, list] of Object.entries(input)) {
    if (!(SEARCH_WORD_LOCALES as readonly string[]).includes(key)) {
      if (mode === "strict") return { ok: false, message: `Search words: unknown language "${key.slice(0, 20)}" (use en, ru or kk)` };
      continue;
    }
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      if (mode === "strict") return { ok: false, message: `Search words (${key}) must be a list` };
      continue;
    }
    let cleaned = cleanWordList(list);
    const long = cleaned.find(word => word.length > MAX_SEARCH_WORD_LENGTH);
    if (mode === "strict") {
      if (long) return { ok: false, message: `Search words are at most ${MAX_SEARCH_WORD_LENGTH} characters each: "${long.slice(0, MAX_SEARCH_WORD_LENGTH)}…"` };
      if (cleaned.length > MAX_SEARCH_WORDS) return { ok: false, message: `At most ${MAX_SEARCH_WORDS} search words per language (${key.toUpperCase()} has ${cleaned.length})` };
    } else cleaned = cleaned.filter(word => word.length <= MAX_SEARCH_WORD_LENGTH).slice(0, MAX_SEARCH_WORDS);
    if (cleaned.length) words[key as SearchWordLocale] = cleaned;
  }
  return { ok: true, words };
}

/** A stored value read back (never fails: anything unexpected is dropped). */
export function searchWordsFromStored(value: unknown): SearchWords {
  const result = normalizeSearchWords(value, "lenient");
  return result.ok ? result.words : {};
}

/** Editor text → words: comma or new-line separated. */
export function splitSearchWords(text: string): string[] {
  return cleanWordList(text.split(/[,\n\r]+/));
}

/** Words → editor text (one per line is too tall for 30 words; a comma list reads well). */
export function joinSearchWords(words: readonly string[] | undefined): string {
  return (words ?? []).join(", ");
}
