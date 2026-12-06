"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import {
  Search,
  Copy,
  Check,
  Trash2,
  Edit,
} from "lucide-react";
import type {
  Discount,
  DiscountType,
  DiscountStatus,
} from "@/lib/cms/types";
import { AdminModal } from "@/components/admin/AdminModal";
import { Button, Select } from "@/components/admin/ui";
import { TargetPicker } from "@/components/admin/discounts/TargetPicker";
import { TargetSummary } from "@/components/admin/discounts/TargetSummary";
import { CustomerPicker, type CustomerPickerValue } from "@/components/admin/discounts/CustomerPicker";
import type { CustomerOption, TargetValue } from "@/components/admin/discounts/targets-client";
import { CampaignsPanel } from "./CampaignsPanel";
import { CampaignReport } from "./CampaignReport";

// Owner 2026-11-27 (plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md T7.3): three tabs. Promo codes
// (checkout only) target the catalogue, categories or products/SKUs, may be limited to chosen customers or groups,
// and "Can be combined with other discounts" is the stackable flag. Automatic discounts and the Report have their own
// panels. On PostgreSQL the list rows carry the 0034 fields; legacy rows do not, so every new field is optional.
type PromoRecord = Omit<Discount, "applyType"> & {
  applyType: "all" | "categories" | "products" | "skus";
  version?: number;
  productIds?: string[];
  variantIds?: string[];
  customerIds?: string[];
  groupIds?: string[];
  customers?: CustomerOption[];
  groups?: { id: string; name: string }[];
};
type Tab = "codes" | "campaigns" | "report";
// Tab labels: discounts.tabs.<id>.
const TABS: Tab[] = ["codes", "campaigns", "report"];

