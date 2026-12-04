// Smart search text folding: tokens (`normalize`), Cyrillic and Kazakh → Latin (`latin`), and a phonetic key (`key`)
// so "феникс", "fēnix" and "FENIX" all meet at "feniks". Pure functions, no dependencies.

/** Brand words: optional in a query, never required. */
export const STOP: ReadonlySet<string> = new Set(["garmin", "гармин"]);

/**
 * Shopping words ("buy", "price" in EN/RU/KZ): optional in a query, never required. Unlike `STOP` they are not dropped
 * from product names. Kazakh "сатып алу" (to buy) drops "алу" only right after "сатып".
 */
export const INTENT: ReadonlySet<string> = new Set(["купить", "цена", "стоимость", "buy", "price", "cost", "сатып", "баға"]);

const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
  // Kazakh
  ә: "a", ғ: "g", қ: "k", ң: "n", ө: "o", ұ: "u", ү: "u", һ: "h", і: "i",
};

const COMBINING = /\p{M}/gu;
// Decomposed й / ё (base + combining mark) must keep their own letter: put them back before marks are stripped.
const restoreCyrillic = (text: string): string => text.replace(/й/g, "й").replace(/ё/g, "ё");

/** Lower-cased tokens: NFKD, diacritics stripped (ē→e), split on non-alphanumerics and on letter↔digit boundaries. */
export function normalize(text: string): string[] {
  if (!text) return [];
  const folded = restoreCyrillic(text.toLowerCase().normalize("NFKD")).replace(COMBINING, "");
  return folded.match(/\p{L}+|\p{Nd}+/gu) ?? [];
}

/** Transliterates Cyrillic (Russian and Kazakh) to Latin; other characters pass through lower-cased, marks stripped. */
export function latin(token: string): string {
  const folded = restoreCyrillic(token.toLowerCase().normalize("NFKD")).replace(COMBINING, "");
  let out = "";
  for (const ch of folded) out += CYRILLIC[ch] ?? ch;
  return out;
}

/** Phonetic fold applied after `latin`: qu→kv, x→ks, c/q→k, w→v, ph→f, ee/y→i, doubled letters (not digits) collapsed. "mm" stays "mm". */
export function key(token: string): string {
  if (token === "mm") return "mm";
  return token
    .replace(/ph/g, "f")
    .replace(/qu/g, "kv")
    .replace(/x/g, "ks")
    .replace(/[cq]/g, "k")
    .replace(/w/g, "v")
    .replace(/ee/g, "i")
    .replace(/y/g, "i")
    .replace(/(\p{L})\1+/gu, "$1");
}

/**
 * Damerau-Levenshtein distance (optimal string alignment: a transposition counts as one edit).
 * With `max`, returns `max + 1` as soon as the distance is known to exceed it.
 */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev2: number[] = [];
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur[j] = d;
      if (d < rowMin) rowMin = d;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}
