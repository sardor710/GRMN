"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { cn } from "@/lib/utils";
import { Card, Failure, Loading, Muted, RangePicker, RequestFailed, getJSON, useFailureText, useRange } from "../_components/shared";

// Owner 2026-11-25: Admin ▸ Campaign links. Build a tagged store link for a post, story, reels, bio or ad,
// copy it, and see its clicks. Each platform's total in Admin ▸ Traffic is the sum of its campaigns.

interface LinkRow { id: string; platform: string; medium: string; campaign: string; targetPath: string; label: string | null; url: string; clicks: number; createdAt: string }
const PLATFORMS = ["Instagram", "Facebook", "Telegram", "Google", "Yandex", "TikTok", "WhatsApp"];
const FORMATS = ["story", "post", "reels", "bio", "ad", "message", "other"] as const;
const field = "h-10 w-full border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none";

/** A pasted store URL becomes its path; a path stays as it is. */
function toPath(value: string): string {
  const text = value.trim();
  if (!/^https?:\/\//i.test(text)) return text.startsWith("/") ? text : `/${text}`;
  try { const url = new URL(text); return url.host === window.location.host ? url.pathname + url.search : text; } catch { return text; }
}
async function post<T>(body: unknown): Promise<T> {
  const response = await fetch("/api/admin/traffic", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => null) as { error?: { message?: string } } | null;
  // A 400 is worded by the screen (checkFields); other failures keep the server's message.
  if (!response.ok) throw new RequestFailed(response.status === 400 ? "" : data?.error?.message ?? "", response.status);
  return data as T;
}

function CopyButton({ text }: { text: string }) {
  const t = useTranslations("traffic.links");
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} className="g-btn g-btn--sm g-btn--black shrink-0">
      {done ? t("copied") : t("copy")}
    </button>
  );
}

