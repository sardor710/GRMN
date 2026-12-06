"use client";

import { formatRecordAmount } from "@/lib/money";
import { useState } from "react";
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
import { Button, Select } from "@/components/admin/ui";
import { GroupsPanel } from "./GroupsPanel";
import { ClientDetailPanel } from "./ClientDetailPanel";

export default function AdminClientsPage() {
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
    if(!confirm("Suspend this customer profile?")) return;
    try {
      const item=clients.find(item=>item.id===id); if(!item) return;
      await archiveAdminRecord(fetch,"clients",item);
      fetchClients();
    } catch(error) { collection.setError(error instanceof Error ? error.message : "Change failed"); }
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
      collection.setError(err instanceof Error ? err.message : "Change failed");
    }
  };

  const filteredClients = clients;

  return (
    <div className="space-y-6">
      {tab === "clients" && <AdminPageControls page={collection} />}
      <p role="status" className="border border-border bg-white p-4 text-sm text-neutral-700">{collection.backend==="postgres"?"Profile contact details are unverified. Account contacts and consent use their own workflows.":"Customer changes are unavailable. This directory is read-only."}</p>
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="g-heading g-h2 text-black">Clients</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Customer accounts, their status and order totals.
          </p>
        </div>

        {tab === "clients" && (
        <div className="flex items-center gap-2.5">
          <Button variant="primary" size="md"
            type="button"
            disabled={collection.backend!=="postgres"} onClick={handleOpenAdd}
          >
            <span>Add New Client</span>
          </Button>
        </div>
        )}
      </div>

      <div role="tablist" aria-label="Client sections" className="flex flex-wrap border-b border-[#d9d9d9]">
        {([["clients", "Clients"], ["groups", "Groups"]] as const).map(([id, label]) => (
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
            {label}
          </button>
        ))}
      </div>

      {tab === "groups" && (
        <div role="tabpanel" id="clients-panel-groups" aria-labelledby="clients-tab-groups">
          {collection.backend === "postgres" ? <GroupsPanel /> : <p className="border border-border bg-white p-4 text-sm text-neutral-700">Customer groups need the PostgreSQL store.</p>}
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
            placeholder={collection.backend === "postgres" ? "Name, email, phone or serial number" : "Search name, email, country..."}
            className="h-10 w-full border border-border bg-white pl-9 pr-3 text-sm text-black placeholder-neutral-400 focus:border-black focus:outline-none rounded-none"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-semibold text-muted-foreground mr-1">Filter:</span>
          {["all", "vip", "active", "pending", "suspended"].map((st) => (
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
              {st}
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
                <th className="py-3.5 px-4">Client Profile</th>
                <th className="py-3.5 px-4">Contact Info</th>
                <th className="py-3.5 px-4">Country</th>
                <th className="py-3.5 px-4">Total Spent</th>
                <th className="py-3.5 px-4">Orders</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-black">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    Loading clients...
                  </td>
                </tr>
              ) : filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    No clients found matching your search.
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
                          <p className="text-xs tabular-nums text-muted-foreground">ID: {client.id}</p>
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
                      {formatRecordAmount(client.totalSpent, collection.backend === "postgres" ? "KZT" : client.currency)}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-semibold text-xs bg-neutral-100 border border-border px-2 py-0.5 text-neutral-700 rounded-none">
                        {client.ordersCount ?? "—"} ORDERS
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
                        {client.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {collection.backend === "postgres" && (
                          <button type="button" onClick={() => setViewing(client.id)} className="px-2 py-1 text-xs font-semibold text-black border border-border hover:border-black rounded-none" title="Orders and purchased models">
                            View history
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={collection.backend!=="postgres"} onClick={() => handleOpenEdit(client)}
                          className="p-2 text-muted-foreground hover:text-black hover:bg-neutral-100 transition-colors rounded-none"
                          title="Edit Client"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={collection.backend!=="postgres"} onClick={() => handleDelete(client.id)}
                          className="p-2 text-muted-foreground hover:text-garmin-error hover:bg-white transition-colors rounded-none"
                          title="Delete Client"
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
        title={editingClient ? "Edit Client Profile" : "Create Customer Profile"}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {collection.error&&<div role="alert" className="border border-garmin-error bg-white p-3 text-sm text-garmin-error">{collection.error}<button type="button" className="ml-3 underline" onClick={()=>{setIsModalOpen(false);collection.reload();}}>Reload records</button></div>}
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              Full Name *
            </label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g. Alexander Hayes"
              className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Email Address {collection.backend==="postgres"?"(optional)":"*"}
              </label>
              <input
                type="email"
                required={collection.backend!=="postgres"}
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="client@example.com"
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Phone Number {collection.backend==="postgres"?"*":""}
              </label>
              <input
                type="tel"
                required={collection.backend==="postgres"}
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="Phone number"
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Country {collection.backend==="postgres"?"code (KZ, UZ, …)":""}
              </label>
              <input
                type="text"
                value={formData.country}
                onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                placeholder={collection.backend==="postgres"?"KZ":"Singapore"}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Status Tier
              </label>
              <Select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value as ClientStatus })}
              >
                <option value="active">Active</option>
                <option value="vip">VIP Tier</option>
                <option value="pending">Pending</option>
                <option value="suspended">Suspended</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              Watch Preferences & Client Notes
            </label>
            <textarea
              rows={3}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="e.g. MARQ Captain Gen 2 owner, prefers express shipping."
              className="w-full border border-border bg-white p-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-neutral-200">
            <Button variant="outline" size="md"
              type="button"
              onClick={() => setIsModalOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" size="md"
              type="submit"
            >
              {editingClient ? "Save Changes" : "Create Profile"}
            </Button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
