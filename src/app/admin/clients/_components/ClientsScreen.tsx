"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  Search,
  Mail,
  Phone,
  Globe,
  Trash2,
  Edit,
  Star,
} from "lucide-react";
import type { Client, ClientStatus } from "@/lib/cms/types";
import { useAdminCollection } from "@/hooks/useAdminCollection";
import { AdminPageControls } from "@/components/admin/AdminPageControls";
import { writeAdminRecord, archiveAdminRecord } from "@/lib/admin-collection";
import { AdminModal } from "@/components/admin/AdminModal";
import { Button, Select, useStatusLabel } from "@/components/admin/ui";
import { useAdminFormat } from "@/lib/admin/format";
import { GroupsPanel } from "./GroupsPanel";
import { ClientDetailPanel } from "./ClientDetailPanel";
import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";

const STATUS_FILTERS = ["all", "vip", "active", "pending", "suspended"] as const;

export default function AdminClientsPage() {
  const t = useTranslations("clients");
  const errorText = useAdminErrorText();
  const tc = useTranslations("common");
  const statusLabel = useStatusLabel();
  const fmt = useAdminFormat();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const collection = useAdminCollection<Client>("clients", {search, status:statusFilter});
  const {items:clients, loading} = collection;
  const fetchClients = collection.reload;
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  // Owner 2026-11-27 (plan T7.4): Clients | Groups.
  const [tab, setTab] = useState<"clients" | "groups">("clients");
  // Owner 2026-12-06: details, orders and purchased models (with serials) of one client.
  const [viewing, setViewing] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    country: collection.backend==="postgres"?"":"Singapore",
    status: "active" as ClientStatus,
    notes: "",
  });


  const handleOpenAdd = () => {
    setEditingClient(null);
    setFormData({
      name: "",
      email: "",
      phone: "",
      country: collection.backend==="postgres"?"":"Singapore",
      status: "active",
      notes: "",
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (client: Client) => {
    setEditingClient(client);
    setFormData({
      name: client.name,
      email: client.email,
      phone: client.phone,
      country: client.country,
      status: client.status,
      notes: client.notes || "",
    });
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if(!confirm(t("list.suspendConfirm"))) return;
    try {
      const item=clients.find(item=>item.id===id); if(!item) return;
      await archiveAdminRecord(fetch,"clients",item);
      fetchClients();
    } catch(error) { collection.setError(errorText(error, t("list.changeFailed"))); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...(editingClient ? { id: editingClient.id, ...(editingClient.version===undefined?{}:{version:editingClient.version}) } : {}),
        ...formData,
      };

      await writeAdminRecord(fetch,"clients",payload);
      setIsModalOpen(false);
      fetchClients();
    } catch (err) {
      collection.setError(errorText(err, t("list.changeFailed")));
    }
  };

  const filteredClients = clients;

  return (
    <div className="space-y-6">
      {tab === "clients" && <AdminPageControls page={collection} />}
      <p role="status" className="border border-border bg-white p-4 text-sm text-neutral-700">{collection.backend==="postgres"?t("list.noticePostgres"):t("list.noticeLegacy")}</p>
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="g-heading g-h2 text-black">{t("list.title")}</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {t("list.intro")}
          </p>
        </div>

        {tab === "clients" && (
        <div className="flex items-center gap-2.5">
          <Link href="/admin/clients/activity" className="g-btn g-btn--secondary">{t("activityLink")}</Link>
          <Button variant="primary" size="md"
            type="button"
            disabled={collection.backend!=="postgres"} onClick={handleOpenAdd}
          >
            <span>{t("list.add")}</span>
          </Button>
        </div>
        )}
      </div>

      <div role="tablist" aria-label={t("list.sections")} className="flex flex-wrap border-b border-[#d9d9d9]">
        {(["clients", "groups"] as const).map(id => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`clients-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`clients-panel-${id}`}
            onClick={() => setTab(id)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-black ${tab === id ? "border-black text-black" : "border-transparent text-neutral-600 hover:text-black"}`}
          >
            {t(`list.tabs.${id}`)}
          </button>
        ))}
      </div>

      {tab === "groups" && (
        <div role="tabpanel" id="clients-panel-groups" aria-labelledby="clients-tab-groups">
          {collection.backend === "postgres" ? <GroupsPanel /> : <p className="border border-border bg-white p-4 text-sm text-neutral-700">{t("groups.needsPostgres")}</p>}
        </div>
      )}

      {tab === "clients" && (
      <div role="tabpanel" id="clients-panel-clients" aria-labelledby="clients-tab-clients" className="space-y-6">

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 border border-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between rounded-none">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={collection.backend === "postgres" ? t("list.searchPlaceholder") : t("list.searchPlaceholderLegacy")}
            className="h-10 w-full border border-border bg-white pl-9 pr-3 text-sm text-black placeholder-neutral-400 focus:border-black focus:outline-none rounded-none"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-semibold text-muted-foreground mr-1">{t("list.filter")}</span>
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-none transition-colors ${
                statusFilter === st
                  ? "bg-black text-white"
                  : "bg-white border border-border text-neutral-600 hover:text-black hover:border-neutral-400"
              }`}
            >
              {st === "all" ? t("list.all") : statusLabel(st)}
            </button>
          ))}
        </div>
      </div>

      {/* Clients Table */}
      <div className="border border-border bg-white rounded-none overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-muted text-black text-xs font-bold uppercase tracking-[-0.2px]">
                <th className="py-3.5 px-4">{t("list.columns.profile")}</th>
                <th className="py-3.5 px-4">{t("list.columns.contact")}</th>
                <th className="py-3.5 px-4">{t("list.columns.country")}</th>
                <th className="py-3.5 px-4">{t("list.columns.spent")}</th>
                <th className="py-3.5 px-4">{t("list.columns.orders")}</th>
                <th className="py-3.5 px-4">{t("list.columns.status")}</th>
                <th className="py-3.5 px-4 text-right">{t("list.columns.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-black">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    {t("list.loading")}
                  </td>
                </tr>
              ) : filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    {t("list.empty")}
                  </td>
                </tr>
              ) : (
                filteredClients.map((client) => (
                  <tr key={client.id} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 bg-neutral-100 border border-border flex items-center justify-center font-semibold text-black text-sm rounded-none">
                          {client.name.charAt(0)}
                        </div>
                        <div>
                          <p className="font-semibold text-black flex items-center gap-1.5">
                            {collection.backend === "postgres" ? <button type="button" onClick={() => setViewing(client.id)} className="text-left underline-offset-2 hover:underline">{client.name}</button> : client.name}
                            {client.status === "vip" && (
                              <Star className="h-3.5 w-3.5 text-black fill-garmin-badge-gold" />
                            )}
                          </p>
                          <p className="text-xs tabular-nums text-muted-foreground">{t("list.id", { id: client.id })}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="space-y-0.5 text-xs">
                        <p className="flex items-center gap-1.5 text-black font-medium">
                          <Mail className="h-3.5 w-3.5 text-muted-foreground" /> {client.email}
                        </p>
                        <p className="flex items-center gap-1.5 text-muted-foreground">
                          <Phone className="h-3.5 w-3.5 text-muted-foreground" /> {client.phone}
                        </p>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="flex items-center gap-1.5 text-neutral-700 text-xs">
                        <Globe className="h-3.5 w-3.5 text-muted-foreground" /> {client.country}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-3.5 px-4 text-sm font-bold tabular-nums text-black">
                      {fmt.amount(client.totalSpent, collection.backend === "postgres" ? "KZT" : client.currency)}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-semibold text-xs bg-neutral-100 border border-border px-2 py-0.5 text-neutral-700 rounded-none">
                        {client.ordersCount === undefined || client.ordersCount === null ? "—" : t("list.orderCount", { count: client.ordersCount })}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-none ${
                          client.status === "vip"
                            ? "bg-garmin-badge-gold/20 text-black border border-garmin-badge-gold"
                            : client.status === "active"
                            ? "bg-garmin-badge-lime/25 text-black border border-garmin-badge-lime"
                            : client.status === "pending"
                            ? "bg-muted text-garmin-blue border border-garmin-control"
                            : "bg-white text-garmin-error border border-garmin-error"
                        }`}
                      >
                        {statusLabel(client.status)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {collection.backend === "postgres" && (
                          <button type="button" onClick={() => setViewing(client.id)} className="px-2 py-1 text-xs font-semibold text-black border border-border hover:border-black rounded-none" title={t("list.historyTitle")}>
                            {t("list.viewHistory")}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={collection.backend!=="postgres"} onClick={() => handleOpenEdit(client)}
                          className="p-2 text-muted-foreground hover:text-black hover:bg-neutral-100 transition-colors rounded-none"
                          title={t("list.edit")} aria-label={t("list.edit")}
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={collection.backend!=="postgres"} onClick={() => handleDelete(client.id)}
                          className="p-2 text-muted-foreground hover:text-garmin-error hover:bg-white transition-colors rounded-none"
                          title={t("list.delete")} aria-label={t("list.delete")}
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

      <ClientDetailPanel key={viewing ?? "closed"} clientId={viewing} onClose={() => setViewing(null)} />

      {/* Add / Edit Client Modal */}
      <AdminModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingClient ? t("form.editTitle") : t("form.createTitle")}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {collection.error&&<div role="alert" className="border border-garmin-error bg-white p-3 text-sm text-garmin-error">{collection.error}<button type="button" className="ml-3 underline" onClick={()=>{setIsModalOpen(false);collection.reload();}}>{t("form.reload")}</button></div>}
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              {t("form.name")}
            </label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder={t("form.namePlaceholder")}
              className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {collection.backend==="postgres"?t("form.emailOptional"):t("form.emailRequired")}
              </label>
              <input
                type="email"
                required={collection.backend!=="postgres"}
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="client@example.com" /* i18n-ignore: example address */
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {collection.backend==="postgres"?t("form.phoneRequired"):t("form.phone")}
              </label>
              <input
                type="tel"
                required={collection.backend==="postgres"}
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder={t("form.phone")}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {collection.backend==="postgres"?t("form.countryCode"):t("form.country")}
              </label>
              <input
                type="text"
                value={formData.country}
                onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                placeholder={collection.backend==="postgres"?"KZ":t("form.countryPlaceholder")}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("form.status")}
              </label>
              <Select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value as ClientStatus })}
              >
                <option value="active">{statusLabel("active")}</option>
                <option value="vip">{t("form.vip")}</option>
                <option value="pending">{statusLabel("pending")}</option>
                <option value="suspended">{statusLabel("suspended")}</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              {t("form.notes")}
            </label>
            <textarea
              rows={3}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder={t("form.notesPlaceholder")}
              className="w-full border border-border bg-white p-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-neutral-200">
            <Button variant="outline" size="md"
              type="button"
              onClick={() => setIsModalOpen(false)}
            >
              {tc("actions.cancel")}
            </Button>
            <Button variant="primary" size="md"
              type="submit"
            >
              {editingClient ? t("form.save") : t("form.create")}
            </Button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