export default function AdminDiscountsPage() {
  const t = useTranslations("discounts");
  const tc = useTranslations("common");
  const format = useAdminFormat();
  const [actionError,setActionError]=useState<string|null>(null);
  const [discounts, setDiscounts] = useState<PromoRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState<PromoRecord | null>(null);
  const [backend, setBackend] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("codes");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    code: "",
    description: "",
    type: "percentage" as DiscountType,
    value: 20,
    minSpend: 150,
    usageLimit: 500,
    perCustomerLimit: 1,
    target: { scope: "all", categoryIds: [], productIds: [], variantIds: [] } as TargetValue,
    restricted: false,
    customerIds: [] as string[],
    customers: [] as CustomerOption[],
    groupIds: [] as string[],
    startDate: new Date().toISOString().split("T")[0],
    expiresAt: "2026-12-31",
    isStackable: false,
    status: "active" as DiscountStatus,
  });

  // Task 5b.1 fix 1: tenge only when known; unmarked legacy discounts are plain numbers.
  const discountCurrency = (disc: PromoRecord) => (backend === "postgres" ? "KZT" : disc.currency);

  const fetchData = async () => {
    try {
      setLoading(true);
      const discRes = await fetch("/api/admin/discounts");
      if(!discRes.ok)throw new Error(t("errors.listUnavailable"));
      const discData = await discRes.json();

      if (discData.discounts) setDiscounts(discData.discounts);
      setBackend(typeof discData.backend === "string" ? discData.backend : "legacy");
    } catch (err) {
      setActionError(err instanceof Error?err.message:t("errors.unavailable"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleCopy = (id: string, code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleOpenAdd = () => {
    setEditingDiscount(null);
    setFormData({
      code: "GARMIN" + Math.floor(10 + Math.random() * 90),
      // A starting text staff can overwrite; prefilled in the admin language (it is the code's stored description).
      description: t("form.defaultDescription"),
      type: "percentage",
      value: 15,
      minSpend: 100,
      usageLimit: 250,
      perCustomerLimit: 1,
      target: { scope: "all", categoryIds: [], productIds: [], variantIds: [] },
      restricted: false,
      customerIds: [],
      customers: [],
      groupIds: [],
      startDate: new Date().toISOString().split("T")[0],
      expiresAt: "2026-12-31",
      isStackable: false,
      status: "active",
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (d: PromoRecord) => {
    setEditingDiscount(d);
    const customerIds = d.customerIds ?? [], groupIds = d.groupIds ?? [];
    setFormData({
      code: d.code,
      description: d.description,
      type: d.type,
      value: d.value,
      minSpend: d.minSpend || 0,
      usageLimit: d.usageLimit || 1000,
      perCustomerLimit: d.perCustomerLimit || 1,
      // Codes saved with SKUs only (before 0034) open as Products & SKUs and are saved as such.
      target: d.applyType === "categories"
        ? { scope: "categories", categoryIds: d.targetCategories ?? [], productIds: [], variantIds: [] }
        : d.applyType === "products" || d.applyType === "skus"
          ? { scope: "products", categoryIds: [], productIds: d.productIds ?? [], variantIds: d.variantIds ?? [] }
          : { scope: "all", categoryIds: [], productIds: [], variantIds: [] },
      restricted: customerIds.length + groupIds.length > 0,
      customerIds,
      customers: d.customers ?? [],
      groupIds,
      startDate: d.startDate ? d.startDate.split("T")[0] : new Date().toISOString().split("T")[0],
      expiresAt: d.expiresAt ? d.expiresAt.split("T")[0] : "2026-12-31",
      isStackable: d.isStackable ?? false,
      status: d.status,
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm(t("codes.confirmDelete"))) return;
    try {
      const res = await fetch(`/api/admin/discounts?id=${id}`, { method: "DELETE" });
      if (!res.ok) { setActionError(t("errors.deleteFailed")); return; }
      setDiscounts(discounts.filter((d) => d.id !== id));
    } catch (err) {
      console.error("Failed to delete discount:", err);
    }
  };

  const setTarget = (target: TargetValue) => setFormData((prev) => ({ ...prev, target }));
  const setAudience = (next: CustomerPickerValue) => setFormData((prev) => ({ ...prev, ...next }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { target, restricted } = formData;
    if (restricted && formData.customerIds.length + formData.groupIds.length === 0) {
      setFormError(t("errors.chooseAudience"));
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      // PostgreSQL saves are versioned (the legacy store has no version field). The body lists only fields the
      // server accepts (its schema is strict).
      const version = editingDiscount?.version;
      const payload = {
        ...(editingDiscount ? { id: editingDiscount.id, ...(version ? { version } : {}) } : {}),
        code: formData.code,
        description: formData.description,
        type: formData.type,
        value: formData.value,
        minSpend: formData.minSpend,
        usageLimit: formData.usageLimit,
        perCustomerLimit: formData.perCustomerLimit,
        applyType: target.scope,
        targetCategories: target.scope === "categories" ? target.categoryIds : [],
        productIds: target.scope === "products" ? target.productIds : [],
        variantIds: target.scope === "products" ? target.variantIds : [],
        customerIds: restricted ? formData.customerIds : [],
        groupIds: restricted ? formData.groupIds : [],
        isStackable: formData.isStackable,
        status: formData.status,
        startDate: new Date(formData.startDate).toISOString(),
        expiresAt: new Date(formData.expiresAt + "T23:59:59").toISOString(),
      };

      const res = await fetch("/api/admin/discounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok){const data=await res.json().catch(()=>null) as {error?:{message?:string}|string}|null;const message=typeof data?.error==="string"?data.error:data?.error?.message;throw new Error(message||(res.status===409?t("errors.recordChanged"):t("errors.saveUnavailable")));}
      setIsModalOpen(false);
      fetchData();
    } catch (err) {
      setFormError(err instanceof Error?err.message:t("errors.saveUnavailable"));
    } finally {
      setSaving(false);
    }
  };

  const filteredDiscounts = discounts.filter(
    (d) =>
      d.code.toLowerCase().includes(search.toLowerCase()) ||
      d.description.toLowerCase().includes(search.toLowerCase())
  );

  if(actionError)return <div role="alert" className="border border-garmin-error bg-white p-4 text-garmin-error">{actionError}<button type="button" className="ml-3 underline" onClick={()=>{setActionError(null);fetchData();}}>{t("reload")}</button></div>;
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="g-heading g-h2 text-black">{t("title")}</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {t("intro")}
          </p>
        </div>

        {tab === "codes" && (
          <Button variant="primary" size="md"
            type="button"
            onClick={handleOpenAdd}
          >
            <span>{t("codes.create")}</span>
          </Button>
        )}
      </div>

      <div role="tablist" aria-label={t("tabs.label")} className="flex flex-wrap gap-0 border-b border-[#d9d9d9]">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            id={`discounts-tab-${item}`}
            aria-selected={tab === item}
            aria-controls={`discounts-panel-${item}`}
            onClick={() => setTab(item)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-black ${tab === item ? "border-black text-black" : "border-transparent text-neutral-600 hover:text-black"}`}
          >
            {t(`tabs.${item}`)}
          </button>
        ))}
      </div>

      {tab === "campaigns" && (
        <div role="tabpanel" id="discounts-panel-campaigns" aria-labelledby="discounts-tab-campaigns">
          {backend === "postgres" ? <CampaignsPanel /> : <p className="border border-border bg-white p-4 text-sm text-neutral-700">{t("needsPostgres.campaigns")}</p>}
        </div>
      )}
      {tab === "report" && (
        <div role="tabpanel" id="discounts-panel-report" aria-labelledby="discounts-tab-report">
          {backend === "postgres" ? <CampaignReport /> : <p className="border border-border bg-white p-4 text-sm text-neutral-700">{t("needsPostgres.report")}</p>}
        </div>
      )}

      {tab === "codes" && (
      <div role="tabpanel" id="discounts-panel-codes" aria-labelledby="discounts-tab-codes">
      {/* Discounts Table */}
      <div className="border border-border bg-white rounded-none overflow-hidden">
        <div className="p-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("codes.search")}
              className="h-10 w-full border border-border bg-white pl-9 pr-3 text-sm text-black placeholder-neutral-400 focus:border-black focus:outline-none rounded-none"
            />
          </div>
          <span className="text-xs font-semibold text-muted-foreground">
            {t("codes.activeRules", { count: filteredDiscounts.length })}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-muted text-black text-xs font-bold uppercase tracking-[-0.2px]">
                <th className="py-3.5 px-4 font-semibold">{t("codes.columns.code")}</th>
                <th className="py-3.5 px-4 font-semibold">{t("codes.columns.value")}</th>
                <th className="py-3.5 px-4 font-semibold">{t("codes.columns.scope")}</th>
                <th className="py-3.5 px-4 font-semibold">{t("codes.columns.validity")}</th>
                <th className="py-3.5 px-4 font-semibold">{t("codes.columns.redemptions")}</th>
                <th className="py-3.5 px-4 font-semibold">{t("codes.columns.status")}</th>
                <th className="py-3.5 px-4 font-semibold text-right">{t("codes.columns.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-black">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    {t("codes.loading")}
                  </td>
                </tr>
              ) : filteredDiscounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    {t("codes.empty")}
                  </td>
                </tr>
              ) : (
                filteredDiscounts.map((disc) => (
                  <tr key={disc.id} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-xs font-semibold text-black bg-neutral-100 border border-border px-2.5 py-1 rounded-none">
                          {disc.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(disc.id, disc.code)}
                          className="text-muted-foreground hover:text-black p-1 transition-colors"
                          title={t("codes.copy")}
                        >
                          {copiedId === disc.id ? (
                            <Check className="h-3.5 w-3.5 text-black" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-black text-sm">
                        {disc.type === "percentage" ? t("codes.percentOff", { value: disc.value }) : t("codes.amountOff", { amount: format.amount(disc.value, discountCurrency(disc)) })}
                      </p>
                      <p className="text-xs text-muted-foreground line-clamp-1">{disc.description}</p>
                      {disc.minSpend ? (
                        <p className="text-xs text-muted-foreground mt-0.5">{t("codes.minOrder", { amount: format.amount(disc.minSpend, discountCurrency(disc)) })}</p>
                      ) : null}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="space-y-1">
                      {disc.applyType === "all" ? (
                        <span className="text-xs font-semibold px-2 py-0.5 bg-neutral-100 text-neutral-700 border border-border rounded-none">
                          {t("codes.entireCatalogue")}
                        </span>
                      ) : backend === "postgres" ? (
                        <TargetSummary value={disc.applyType === "categories"
                          ? { scope: "categories", categoryIds: disc.targetCategories ?? [], productIds: [], variantIds: [] }
                          : { scope: "products", categoryIds: [], productIds: disc.productIds ?? [], variantIds: disc.variantIds ?? [] }} />
                      ) : disc.applyType === "categories" ? (
                        <p className="text-xs text-muted-foreground line-clamp-1">
                          {t("codes.legacyCategories", { count: disc.targetCategories?.length || 0, list: disc.targetCategories?.join(", ") ?? "" })}
                        </p>
                      ) : (
                        <p className="text-xs tabular-nums text-muted-foreground line-clamp-1">
                          {t("codes.legacySkus", { count: disc.targetSkus?.length || 0, list: disc.targetSkus?.join(", ") ?? "" })}
                        </p>
                      )}
                      {(disc.customers?.length ?? 0) + (disc.groups?.length ?? 0) > 0 && (
                        <p className="text-xs text-black line-clamp-2">
                          {t("codes.onlyFor", { list: [...(disc.customers ?? []).map((c) => c.name || c.phone || t("codes.customerFallback")), ...(disc.groups ?? []).map((g) => t("codes.groupEntry", { name: g.name }))].join(", ") })}
                        </p>
                      )}
                      {disc.isStackable && <p className="text-xs text-muted-foreground">{t("codes.combinable")}</p>}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-neutral-600">
                      <div className="space-y-0.5">
                        <p>
                          {t("codes.start")} <span className="font-medium text-black">{disc.startDate ? format.date(disc.startDate) : t("codes.immediate")}</span>
                        </p>
                        <p>
                          {t("codes.end")} <span className="font-medium text-black">{disc.expiresAt ? format.date(disc.expiresAt) : t("codes.open")}</span>
                        </p>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <div className="w-20 bg-neutral-100 border border-border h-2 rounded-none overflow-hidden">
                            <div
                              className="bg-garmin-blue h-full"
                              style={{
                                width: `${Math.min(
                                  100,
                                  ((disc.usageCount || 0) / (disc.usageLimit || 100)) * 100
                                )}%`,
                              }}
                            />
                          </div>
                          <span className="text-xs font-semibold text-black">
                            {format.number(disc.usageCount || 0)} / {disc.usageLimit ? format.number(disc.usageLimit) : "∞"}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {t("codes.perCustomer", { count: disc.perCustomerLimit || 1 })}
                        </p>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-none ${
                          disc.status === "active"
                            ? "bg-garmin-badge-lime/25 text-black border border-garmin-badge-lime"
                            : disc.status === "expired"
                            ? "bg-neutral-100 text-neutral-600 border border-border"
                            : "bg-white text-garmin-error border border-garmin-error"
                        }`}
                      >
                        {tc(`status.${disc.status}`)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(disc)}
                          className="p-2 text-muted-foreground hover:text-black hover:bg-neutral-100 transition-colors rounded-none"
                          title={t("codes.edit")}
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(disc.id)}
                          className="p-2 text-muted-foreground hover:text-garmin-error hover:bg-white transition-colors rounded-none"
                          title={t("codes.delete")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      </div>
      )}

      {/* Advanced Add / Edit Promo Modal */}
      <AdminModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        maxWidth="3xl"
        title={editingDiscount ? t("form.editTitle") : t("form.createTitle")}
      >
        <form id="promo-form" onSubmit={handleSubmit} className="space-y-5">
          {/* Row 1: Code & Type */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="promo-code" className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("form.code")}
              </label>
              <input
                id="promo-code"
                type="text"
                required
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                placeholder={t("form.codePlaceholder")}
                className="h-10 w-full border border-border bg-white px-3 text-sm tabular-nums font-semibold text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label htmlFor="promo-type" className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("form.rule")}
              </label>
              <Select
                id="promo-type"
                value={formData.type}
                onChange={(e) => setFormData({ ...formData, type: e.target.value as DiscountType })}
              >
                <option value="percentage">{t("form.rulePercent")}</option>
                <option value="fixed">{t("form.ruleFixed")}</option>
              </Select>
            </div>
          </div>

          {/* Row 2: Value, Min Spend, Total Limit, Per-Customer Limit */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div>
              <label htmlFor="promo-value" className="block text-xs font-semibold text-neutral-700 mb-1">
                {t(formData.type === "percentage" ? "form.percentOff" : "form.amountOff")} *
              </label>
              <input
                id="promo-value"
                type="number"
                required
                value={formData.value}
                onChange={(e) => setFormData({ ...formData, value: Number(e.target.value) })}
                className="h-10 w-full border border-border bg-white px-3 text-sm font-semibold text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label htmlFor="promo-min-spend" className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("form.minOrder")}
              </label>
              <input
                id="promo-min-spend"
                type="number"
                value={formData.minSpend}
                onChange={(e) => setFormData({ ...formData, minSpend: Number(e.target.value) })}
                placeholder={t("form.minOrderPlaceholder")}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label htmlFor="promo-usage-limit" className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("form.totalLimit")}
              </label>
              <input
                id="promo-usage-limit"
                type="number"
                value={formData.usageLimit}
                onChange={(e) => setFormData({ ...formData, usageLimit: Number(e.target.value) })}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label htmlFor="promo-customer-limit" className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("form.perClientLimit")}
              </label>
              <input
                id="promo-customer-limit"
                type="number"
                value={formData.perCustomerLimit}
                onChange={(e) => setFormData({ ...formData, perCustomerLimit: Number(e.target.value) })}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
          </div>

          {/* Row 3: Validity Period */}
          <div className="border border-border bg-neutral-50/50 p-4 space-y-3 rounded-none">
            <h4 className="font-sans text-xs font-semibold text-black flex items-center gap-1.5">
              <span>{t("form.schedule")}</span>
            </h4>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="promo-start" className="block text-xs font-semibold text-neutral-600 mb-1">
                  {t("form.startDate")}
                </label>
                <input
                  id="promo-start"
                  type="date"
                  value={formData.startDate}
                  onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                  className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
                />
              </div>
              <div>
                <label htmlFor="promo-end" className="block text-xs font-semibold text-neutral-600 mb-1">
                  {t("form.endDate")}
                </label>
                <input
                  id="promo-end"
                  type="date"
                  value={formData.expiresAt}
                  onChange={(e) => setFormData({ ...formData, expiresAt: e.target.value })}
                  className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
                />
              </div>
            </div>
          </div>

          {/* Row 4: what the code applies to (owner 2026-11-27: catalogue, categories, or products/SKUs) */}
          <TargetPicker value={formData.target} onChange={setTarget} label={t("form.appliesTo")} />

          {/* Row 5: combining with automatic discounts */}
          <div className="border border-border bg-white p-4 space-y-1 rounded-none">
            <label className="flex items-center gap-2 cursor-pointer text-sm text-black">
              <input
                id="promo-stackable"
                type="checkbox"
                checked={formData.isStackable}
                onChange={(e) => setFormData({ ...formData, isStackable: e.target.checked })}
                aria-describedby="promo-stackable-hint"
                className="h-4 w-4 accent-black rounded-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              />
              <span className="font-semibold">{t("form.stackable")}</span>
            </label>
            <p id="promo-stackable-hint" className="pl-6 text-xs text-muted-foreground">
              {t("form.stackableHint")}
            </p>
          </div>

          {/* Row 6: only for chosen customers or groups */}
          <div className="space-y-3">
            <label className="flex items-center gap-2 cursor-pointer text-sm text-black">
              <input
                id="promo-restricted"
                type="checkbox"
                checked={formData.restricted}
                onChange={(e) => setFormData({ ...formData, restricted: e.target.checked })}
                className="h-4 w-4 accent-black rounded-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              />
              <span className="font-semibold">{t("form.restricted")}</span>
              <span className="text-xs text-muted-foreground">{t("form.restrictedHint")}</span>
            </label>
            {formData.restricted && (
              <CustomerPicker
                customerIds={formData.customerIds}
                customers={formData.customers}
                groupIds={formData.groupIds}
                onChange={setAudience}
              />
            )}
          </div>

          {/* Description & Status */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="promo-description" className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("form.description")}
              </label>
              <input
                id="promo-description"
                type="text"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder={t("form.descriptionPlaceholder")}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label htmlFor="promo-status" className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("form.status")}
              </label>
              <Select
                id="promo-status"
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value as DiscountStatus })}
              >
                <option value="active">{tc("status.active")}</option>
                <option value="disabled">{tc("status.disabled")}</option>
                <option value="expired">{tc("status.expired")}</option>
              </Select>
            </div>
          </div>

          {formError && <p role="alert" className="border border-garmin-error p-3 text-sm text-garmin-error">{formError}</p>}

          {/* Submit Actions */}
          <div className="flex justify-end gap-3 pt-4 border-t border-neutral-200">
            <Button variant="outline" size="md"
              type="button"
              onClick={() => setIsModalOpen(false)}
            >
              {tc("actions.cancel")}
            </Button>
            <Button variant="primary" size="md"
              type="submit"
              loading={saving}
            >
              {editingDiscount ? t("form.save") : t("form.deploy")}
            </Button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
