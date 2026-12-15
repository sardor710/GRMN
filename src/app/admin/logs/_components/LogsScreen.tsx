"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { LoginLogPageDTO } from "@/server/logs/login-log-reports";
import { Card, LOADING, RangePicker, Section, ZONE, useRange, type Loadable } from "@/app/admin/traffic/_components/shared";

const count = (n: number) => n.toLocaleString("en-US");
// Owner 2026-12-15: Admin ▸ Logs (super admin only). Time is shown in the store time zone (Asia/Almaty).
const selectClass = "h-10 border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none";
const time = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: ZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** A short browser label from a raw user agent; the full string stays in the tooltip. */
function browser(userAgent: string | null): string {
  if (!userAgent) return "—";
  const family = /Edg\//.test(userAgent) ? "Edge" : /OPR\//.test(userAgent) ? "Opera" : /Firefox\//.test(userAgent) ? "Firefox" : /Chrome\//.test(userAgent) ? "Chrome" : /Safari\//.test(userAgent) ? "Safari" : "Other";
  const os = /Windows/.test(userAgent) ? "Windows" : /Android/.test(userAgent) ? "Android" : /iPhone|iPad/.test(userAgent) ? "iOS" : /Mac OS X/.test(userAgent) ? "macOS" : /Linux/.test(userAgent) ? "Linux" : "";
  return os ? `${family} · ${os}` : family;
}

export function LogsScreen() {
  const range = useRange();
  const [account, setAccount] = useState(""), [outcome, setOutcome] = useState(""), [page, setPage] = useState(1);
  const [result, setResult] = useState<{ query: string; value: Loadable<LoginLogPageDTO> }>({ query: "", value: LOADING });
  const query = new URLSearchParams({ from: range.from, to: range.to, ...(account && { account }), ...(outcome && { outcome }), ...(page > 1 && { page: String(page) }) }).toString();
  useEffect(() => {
    let current = true;
    fetch(`/api/admin/logs?${query}`, { cache: "no-store" }).then(async response => {
      const body = await response.json().catch(() => null) as (LoginLogPageDTO & { error?: { message?: string } }) | null;
      if (!response.ok || !body) throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
      if (current) setResult({ query, value: { state: "ready", data: body } });
    }).catch((error: Error) => { if (current) setResult({ query, value: { state: "error", message: error.message } }); });
    return () => { current = false; };
  }, [query]);
  const value = result.query === query ? result.value : LOADING;
  const data = value.state === "ready" ? value.data : null;
  const resetPage = <T,>(set: (next: T) => void) => (next: T) => { set(next); setPage(1); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="g-heading g-h2 text-black">Logs</h1>
          <p className="mt-2 text-sm text-neutral-600">Staff sign-ins and failed attempts, with the IP address each came from. Visible to super admins only.</p>
        </div>
        <RangePicker compact {...range} setFrom={resetPage(range.setFrom)} setTo={resetPage(range.setTo)} />
      </header>

      <div className="flex flex-wrap gap-3" role="group" aria-label="Filters">
        <label className="flex items-center gap-2 text-sm font-bold">Account
          <select aria-label="Account" value={account} onChange={event => { setAccount(event.target.value); setPage(1); }} className={selectClass}>
            <option value="">All staff</option>
            {data?.accounts.map(item => <option key={item.id} value={item.id}>{item.name} ({item.email})</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm font-bold">Outcome
          <select aria-label="Outcome" value={outcome} onChange={event => { setOutcome(event.target.value); setPage(1); }} className={selectClass}>
            <option value="">All</option><option value="success">Signed in</option><option value="failure">Failed</option>
          </select>
        </label>
      </div>

      <Card title={data ? `${count(data.total)} ${data.total === 1 ? "sign-in" : "sign-ins"}` : "Sign-ins"}>
        <Section value={value} empty={d => d.rows.length === 0} emptyText="No sign-ins in this period. Sign-ins are recorded from the day this log was introduced.">
          {d => (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[56rem] text-left text-sm">
                <thead><tr className="border-b border-garmin-rule text-xs uppercase tracking-[0.64px] text-neutral-600">
                  <th className="py-2 pr-4 font-medium">Time</th><th className="py-2 pr-4 font-medium">Staff member</th><th className="py-2 pr-4 font-medium">Role</th>
                  <th className="py-2 pr-4 font-medium">IP address</th><th className="py-2 pr-4 font-medium">Browser</th><th className="py-2 font-medium">Result</th>
                </tr></thead>
                <tbody>
                  {d.rows.map(row => (
                    <tr key={row.id} className="border-b border-garmin-rule align-top">
                      <td className="whitespace-nowrap py-2.5 pr-4 tabular-nums">{time(row.occurredAt)}</td>
                      <td className="py-2.5 pr-4">{row.name ? <><span className="font-medium">{row.name}</span><br /><span className="text-neutral-600">{row.email}</span></> : <><span className="font-medium">Unknown account</span><br /><span className="break-all text-neutral-600">{row.email ?? "no email given"}</span></>}</td>
                      <td className="py-2.5 pr-4">{row.roles.length ? row.roles.join(", ").replace(/_/g, " ") : "—"}</td>
                      <td className="whitespace-nowrap py-2.5 pr-4 tabular-nums">{row.ip ?? "unknown"}</td>
                      <td className="py-2.5 pr-4" title={row.userAgent ?? undefined}>{browser(row.userAgent)}</td>
                      <td className="py-2.5"><span className={cn("inline-block border px-2 py-0.5 text-xs font-medium", row.outcome === "success" ? "border-black text-black" : "border-garmin-error text-garmin-error")}>{row.outcome === "success" ? "Signed in" : "Failed"}</span>{row.failureReason && <span className="ml-2 text-xs text-neutral-600">{row.failureReason.toLowerCase().replace(/_/g, " ")}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
        {data && data.total > data.pageSize && (
          <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
            <button type="button" className="g-btn g-btn--sm g-btn--secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="tabular-nums">Page {page} of {pages}</span>
            <button type="button" className="g-btn g-btn--sm g-btn--secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </nav>
        )}
      </Card>
    </div>
  );
}
