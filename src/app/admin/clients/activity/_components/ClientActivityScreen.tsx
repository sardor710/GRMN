"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { cn } from "@/lib/utils";
import type { ClientActivitySummaryDTO, ClientPagesDTO } from "@/server/traffic/client-activity";
import { Card, Failure, LOADING, Loading, Muted, RangePicker, RequestFailed, Section, useFailureText, useRange, type Loadable } from "@/app/admin/traffic/_components/shared";

// Owner 2026-12-15: per client, for the chosen days: sign-ins, pages opened (product pages counted apart) and last
// activity. USER = everything done without a signed-in client; a visit that signs in part-way is split at that moment.
const USER = "user";
/** A product's name, else the page path without its language prefix (the home page gets `home`). */
const pageLabel = (path: string, productName: string | null, home: string) => productName ?? ((path.replace(/^\/(?:en|ru|kk)(?=\/|$)/, "") || "/") === "/" ? home : path.replace(/^\/(?:en|ru|kk)(?=\/|$)/, ""));

type Settled<T> = { state: "loading" } | { state: "error"; reason: unknown } | { state: "ready"; data: T };

function useJSON<T>(query: string | null): Loadable<T> {
  const failureText = useFailureText();
  const [state, setState] = useState<{ query: string; value: Settled<T> }>({ query: "", value: LOADING });
  useEffect(() => {
    if (query === null) return;
    let current = true;
    fetch(`/api/admin/client-activity?${query}`, { cache: "no-store" }).then(async response => {
      const body = await response.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
      if (!response.ok || !body) throw new RequestFailed(body?.error?.message ?? "", response.status);
      if (current) setState({ query, value: { state: "ready", data: body } });
    }).catch((reason: unknown) => { if (current) setState({ query, value: { state: "error", reason } }); });
    return () => { current = false; };
  }, [query]);
  if (state.query !== query) return LOADING;
  return state.value.state === "error" ? { state: "error", message: failureText(state.value.reason) } : state.value;
}

export function ClientActivityScreen() {
  const t = useTranslations("clients");
  const fmt = useAdminFormat();
  const count = (n: number) => fmt.number(n);
  const when = (iso: string) => fmt.dateTime(iso);
  const range = useRange();
  const [selected, setSelected] = useState<string | null>(null);
  const dates = `from=${range.from}&to=${range.to}`;
  const summary = useJSON<ClientActivitySummaryDTO>(`view=summary&${dates}`);
  const detail = useJSON<ClientPagesDTO>(selected ? `view=pages&${dates}&client=${selected}` : null);
  const data = summary.state === "ready" ? summary.data : null;
  const selectedName = selected === USER ? t("activity.anonymousFull") : data?.clients.find(c => c.userId === selected)?.name ?? t("activity.clientFallback");
  const pick = (id: string) => setSelected(selected === id ? null : id);
  const rowClass = (id: string) => cn("cursor-pointer border-b border-garmin-rule align-top hover:bg-neutral-50", selected === id && "bg-neutral-100");
  const key = (id: string) => (event: React.KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(id); } };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/admin/clients" className="text-sm underline">{t("activity.back")}</Link>
          <h1 className="g-heading g-h2 mt-2 text-black">{t("activity.title")}</h1>
          <p className="mt-2 text-sm text-neutral-600">{t("activity.intro")}</p>
        </div>
        <RangePicker compact {...range} setFrom={value => { range.setFrom(value); setSelected(null); }} setTo={value => { range.setTo(value); setSelected(null); }} />
      </header>

      <Card title={t("activity.clientsCard")}>
        <Section value={summary} empty={() => false} emptyText="">
          {d => (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead><tr className="border-b border-garmin-rule text-xs uppercase tracking-[0.64px] text-neutral-600">
                  <th className="py-2 pr-4 font-medium">{t("activity.cols.client")}</th><th className="py-2 pr-4 text-right font-medium">{t("activity.cols.logins")}</th><th className="py-2 pr-4 text-right font-medium">{t("activity.cols.pages")}</th>
                  <th className="py-2 pr-4 text-right font-medium">{t("activity.cols.products")}</th><th className="py-2 font-medium">{t("activity.cols.lastSeen")}</th>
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
                  {d.clients.length === 0 && <tr><td colSpan={5} className="py-4"><Muted>{t("activity.empty")}</Muted></td></tr>}
                  <tr tabIndex={0} aria-selected={selected === USER} onClick={() => pick(USER)} onKeyDown={key(USER)} className={cn(rowClass(USER), "border-t-2 border-t-black")}>
                    <td className="py-2.5 pr-4"><span className="font-bold">{t("activity.anonymousName")}</span><br /><span className="text-neutral-600">{t("activity.notSignedIn", { visitors: d.anonymous.visitors, visits: d.anonymous.visits })}</span></td>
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
        <Card title={t("activity.pagesTitle", { name: selectedName })} action={<button type="button" className="g-btn g-btn--sm g-btn--secondary" onClick={() => setSelected(null)}>{t("activity.close")}</button>}>
          {detail.state === "loading" && <Loading />}
          {detail.state === "error" && <Failure message={detail.message} />}
          {detail.state === "ready" && (detail.data.pages.length === 0 ? <Muted>{t("activity.noPages")}</Muted> : (
            <>
              <ul className="divide-y divide-garmin-rule text-sm">
                {detail.data.pages.map((page, index) => (
                  <li key={`${page.at}-${index}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2">
                    <span className="w-32 shrink-0 tabular-nums text-neutral-600">{when(page.at)}</span>
                    <a href={page.path} target="_blank" rel="noopener noreferrer" className="min-w-0 break-all underline">{pageLabel(page.path, page.productName, t("activity.home"))}</a>
                    {page.productName && <span className="border border-black px-1.5 py-0.5 text-xs font-medium">{t("activity.product")}</span>}
                    <span className="min-w-0 break-all text-xs text-neutral-500">{page.path}</span>
                  </li>
                ))}
              </ul>
              {detail.data.truncated && <p className="mt-3 text-sm text-neutral-600">{t("activity.truncated", { count: 500 })}</p>}
            </>
          ))}
        </Card>
      )}
    </div>
  );
}