export function LinkBuilder() {
  const t = useTranslations("traffic.links");
  const tt = useTranslations("traffic");
  const fmt = useAdminFormat();
  const failureText = useFailureText();
  const errorText = (reason: unknown) => reason instanceof RequestFailed && reason.status === 400 ? t("checkFields") : failureText(reason);
  const range = useRange();
  const [platform, setPlatform] = useState("Instagram");
  const [other, setOther] = useState("");
  const [medium, setMedium] = useState("story");
  const [campaign, setCampaign] = useState("");
  const [target, setTarget] = useState("/");
  const [created, setCreated] = useState<LinkRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<{ state: "loading" } | { state: "error"; message: string } | { state: "ready"; rows: LinkRow[] }>({ state: "loading" });

  const reload = useCallback(() => getJSON<{ links: LinkRow[] }>(`view=links&from=${range.from}&to=${range.to}`)
    .then(data => setLinks({ state: "ready", rows: data.links }), (e: unknown) => setLinks({ state: "error", message: failureText(e) })),
    // failureText is worded at failure time; only the range decides when to reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range.from, range.to]);
  useEffect(() => { void reload(); }, [reload]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(null);
    try {
      const row = await post<LinkRow>({ action: "create_link", platform: platform === "other" ? other : platform, medium, campaign, targetPath: toPath(target) });
      setCreated(row); setCampaign(""); await reload();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function archive(row: LinkRow) {
    if (!window.confirm(t("confirmRemove", { campaign: row.campaign }))) return;
    try { await post({ action: "archive_link", id: row.id }); if (created?.id === row.id) setCreated(null); await reload(); } catch (e) { setError(errorText(e)); }
  }

  const byPlatform = links.state === "ready" ? Object.entries(links.rows.reduce<Record<string, number>>((sum, row) => ({ ...sum, [row.platform]: (sum[row.platform] ?? 0) + row.clicks }), {})).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="g-heading g-h2 text-black">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("intro")}</p>
        </div>
        <Link href="/admin/traffic" className="g-btn g-btn--sm g-btn--secondary">{tt("title")}</Link>
      </div>

      <Card title={t("newLink")}>
        <form onSubmit={submit} className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm font-bold">{t("platform")}
            <select value={platform} onChange={e => setPlatform(e.target.value)} className={cn(field, "mt-1 font-normal")}>
              {PLATFORMS.map(p => <option key={p} value={p}>{p}</option>)}<option value="other">{t("otherPlatform")}</option>
            </select>
            {platform === "other" && <input required aria-label={t("platformName")} value={other} maxLength={40} onChange={e => setOther(e.target.value)} placeholder={t("platformPlaceholder")} className={cn(field, "mt-2 font-normal")} />}
          </label>
          <label className="text-sm font-bold">{t("format")}
            <select value={medium} onChange={e => setMedium(e.target.value)} className={cn(field, "mt-1 font-normal")}>
              {FORMATS.map(value => <option key={value} value={value}>{t(`formats.${value}`)}</option>)}
            </select>
          </label>
          <label className="text-sm font-bold">{t("campaignName")}
            <input required value={campaign} maxLength={60} onChange={e => setCampaign(e.target.value)} placeholder={t("campaignPlaceholder")} className={cn(field, "mt-1 font-normal")} />
          </label>
          <label className="text-sm font-bold">{t("storePage")}
            <input required value={target} maxLength={512} onChange={e => setTarget(e.target.value)} placeholder={t("storePagePlaceholder")} className={cn(field, "mt-1 font-normal")} />
          </label>
          <div className="flex items-center gap-3 md:col-span-2 lg:col-span-4">
            <button type="submit" disabled={busy} className="g-btn g-btn--black">{busy ? t("creating") : t("create")}</button>
            {error && <Failure message={error} />}
          </div>
        </form>
        {created && (
          <div data-created-link className="mt-4 flex flex-wrap items-center gap-3 border border-garmin-control bg-[#fafafa] p-3">
            <code className="min-w-0 flex-1 break-all text-sm">{created.url}</code>
            <CopyButton text={created.url} />
          </div>
        )}
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-bold">{t("metaTitle")}</summary>
          <p className="mt-2 text-muted-foreground">{t.rich("metaHelp", { b: chunks => <b>{chunks}</b> })}</p>
          {["utm_source=instagram&utm_medium=ad&utm_campaign={{campaign.name}}", "utm_source=facebook&utm_medium=ad&utm_campaign={{campaign.name}}"].map(line => (
            <div key={line} className="mt-2 flex items-center gap-3"><code className="min-w-0 flex-1 break-all bg-[#f4f4f4] p-2">{line}</code><CopyButton text={line} /></div>
          ))}
        </details>
      </Card>

      <RangePicker {...range} />
      <Card title={t("saved")}>
        {links.state === "loading" ? <Loading /> : links.state === "error" ? <Failure message={links.message} /> : links.rows.length === 0 ? <Muted>{t("empty")}</Muted> : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">{t("clicksInRange")} {byPlatform.map(([name, clicks]) => <span key={name} data-platform-total={name} className="mr-3"><b className="text-black">{name}</b> {fmt.number(clicks)}</span>)}</p>
            <table className="w-full min-w-[640px] text-sm tabular-nums">
              <thead><tr className="border-b border-garmin-rule text-left"><th className="py-2 font-medium">{t("platform")}</th><th className="py-2 font-medium">{t("format")}</th><th className="py-2 font-medium">{t("campaign")}</th><th className="py-2 font-medium">{t("page")}</th><th className="py-2 text-right font-medium">{tt("columns.clicks")}</th><th className="py-2"><span className="sr-only">{t("actions")}</span></th></tr></thead>
              <tbody>
                {links.rows.map(row => (
                  <tr key={row.id} data-link={row.campaign} className="border-b border-garmin-rule last:border-0">
                    <td className="py-2">{row.platform}</td><td className="py-2">{(FORMATS as readonly string[]).includes(row.medium) ? t(`formats.${row.medium}`) : row.medium}</td><td className="py-2 font-bold">{row.campaign}</td>
                    <td className="max-w-[16rem] truncate py-2" title={row.targetPath}>{row.targetPath}</td>
                    <td className="py-2 text-right font-bold">{fmt.number(row.clicks)}</td>
                    <td className="py-2 text-right"><span className="inline-flex items-center gap-2"><CopyButton text={row.url} />
                      <button type="button" aria-label={t("remove", { campaign: row.campaign })} onClick={() => void archive(row)} className="p-1.5 hover:bg-[#f4f4f4]"><Trash2 aria-hidden className="h-4 w-4" /></button></span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Card>
    </div>
  );
}
