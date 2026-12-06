"use client";

import { useCallback, useEffect, useState } from "react";
import { Archive, Edit, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { AdminModal } from "@/components/admin/AdminModal";
import { Button, Select } from "@/components/admin/ui";
import { TargetPicker } from "@/components/admin/discounts/TargetPicker";
import { TargetSummary } from "@/components/admin/discounts/TargetSummary";
import { EMPTY_TARGET, dateInput, responseError, todayInput, type TargetValue } from "@/components/admin/discounts/targets-client";

// Admin ▸ Discounts ▸ Automatic discounts (owner 2026-11-27, plan T7.3, D2): campaigns lower the price on the product
// page and at checkout while active; each order records the campaign code, so the Report can compare them. One campaign
// per item (the largest in tenge wins); campaigns never stack. Archive instead of delete (commerce history).

interface Campaign {
  id: string; version: number; name: string; code: string; type: "percentage" | "fixed"; value: number;
  scope: "all" | "categories" | "products"; categoryIds: string[]; productIds: string[]; variantIds: string[];
  startDate?: string; expiresAt?: string; status: "active" | "disabled" | "expired"; usageCount: number; createdAt: string;
}
interface CampaignForm {
  name: string; code: string; type: "percentage" | "fixed"; value: string; target: TargetValue;
  startDate: string; expiresAt: string; status: "active" | "disabled" | "expired";
}

const inputClass = "h-10 w-full border border-[#d9d9d9] bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none";
const labelClass = "mb-1 block text-xs font-semibold text-neutral-700";
const emptyForm = (): CampaignForm => ({ name: "", code: "", type: "percentage", value: "5", target: EMPTY_TARGET, startDate: todayInput(), expiresAt: "", status: "active" });
const statusClass: Record<Campaign["status"], string> = {
  active: "bg-garmin-badge-lime/25 text-black border border-garmin-badge-lime",
  expired: "bg-neutral-100 text-neutral-600 border border-[#d9d9d9]",
  disabled: "bg-white text-garmin-error border border-garmin-error",
};

export function CampaignsPanel() {
  const t = useTranslations("discounts.campaigns");
  const tRoot = useTranslations("discounts");
  const tc = useTranslations("common");
  const format = useAdminFormat();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CampaignForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/discounts/campaigns");
      // An empty message means "unavailable", shown in the admin language below.
      if (!response.ok) throw new Error(await responseError(response, "", ""));
      setCampaigns(((await response.json()) as { campaigns?: Campaign[] }).campaigns ?? []);
      setError(null);
    } catch (failure) { setError(failure instanceof Error ? failure.message : ""); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const setTarget = useCallback((target: TargetValue) => setForm(prev => ({ ...prev, target })), []);
  const openNew = () => { setEditing(null); setForm(emptyForm()); setFormError(null); setOpen(true); };
  const openEdit = (campaign: Campaign) => {
    setEditing(campaign);
    setForm({
      name: campaign.name, code: campaign.code, type: campaign.type, value: String(campaign.value),
      target: { scope: campaign.scope, categoryIds: campaign.categoryIds, productIds: campaign.productIds, variantIds: campaign.variantIds },
      startDate: dateInput(campaign.startDate), expiresAt: dateInput(campaign.expiresAt), status: campaign.status,
    });
    setFormError(null); setOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true); setFormError(null);
    const { target } = form;
    const body = {
      ...(editing ? { id: editing.id, version: editing.version } : {}),
      name: form.name.trim(), code: form.code.trim(), type: form.type, value: form.value.trim(),
      scope: target.scope,
      categoryIds: target.scope === "categories" ? target.categoryIds : [],
      productIds: target.scope === "products" ? target.productIds : [],
      variantIds: target.scope === "products" ? target.variantIds : [],
      ...(form.startDate ? { startDate: new Date(`${form.startDate}T00:00:00`).toISOString() } : {}),
      ...(form.expiresAt ? { expiresAt: new Date(`${form.expiresAt}T23:59:59`).toISOString() } : {}),
      status: form.status,
    };
    try {
      const response = await fetch("/api/admin/discounts/campaigns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await responseError(response, t("errors.saveFailed"), tRoot("errors.conflict")));
      setOpen(false);
      await load();
    } catch (failure) { setFormError(failure instanceof Error ? failure.message : t("errors.saveFailed")); }
    finally { setSaving(false); }
  };

  const archive = async (campaign: Campaign) => {
    if (!confirm(t("confirmArchive", { code: campaign.code }))) return;
    try {
      const response = await fetch(`/api/admin/discounts/campaigns?id=${encodeURIComponent(campaign.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await responseError(response, t("errors.archiveFailed"), tRoot("errors.conflict")));
      await load();
    } catch (failure) { setError(failure instanceof Error ? failure.message : t("errors.archiveFailed")); }
  };

  const value = (campaign: Campaign) => campaign.type === "percentage" ? t("percentOff", { value: format.number(campaign.value, { maximumFractionDigits: 2 }) }) : t("amountOffPerUnit", { amount: format.kzt(campaign.value) });
  const date = (iso: string | undefined, empty: string) => iso ? format.date(iso) : empty;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t("intro")}
        </p>
        <Button variant="primary" size="md" type="button" onClick={openNew}><Plus aria-hidden="true" className="h-4 w-4" />{t("new")}</Button>
      </div>
      {error !== null && <div role="alert" className="border border-garmin-error bg-white p-4 text-sm text-garmin-error">{error || t("errors.unavailable")}<button type="button" className="ml-3 underline" onClick={() => { setError(null); void load(); }}>{tRoot("reload")}</button></div>}
      <div className="overflow-x-auto border border-[#d9d9d9] bg-white">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[#d9d9d9] bg-muted text-xs font-bold uppercase tracking-[-0.2px] text-black [&>th]:px-4 [&>th]:py-3.5 [&>th]:font-semibold">
              <th>{t("columns.name")}</th><th>{t("columns.code")}</th><th>{t("columns.discount")}</th><th>{t("columns.appliesTo")}</th><th>{t("columns.dates")}</th><th>{t("columns.status")}</th><th className="text-right">{t("columns.orders")}</th><th className="text-right">{t("columns.actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#d9d9d9] text-black">
            {loading && !campaigns.length ? (
              <tr><td colSpan={8} className="py-12 text-center text-muted-foreground">{t("loading")}</td></tr>
            ) : !campaigns.length ? (
              <tr><td colSpan={8} className="py-12 text-center text-muted-foreground">{t("empty")}</td></tr>
            ) : campaigns.map(campaign => (
              <tr key={campaign.id} data-campaign-code={campaign.code} className="hover:bg-neutral-50/80 [&>td]:px-4 [&>td]:py-3.5">
                <td className="font-semibold">{campaign.name}</td>
                <td><span className="border border-[#d9d9d9] bg-neutral-100 px-2.5 py-1 text-xs font-semibold tabular-nums">{campaign.code}</span></td>
                <td className="whitespace-nowrap font-semibold">{value(campaign)}</td>
                <td className="max-w-xs"><TargetSummary value={{ scope: campaign.scope, categoryIds: campaign.categoryIds, productIds: campaign.productIds, variantIds: campaign.variantIds }} /></td>
                <td className="whitespace-nowrap text-xs text-neutral-600">
                  <p>{t("start")} <span className="font-medium text-black">{date(campaign.startDate, t("immediately"))}</span></p>
                  <p>{t("end")} <span className="font-medium text-black">{date(campaign.expiresAt, t("noEnd"))}</span></p>
                </td>
                <td><span className={`px-2 py-0.5 text-xs font-semibold ${statusClass[campaign.status]}`}>{t(`status.${campaign.status}`)}</span></td>
                <td className="text-right tabular-nums">{format.number(campaign.usageCount)}</td>
                <td className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <button type="button" onClick={() => openEdit(campaign)} title={t("edit")} aria-label={t("editCode", { code: campaign.code })} className="p-2 text-muted-foreground hover:bg-neutral-100 hover:text-black focus-visible:outline-2 focus-visible:outline-black"><Edit aria-hidden="true" className="h-4 w-4" /></button>
                    <button type="button" onClick={() => void archive(campaign)} title={t("archive")} aria-label={t("archiveCode", { code: campaign.code })} className="p-2 text-muted-foreground hover:text-garmin-error focus-visible:outline-2 focus-visible:outline-black"><Archive aria-hidden="true" className="h-4 w-4" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <AdminModal isOpen={open} onClose={() => setOpen(false)} maxWidth="3xl" title={editing ? t("editTitle", { code: editing.code }) : t("newTitle")}>
        <form id="campaign-form" onSubmit={submit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="campaign-name" className={labelClass}>{t("name")}</label>
              <input id="campaign-name" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder={t("namePlaceholder")} className={inputClass} />
            </div>
            <div>
              <label htmlFor="campaign-code" className={labelClass}>{t("code")} <span className="font-normal text-muted-foreground">{t("codeHint")}</span></label>
              <input id="campaign-code" required pattern="[A-Za-z0-9_\-]{2,64}" value={form.code} onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder={t("codePlaceholder")} className={`${inputClass} font-semibold tabular-nums`} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="campaign-type" className={labelClass}>{t("type")}</label>
              <Select id="campaign-type" value={form.type} onChange={e => setForm({ ...form, type: e.target.value as CampaignForm["type"] })}>
                <option value="percentage">{t("typePercent")}</option>
                <option value="fixed">{t("typeFixed")}</option>
              </Select>
            </div>
            <div>
              <label htmlFor="campaign-value" className={labelClass}>{t(form.type === "percentage" ? "percentOffLabel" : "amountOffLabel")} *</label>
              <input id="campaign-value" type="number" required min="0.01" max={form.type === "percentage" ? "100" : undefined} step="0.01" value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label htmlFor="campaign-status" className={labelClass}>{t("statusLabel")}</label>
              <Select id="campaign-status" value={form.status} onChange={e => setForm({ ...form, status: e.target.value as CampaignForm["status"] })}>
                <option value="active">{t("status.active")}</option>
                <option value="disabled">{t("status.disabled")}</option>
                <option value="expired">{t("status.expired")}</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="campaign-start" className={labelClass}>{t("startDate")}</label>
              <input id="campaign-start" type="date" value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label htmlFor="campaign-end" className={labelClass}>{t("endDate")} <span className="font-normal text-muted-foreground">{t("endDateHint")}</span></label>
              <input id="campaign-end" type="date" value={form.expiresAt} onChange={e => setForm({ ...form, expiresAt: e.target.value })} className={inputClass} />
            </div>
          </div>
          <TargetPicker value={form.target} onChange={setTarget} />
          {formError && <p role="alert" className="border border-garmin-error p-3 text-sm text-garmin-error">{formError}</p>}
          <div className="flex justify-end gap-3 border-t border-neutral-200 pt-4">
            <Button variant="outline" size="md" type="button" onClick={() => setOpen(false)}>{tc("actions.cancel")}</Button>
            <Button variant="primary" size="md" type="submit" loading={saving}>{t("save")}</Button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
