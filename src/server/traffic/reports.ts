import "server-only";
import type { Pool } from "pg";
import { z } from "zod";
import type { Permission, Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";

// Owner 2026-11-25: Admin ▸ Traffic reports (plan docs/plans/2026-11-25-traffic-analytics-xl.md).
// A "click" is a visit (traffic_sessions row, counted by when it started); page views are traffic_views rows.
// Ranges are whole local days in the store time zone; hours and weekdays too. Campaign counts add up to
// their format (medium), and formats to their platform: every visit has exactly one (platform, medium, campaign).

export const STORE_TIME_ZONE = "Asia/Almaty";
const MAX_DAYS = 366;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const rangeSchema = z.strictObject({ from: z.string().regex(DATE), to: z.string().regex(DATE) });
const invalid = (): never => { throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown fields"); };

export type Authorize = (headers: Headers, permission: Permission) => Promise<Principal>;
export interface Range { from: string; to: string }

const day = (value: string) => {
  const date = new Date(value + "T00:00:00Z");
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? invalid() : date;
};
/** Validates a {from,to} range of local dates (to ≥ from, at most 366 days). */
export function parseRange(input: unknown): Range {
  const parsed = rangeSchema.safeParse(input);
  if (!parsed.success) return invalid();
  const from = day(parsed.data.from), to = day(parsed.data.to);
  const days = (to.getTime() - from.getTime()) / 86_400_000 + 1;
  if (days < 1 || days > MAX_DAYS) invalid();
  return parsed.data;
}
// $1 = from date, $2 = to date (inclusive), local days in the store time zone.
export const WINDOW = (column: string) => `${column} >= ($1::date)::timestamp AT TIME ZONE '${STORE_TIME_ZONE}' AND ${column} < ($2::date + 1)::timestamp AT TIME ZONE '${STORE_TIME_ZONE}'`;
// v2 (owner 2026-11-26): the same window with an upper cutoff $3 (timestamptz). The previous period of a range
// that ends today is cut at the same time of day, so "Today" compares with "yesterday until now".
const CUT = (column: string) => `${WINDOW(column)} AND ${column} < $3::timestamptz`;
const addDays = (date: string, n: number) => new Date(Date.parse(date + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

export interface TotalsDTO {
  clicks: number; visitors: number; pageViews: number; newVisitors: number; returningVisitors: number;
  /** Average length of visits with two or more pages (a one-page visit has no measurable length). */
  avgVisitSeconds: number | null; pagesPerVisit: number | null; /** 0..1 */ singlePageRate: number | null;
}
export interface SummaryDTO extends TotalsDTO { previous: TotalsDTO | null; previousRange: Range; trackingSince: string | null }
export interface DayDTO { date: string; clicks: number; pageViews: number; visitors: number }
export interface PagesDTO { landing: { path: string; visits: number; singlePageRate: number; productName: string | null }[]; pages: { path: string; views: number; visitors: number; productName: string | null }[] }
export interface AudienceDTO { languages: { locale: string | null; clicks: number }[]; browsers: { browser: string | null; clicks: number }[]; referrers: { host: string; clicks: number }[] }
export interface CampaignDTO { campaign: string | null; clicks: number }
export interface MediumDTO { medium: string | null; clicks: number; campaigns: CampaignDTO[] }
export interface PlatformDTO { platform: string; clicks: number; visitors: number; previousClicks: number | null; mediums: MediumDTO[] }
export interface SourcesDTO { platforms: PlatformDTO[] }
export interface TimelineDTO { days: DayDTO[]; /** The previous period, aligned by index; null when it predates tracking. */ previous: DayDTO[] | null }
export interface HeatmapDTO { cells: { weekday: number; hour: number; pageViews: number }[] }
export interface ProductViewsDTO { products: { productId: string; name: string | null; views: number; visitors: number; previousViews: number | null }[] }
export interface DevicesDTO { os: { os: string; clicks: number }[]; deviceTypes: { deviceType: string; clicks: number }[] }

const byClicks = <T extends { clicks: number }>(a: T, b: T) => b.clicks - a.clicks;

export function createTrafficReports({ pool, authorize, now = () => new Date() }: { pool: Pick<Pool, "query">; authorize: Authorize; now?: () => Date }) {
  const FAR = "infinity";
  /** The previous window (same length, right before) as query args with its cutoff, or null before tracking began. */
  async function previousOf(from: string, to: string): Promise<{ args: string[]; range: Range; trackingSince: string | null; comparable: boolean }> {
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    const range = { from: addDays(from, -days), to: addDays(to, -days) };
    const since = (await pool.query<{ since: string | null }>(`SELECT to_char(min(started_at AT TIME ZONE '${STORE_TIME_ZONE}'), 'YYYY-MM-DD') AS since FROM traffic_sessions`)).rows[0]?.since ?? null;
    const cutoff = new Date(now().getTime() - days * 86_400_000).toISOString();
    return { args: [range.from, range.to, cutoff], range, trackingSince: since, comparable: since !== null && since <= range.from };
  }
  async function totals(args: string[]): Promise<TotalsDTO> {
    const row = (await pool.query<{ clicks: number; visitors: number; page_views: number; returning_visitors: number; avg_seconds: number | null; pages_per_visit: number | null; single_rate: number | null }>(
      `WITH s AS (SELECT * FROM traffic_sessions WHERE ${CUT("started_at")})
       SELECT (SELECT count(*)::int FROM s) AS clicks,
              (SELECT count(DISTINCT visitor_id)::int FROM s) AS visitors,
              (SELECT count(*)::int FROM traffic_views WHERE ${CUT("occurred_at")}) AS page_views,
              -- Returning = came back: at least one visit in the window is not the visitor's first ever.
              (SELECT count(DISTINCT visitor_id)::int FROM s WHERE EXISTS (SELECT 1 FROM traffic_sessions e WHERE e.visitor_id = s.visitor_id AND e.started_at < s.started_at)) AS returning_visitors,
              (SELECT avg(extract(epoch FROM last_seen_at - started_at))::float8 FROM s WHERE views >= 2) AS avg_seconds,
              (SELECT avg(views)::float8 FROM s) AS pages_per_visit,
              (SELECT avg((views = 1)::int)::float8 FROM s) AS single_rate`, args)).rows[0];
    return { clicks: row.clicks, visitors: row.visitors, pageViews: row.page_views, newVisitors: row.visitors - row.returning_visitors, returningVisitors: row.returning_visitors,
      avgVisitSeconds: row.avg_seconds === null ? null : Math.round(row.avg_seconds), pagesPerVisit: row.pages_per_visit, singlePageRate: row.single_rate };
  }
  async function days(args: string[]): Promise<DayDTO[]> {
    const rows = (await pool.query<{ date: string; clicks: number; page_views: number; visitors: number }>(
      `WITH days AS (SELECT generate_series($1::date, $2::date, interval '1 day')::date AS d),
            c AS (SELECT (started_at AT TIME ZONE '${STORE_TIME_ZONE}')::date AS d, count(*)::int AS n, count(DISTINCT visitor_id)::int AS u FROM traffic_sessions WHERE ${CUT("started_at")} GROUP BY 1),
            v AS (SELECT (occurred_at AT TIME ZONE '${STORE_TIME_ZONE}')::date AS d, count(*)::int AS n FROM traffic_views WHERE ${CUT("occurred_at")} GROUP BY 1)
       SELECT to_char(days.d, 'YYYY-MM-DD') AS date, coalesce(c.n, 0) AS clicks, coalesce(v.n, 0) AS page_views, coalesce(c.u, 0) AS visitors
         FROM days LEFT JOIN c ON c.d = days.d LEFT JOIN v ON v.d = days.d ORDER BY days.d`, args)).rows;
    return rows.map(r => ({ date: r.date, clicks: r.clicks, pageViews: r.page_views, visitors: r.visitors }));
  }
  async function prepare(headers: Headers, input: unknown) {
    await authorize(headers, "orders:read");
    const range = parseRange(input);
    return [range.from, range.to];
  }

  async function summary(headers: Headers, input: unknown): Promise<SummaryDTO> {
    const [from, to] = await prepare(headers, input);
    const prev = await previousOf(from, to);
    const current = await totals([from, to, FAR]);
    return { ...current, previous: prev.comparable ? await totals(prev.args) : null, previousRange: prev.range, trackingSince: prev.trackingSince };
  }

  async function sources(headers: Headers, input: unknown): Promise<SourcesDTO> {
    const args = await prepare(headers, input);
    const rows = (await pool.query<{ platform: string; medium: string | null; campaign: string | null; clicks: number }>(
      `SELECT platform, medium, campaign, count(*)::int AS clicks FROM traffic_sessions WHERE ${WINDOW("started_at")} GROUP BY 1,2,3`, args)).rows;
    const visitors = new Map((await pool.query<{ platform: string; visitors: number }>(
      `SELECT platform, count(DISTINCT visitor_id)::int AS visitors FROM traffic_sessions WHERE ${WINDOW("started_at")} GROUP BY 1`, args)).rows.map(r => [r.platform, r.visitors]));
    const prev = await previousOf(args[0], args[1]);
    const before = prev.comparable ? new Map((await pool.query<{ platform: string; clicks: number }>(
      `SELECT platform, count(*)::int AS clicks FROM traffic_sessions WHERE ${CUT("started_at")} GROUP BY 1`, prev.args)).rows.map(r => [r.platform, r.clicks])) : null;
    const platforms = new Map<string, PlatformDTO>();
    for (const row of rows) {
      const platform = platforms.get(row.platform) ?? { platform: row.platform, clicks: 0, visitors: visitors.get(row.platform) ?? 0, previousClicks: before ? before.get(row.platform) ?? 0 : null, mediums: [] };
      platforms.set(row.platform, platform);
      let medium = platform.mediums.find(m => m.medium === row.medium);
      if (!medium) { medium = { medium: row.medium, clicks: 0, campaigns: [] }; platform.mediums.push(medium); }
      medium.campaigns.push({ campaign: row.campaign, clicks: row.clicks });
      medium.clicks += row.clicks;
      platform.clicks += row.clicks;
    }
    const list = [...platforms.values()].sort((a, b) => byClicks(a, b) || a.platform.localeCompare(b.platform));
    for (const p of list) { p.mediums.sort(byClicks); for (const m of p.mediums) m.campaigns.sort(byClicks); }
    return { platforms: list };
  }

  async function timeline(headers: Headers, input: unknown): Promise<TimelineDTO> {
    const [from, to] = await prepare(headers, input);
    const prev = await previousOf(from, to);
    return { days: await days([from, to, FAR]), previous: prev.comparable ? await days(prev.args) : null };
  }

  async function heatmap(headers: Headers, input: unknown): Promise<HeatmapDTO> {
    const args = await prepare(headers, input);
    const rows = (await pool.query<{ weekday: number; hour: number; page_views: number }>(
      `SELECT extract(isodow FROM occurred_at AT TIME ZONE '${STORE_TIME_ZONE}')::int AS weekday,
              extract(hour FROM occurred_at AT TIME ZONE '${STORE_TIME_ZONE}')::int AS hour, count(*)::int AS page_views
         FROM traffic_views WHERE ${WINDOW("occurred_at")} GROUP BY 1,2 ORDER BY 1,2`, args)).rows;
    return { cells: rows.map(r => ({ weekday: r.weekday, hour: r.hour, pageViews: r.page_views })) };
  }

  async function products(headers: Headers, input: unknown): Promise<ProductViewsDTO> {
    const args = await prepare(headers, input);
    const rows = (await pool.query<{ product_id: string; name: string | null; views: number; visitors: number }>(
      `SELECT v.product_id, p.name, count(*)::int AS views, count(DISTINCT s.visitor_id)::int AS visitors
         FROM traffic_views v JOIN traffic_sessions s ON s.id = v.session_id LEFT JOIN products p ON p.id = v.product_id
        WHERE v.product_id IS NOT NULL AND ${WINDOW("v.occurred_at")}
        GROUP BY v.product_id, p.name ORDER BY views DESC, v.product_id LIMIT 20`, args)).rows;
    const prev = await previousOf(args[0], args[1]);
    const before = prev.comparable ? new Map((await pool.query<{ product_id: string; views: number }>(
      `SELECT product_id, count(*)::int AS views FROM traffic_views WHERE product_id = ANY($4::uuid[]) AND ${CUT("occurred_at")} GROUP BY 1`, [...prev.args, rows.map(r => r.product_id)])).rows.map(r => [r.product_id, r.views])) : null;
    return { products: rows.map(r => ({ productId: r.product_id, name: r.name, views: r.views, visitors: r.visitors, previousViews: before ? before.get(r.product_id) ?? 0 : null })) };
  }

  async function devices(headers: Headers, input: unknown): Promise<DevicesDTO> {
    const args = await prepare(headers, input);
    const os = (await pool.query<{ os: string; clicks: number }>(`SELECT os, count(*)::int AS clicks FROM traffic_sessions WHERE ${WINDOW("started_at")} GROUP BY 1 ORDER BY 2 DESC, 1`, args)).rows;
    const types = (await pool.query<{ device_type: string; clicks: number }>(`SELECT device_type, count(*)::int AS clicks FROM traffic_sessions WHERE ${WINDOW("started_at")} GROUP BY 1 ORDER BY 2 DESC, 1`, args)).rows;
    return { os, deviceTypes: types.map(r => ({ deviceType: r.device_type, clicks: r.clicks })) };
  }

  async function pages(headers: Headers, input: unknown): Promise<PagesDTO> {
    const args = await prepare(headers, input);
    const landing = (await pool.query<{ path: string; visits: number; single_rate: number; product_name: string | null }>(
      `SELECT s.landing_path AS path, count(*)::int AS visits, avg((s.views = 1)::int)::float8 AS single_rate,
              max((SELECT p.name FROM traffic_views v JOIN products p ON p.id = v.product_id WHERE v.session_id = s.id AND v.path = s.landing_path LIMIT 1)) AS product_name
         FROM traffic_sessions s WHERE ${WINDOW("s.started_at")} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10`, args)).rows;
    const viewed = (await pool.query<{ path: string; views: number; visitors: number; product_name: string | null }>(
      `SELECT v.path, count(*)::int AS views, count(DISTINCT s.visitor_id)::int AS visitors, max(p.name) AS product_name
         FROM traffic_views v JOIN traffic_sessions s ON s.id = v.session_id LEFT JOIN products p ON p.id = v.product_id
        WHERE ${WINDOW("v.occurred_at")} GROUP BY v.path ORDER BY 2 DESC, 1 LIMIT 10`, args)).rows;
    return { landing: landing.map(r => ({ path: r.path, visits: r.visits, singlePageRate: r.single_rate, productName: r.product_name })), pages: viewed.map(r => ({ path: r.path, views: r.views, visitors: r.visitors, productName: r.product_name })) };
  }

  async function audience(headers: Headers, input: unknown): Promise<AudienceDTO> {
    const args = await prepare(headers, input);
    const group = async (column: string, extra = "") => (await pool.query<{ key: string | null; clicks: number }>(
      `SELECT ${column} AS key, count(*)::int AS clicks FROM traffic_sessions WHERE ${WINDOW("started_at")} ${extra} GROUP BY 1 ORDER BY 2 DESC, 1 NULLS LAST LIMIT 10`, args)).rows;
    return {
      languages: (await group("locale")).map(r => ({ locale: r.key, clicks: r.clicks })),
      browsers: (await group("browser")).map(r => ({ browser: r.key, clicks: r.clicks })),
      // l.instagram.com, www.google.com and m.facebook.com are the same sites as their bare names.
      referrers: (await group("regexp_replace(lower(referrer_host), '^(l|lm|m|mobile|www)\\.', '')", "AND referrer_host IS NOT NULL")).map(r => ({ host: r.key as string, clicks: r.clicks })),
    };
  }

  return { summary, sources, timeline, heatmap, products, devices, pages, audience };
}
