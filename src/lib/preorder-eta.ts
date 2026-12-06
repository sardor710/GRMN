// Owner 2026-12-06 (plan docs/plans/2026-12-06-preorder-eta-clients-categories-xl.md, M1): staff type a pre-order
// ETA as DD.MM.YY (or DD.MM.YYYY); it is stored as an ISO date and customers see the weeks until it as a range
// "N–N+2 weeks" (owner picked a range: the +2 covers delivery from the warehouse). Shared by server and browser.

export type EtaParse = { ok: true; iso: string } | { ok: false; error: "format" | "invalid" | "past" };

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** The store's calendar date (Asia/Almaty) as YYYY-MM-DD. */
export function almatyToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Almaty", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find(entry => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function utcDay(iso: string): number | null {
  const match = ISO.exec(iso);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null;
}

/** Staff input → ISO date. Two-digit years are 20YY. Today or earlier is "past". */
export function parseEtaInput(text: string, today: string): EtaParse {
  const match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(text.trim());
  if (!match) return { ok: false, error: "format" };
  const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
  const iso = `${String(year).padStart(4, "0")}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  const eta = utcDay(iso), now = utcDay(today);
  if (eta === null) return { ok: false, error: "invalid" };
  if (now !== null && eta <= now) return { ok: false, error: "past" };
  return { ok: true, iso };
}

/** ISO date → DD.MM.YY as staff type it. */
export function formatEta(iso: string): string {
  const match = ISO.exec(iso);
  return match ? `${match[3]}.${match[2]}.${match[1].slice(2)}` : iso;
}

/** Weeks until the ETA as a range (from = whole weeks rounded up, at least 1; to = from + 2). Null when the ETA is today, past or unreadable. */
export function weeksUntil(iso: string, today: string): { from: number; to: number } | null {
  const eta = utcDay(iso), now = utcDay(today);
  if (eta === null || now === null || eta <= now) return null;
  const from = Math.max(1, Math.ceil((eta - now) / DAY_MS / 7));
  return { from, to: from + 2 };
}

/** Admin (English) label for a pre-order line: "Pre-order · ETA 10.08.27 (8–10 weeks)". */
export function preorderAdminText(eta: string | null, today: string = almatyToday()): string {
  if (!eta) return "Pre-order · no ETA";
  const weeks = weeksUntil(eta, today);
  return `Pre-order · ETA ${formatEta(eta)} (${weeks ? `${weeks.from}–${weeks.to} weeks` : "due now"})`;
}
