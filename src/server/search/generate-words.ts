import "server-only";
import { normalizeSearchWords, SEARCH_WORD_LOCALES, type SearchWordLocale } from "../../lib/catalog/search-words.ts";
import type { ChatFunction } from "../i18n/machine-translate.ts";

// Smart search M2 (owner 2026-12-04): AI-suggested search words for one product, in English, Russian and
// Kazakh, for the admin Generate button and the one-off backfill. Staff review them before anything is saved;
// the storefront search never calls a model. The chat function is injected (tests never reach OpenRouter).

export interface SearchWordsInput { name: string; family: string | null; categories: string[]; options: string[] }
export type GeneratedSearchWords = Record<SearchWordLocale, string[]>;

/** The system prompt, kept in one place so it can be reviewed. The product itself is sent as the user message (JSON). */
export const SEARCH_WORDS_PROMPT = [
  "You write hidden search keywords for one product in a Garmin store in Kazakhstan. Shoppers search in English, Russian and Kazakh,",
  "often misspelled, without diacritics, in the wrong alphabet, or only by the kind of device. Your keywords help them find THIS product.",
  "",
  "The user message is JSON: {\"name\", \"family\", \"categories\", \"options\"} (options are variant values such as sizes, colours, display types).",
  "",
  "Answer with ONE JSON object and nothing else, exactly this shape: {\"en\":[...],\"ru\":[...],\"kk\":[...]}",
  "Each list holds 8 to 25 short search phrases (1 to 4 words, at most 40 characters each), lowercase, no duplicates, no explanations.",
  "",
  "\"en\" (Latin letters):",
  "- the brand and model with and without diacritics (fēnix → fenix), with and without spaces and hyphens (forerunner 970, forerunner970, fr970);",
  "- common misspellings and typos of the model line (fenix → fenics, phoenix, feniks; forerunner → forrunner, foreruner; instinct → instict);",
  "- nicknames and abbreviations shoppers use (fr 265 for Forerunner 265), only when they really refer to this model line;",
  "- the model-line word alone and generic product-type terms: smartwatch, gps watch, running watch, sports watch, bike computer,",
  "  cycling computer, handheld gps, heart rate monitor, satellite communicator, fish finder, as they fit.",
  "",
  "\"ru\" (Russian, Cyrillic):",
  "- Cyrillic spellings and transliterations of the brand and model as Russians type them (garmin → гармин; fenix → феникс, фэникс;",
  "  forerunner → форераннер, форранер; instinct → инстинкт; venu → вену; edge → эдж; pro → про);",
  "- translated product-type terms: умные часы, смарт часы, спортивные часы, часы для бега, gps часы, велокомпьютер, навигатор,",
  "  пульсометр, спутниковый коммуникатор, эхолот, as they fit.",
  "",
  "\"kk\" (Kazakh, Kazakh Cyrillic alphabet only, never Latin or Turkish letters):",
  "- the same Cyrillic spellings of the brand and model (гармин, феникс, форераннер, вену, про);",
  "- translated product-type terms: смарт сағат, ақылды сағат, спорт сағаты, жүгіруге арналған сағат, велокомпьютер, навигатор,",
  "  пульсометр, as they fit.",
  "",
  "Accessories (the name or categories say band, strap, charger, cable, case, mount, bracelet): use their own type terms instead:",
  "  en watch band, strap, bracelet, charger, charging cable, case; ru ремешок, браслет, зарядка, кабель, чехол;",
  "  kk сағат бауы, білезік, зарядтағыш, кабель, қап.",
  "",
  "Rules:",
  "- Keep model numbers and sizes exactly as given (9 stays 9, 1050 stays 1050, 47 mm stays 47 mm). Never change a number.",
  "- Do not name any other model, generation or product line that is not this product (for fēnix 9 Pro: no fenix 8, no epix, no enduro).",
  "- Do not invent features: product-type terms must match the name, family and categories; option words only from the given options.",
  "- For a device (watch, fitness tracker, bike computer, sensor, trainer), never add accessory terms such as band, strap, charger, cable, case",
  "  (ru ремешок, браслет, зарядка, кабель, чехол; kk бау, білезік, зарядтағыш): shoppers typing them want the accessory, not the device.",
  "  A given option value that is a real variant option (\"silicone band\" as a colour or material) may stay.",
  "- No prices, currencies, shop names, URLs or emoji.",
  "- The model names in the examples above only show the pattern: never output them unless they are this product's own name or family.",
].join("\n");

const UNPARSABLE = "SEARCH_WORDS_UNPARSABLE";
const clip = (text: string | null | undefined, max: number) => (text ?? "").trim().slice(0, max);

/** The first balanced {…} block of a model answer (fences and chatter around it are ignored), or null. */
export function firstJSONObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === "\"") inString = false;
    } else if (char === "\"") inString = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/** Parses an answer leniently: first {…} block, string items only, the save's caps (extra words dropped). */
export function parseSearchWordsAnswer(answer: string): GeneratedSearchWords {
  const block = firstJSONObject(answer);
  let parsed: unknown;
  try { parsed = block === null ? null : JSON.parse(block); } catch { parsed = null; }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(UNPARSABLE);
  const lists = Object.fromEntries(SEARCH_WORD_LOCALES.map(locale => {
    const value = (parsed as Record<string, unknown>)[locale];
    return [locale, Array.isArray(value) ? value : []];
  }));
  const result = normalizeSearchWords(lists, "lenient");
  const words = result.ok ? result.words : {};
  const out: GeneratedSearchWords = { en: words.en ?? [], ru: words.ru ?? [], kk: words.kk ?? [] };
  if (!out.en.length && !out.ru.length && !out.kk.length) throw new Error(UNPARSABLE);
  return out;
}

/** Asks the model for search words for one product (one retry on an unreadable answer). Chat errors (limits, timeouts) pass through unchanged. */
export async function generateSearchWords(chat: ChatFunction, input: SearchWordsInput): Promise<GeneratedSearchWords> {
  const product = {
    name: clip(input.name, 200),
    family: clip(input.family, 100) || null,
    categories: input.categories.map(name => clip(name, 100)).filter(Boolean).slice(0, 20),
    options: [...new Set(input.options.map(label => clip(label, 100)).filter(Boolean))].slice(0, 100),
  };
  const messages: Parameters<ChatFunction>[0] = [{ role: "system", content: SEARCH_WORDS_PROMPT }, { role: "user", content: JSON.stringify(product) }];
  // Staging: 4 of 23 first answers could not be read and all 4 succeeded when asked again, so an unreadable answer gets
  // one automatic retry. Chat errors (daily limit, timeouts) are never retried here.
  try {
    return parseSearchWordsAnswer(await chat(messages));
  } catch (error) {
    if (!(error instanceof Error) || error.message !== UNPARSABLE) throw error;
  }
  return parseSearchWordsAnswer(await chat(messages));
}
