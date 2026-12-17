/**
 * Part-number search (live bug 4). Customers type a SKU in many shapes: 010-03014-02, 0100301402, 03014-02, 03014, or
 * the last five digits. Both sides are reduced to lower-case letters and digits, and the compact query is looked for
 * inside the compact SKU. The text only ever travels as a bound parameter, so there is no LIKE and nothing to escape.
 */

export const MAX_SEARCH_LENGTH = 200;
const MIN_COMPACT_LENGTH = 4;
const MIN_SPACED_LENGTH = 5;

export interface PartQuery {
  /** Only the digits of the query. */
  digits: string;
  /** Lower-case letters and digits of the query, everything else removed. */
  compact: string;
  /** Long enough to look at SKUs; shorter input only searches names and descriptions (so "03" never matches every SKU). */
  usable: boolean;
}

export function normalizePartQuery(input: string): PartQuery {
  const compact = String(input ?? "").slice(0, MAX_SEARCH_LENGTH).toLowerCase().replace(/[^a-z0-9]/g, "");
  // "43 47" and "fenix 8" are words, not part numbers: input with spaces counts only when it is digits and dashes ("03 014").
  const spaced = /\s/.test(String(input ?? "").trim());
  const usable = compact.length >= MIN_COMPACT_LENGTH && (!spaced || (/^[0-9\s-]+$/.test(String(input ?? "").slice(0, MAX_SEARCH_LENGTH).trim()) && compact.length >= MIN_SPACED_LENGTH));
  return { digits: compact.replace(/[^0-9]/g, ""), compact, usable };
}

const squash = (column: string) => `regexp_replace(lower(${column}),'[^a-z0-9]','','g')`;

/** SQL predicate: the SKU column contains the compact query bound at `param` (a `$n` placeholder). */
export function skuMatch(param: string, column: string): string {
  return `position(${param}::text in ${squash(column)}) > 0`;
}

/**
 * SQL rank of a SKU that matches: exact 3, prefix 2, the middle block (the group after the first dash) 1, any other
 * substring 0. Use only where skuMatch holds.
 */
export function skuRank(param: string, column: string): string {
  const compact = squash(column);
  return `CASE WHEN ${compact}=${param}::text THEN 3 WHEN position(${param}::text in ${compact})=1 THEN 2 WHEN ${squash(`split_part(${column},'-',2)`)}=${param}::text THEN 1 ELSE 0 END`;
}
