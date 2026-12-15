"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { ClientActivitySummaryDTO, ClientPagesDTO } from "@/server/traffic/client-activity";
import { Card, Failure, LOADING, Loading, Muted, RangePicker, Section, ZONE, useRange, type Loadable } from "@/app/admin/traffic/_components/shared";

// Owner 2026-12-15: per client, for the chosen days: sign-ins, pages opened (product pages counted apart) and last
// activity. USER = everything done without a signed-in client; a visit that signs in part-way is split at that moment.
const USER = "user";
const count = (n: number) => n.toLocaleString("en-US");
/** A product's name, else the page path without its language prefix. */
const pageLabel = (path: string, productName: string | null) => productName ?? ((path.replace(/^\/(?:en|ru|kk)(?=\/|$)/, "") || "/") === "/" ? "Home page" : path.replace(/^\/(?:en|ru|kk)(?=\/|$)/, ""));
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: ZONE, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

function useJSON<T>(query: string | null): Loadable<T> {
  const [state, setState] = useState<{ query: string; value: Loadable<T> }>({ query: "", value: LOADING });
  useEffect(() => {
    if (query === null) return;
    let current = true;
    fetch(`/api/admin/client-activity?${query}`, { cache: "no-store" }).then(async response => {
      const body = await response.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
      if (!response.ok || !body) throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
      if (current) setState({ query, value: { state: "ready", data: body } });
    }).catch((error: Error) => { if (current) setState({ query, value: { state: "error", message: error.message } }); });
    return () => { current = false; };
  }, [query]);
  return state.query === query ? state.value : LOADING;
}

export function ClientActivityScreen() {
  const range = useRange();
  const [selected, setSelected] = useState<string | null>(null);
  const dates = `from=${range.from}&to=${range.to}`;
  const summary = useJSON<ClientActivitySummaryDTO>(`view=summary&${dates}`);
  const detail = useJSON<ClientPagesDTO>(selected ? `view=pages&${dates}&client=${selected}` : null);
  const data = summary.state === "ready" ? summary.data : null;
  const selectedName = selected === USER ? "USER (not signed in)" : data?.clients.find(c => c.userId === selected)?.name ?? "Client";
  const pick = (id: string) => setSelected(selected === id ? null : id);
  const rowClass = (id: string) => cn("cursor-pointer border-b border-garmin-rule align-top hover:bg-neutral-50", selected === id && "bg-neutral-100");
  const key = (id: string) => (event: React.KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(id); } };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/admin/clients" className="text-sm underline">← Clients</Link>
          <h1 className="g-heading g-h2 mt-2 text-black">Client activity</h1>
          <p className="mt-2 text-sm text-neutral-600">How often each client signed in and which pages they opened while signed in. Visitors who were not signed in are grouped as USER.</p>
        </div>
        <RangePicker compact {...range} setFrom={value => { range.setFrom(value); setSelected(null); }} setTo={value => { range.setTo(value); setSelected(null); }} />
      </header>

      <Card title="Clients">
        <Section value={summary} empty={() => false} emptyText="">
          {d => (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead><tr className="border-b border-garmin-rule text-xs uppercase tracking-[0.64px] text-neutral-600">
                  <th className="py-2 pr-4 font-medium">Client</th><th className="py-2 pr-4 text-right font-medium">Logins</th><th className="py-2 pr-4 text-right font-medium">Pages opened</th>
                  <th className="py-2 pr-4 text-right font-medium">Product pages</th><th className="py-2 font-medium">Last seen</th>
                </tr></thead>
                <tbody>
                  {d.clients.map(c => (
                    <tr key={c.userId} tabIndex={0} aria-selected={selected === c.userId} onClick={() => pick(c.userId)} onKeyDown={key(c.userId)} className={rowClass(c.userId)}>
                      <td className="py-2.5 pr-4"><span className="font-medium">{c.name}</span><br /><span className="text-neutral-600">{c.email}</span></td>
                      <td className="py-2.5 pr-4 text-right tabular-nums">{count(c.logins)}</td>
                      <td className="py-2.5 pr-4 text-right tabular-nums">{count(c.pageViews)}</td>
                      <td className="py-2.5 pr-4 text-right tabular-nums">{count(c.productViews)}</td>
                      <td className="whitespace-nowrap py-2.5 tabular-nums">{c.lastSeenAt ? when(c.lastSeenAt) : "—"}</td>
                    </tr>
                  ))}
                  {d.clients.length === 0 && <tr><td colSpan={5} className="py-4"><Muted>No signed-in client activity in this period.</Muted></td></tr>}
                  <tr tabIndex={0} aria-selected={selected === USER} onClick={() => pick(USER)} onKeyDown={key(USER)} className={cn(rowClass(USER), "border-t-2 border-t-black")}>
                    <td className="py-2.5 pr-4"><span className="font-bold">USER</span><br /><span className="text-neutral-600">Not signed in · {count(d.anonymous.visitors)} {d.anonymous.visitors === 1 ? "visitor" : "visitors"} · {count(d.anonymous.visits)} {d.anonymous.visits === 1 ? "visit" : "visits"}</span></td>
                    <td className="py-2.5 pr-4 text-right text-neutral-600">—</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{count(d.anonymous.pageViews)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{count(d.anonymous.productViews)}</td>
                    <td className="py-2.5 text-neutral-600">—</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </Card>

      {selected && (
        <Card title={`Pages opened — ${selectedName}`} action={<button type="button" className="g-btn g-btn--sm g-btn--secondary" onClick={() => setSelected(null)}>Close</button>}>
          {detail.state === "loading" && <Loading />}
          {detail.state === "error" && <Failure message={detail.message} />}
          {detail.state === "ready" && (detail.data.pages.length === 0 ? <Muted>No pages opened in this period.</Muted> : (
            <>
              <ul className="divide-y divide-garmin-rule text-sm">
                {detail.data.pages.map((page, index) => (
                  <li key={`${page.at}-${index}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2">
                    <span className="w-32 shrink-0 tabular-nums text-neutral-600">{when(page.at)}</span>
                    <a href={page.path} target="_blank" rel="noopener noreferrer" className="min-w-0 break-all underline">{pageLabel(page.path, page.productName)}</a>
                    {page.productName && <span className="border border-black px-1.5 py-0.5 text-xs font-medium">Product</span>}
                    <span className="min-w-0 break-all text-xs text-neutral-500">{page.path}</span>
                  </li>
                ))}
              </ul>
              {detail.data.truncated && <p className="mt-3 text-sm text-neutral-600">Showing the latest 500 pages. Narrow the date range to see earlier ones.</p>}
            </>
          ))}
        </Card>
      )}
    </div>
  );
}
