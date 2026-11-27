"use client";

import { useCallback, useEffect, useState } from "react";
import { Archive, Plus, Search, UserMinus, UserPlus } from "lucide-react";
import { formatKzt, minorToMajor, toMinor } from "@/lib/money";
import { Button } from "@/components/admin/ui";
import { TargetPicker } from "@/components/admin/discounts/TargetPicker";
import { responseError, type TargetValue } from "@/components/admin/discounts/targets-client";
import { useCustomerSearch } from "@/components/admin/discounts/useCustomerSearch";

// Admin ▸ Clients ▸ Groups (owner 2026-11-27, plan T7.4, D5). Automatic groups follow rules (all that are set must be
// met) worked out live from paid orders with real payments; manual groups are lists of customers. Any group accepts
// customers added by hand; only those can be removed here (rule members leave when they stop matching). Groups used
// by active promo codes cannot be archived (the server names the codes).

interface GroupRules { minSpentMinor?: string; minItems?: number; productIds?: string[]; variantIds?: string[]; periodDays?: number }
interface Group { id: string; name: string; kind: "manual" | "auto"; rules: GroupRules; memberCount: number; version: number }
interface Member { userId: string; name: string; phone: string | null; source: "rule" | "manual" }
interface GroupForm { name: string; kind: "manual" | "auto"; minSpent: string; minItems: string; periodDays: string; products: TargetValue }

const inputClass = "h-10 w-full border border-[#d9d9d9] bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none";
const labelClass = "mb-1 block text-xs font-semibold text-neutral-700";
const noProducts: TargetValue = { scope: "products", categoryIds: [], productIds: [], variantIds: [] };
const emptyForm = (): GroupForm => ({ name: "", kind: "manual", minSpent: "", minItems: "", periodDays: "", products: noProducts });
const formFor = (group: Group): GroupForm => ({
  name: group.name, kind: group.kind,
  minSpent: group.rules.minSpentMinor ? minorToMajor(group.rules.minSpentMinor).replace(/\.00$/, "") : "",
  minItems: group.rules.minItems ? String(group.rules.minItems) : "",
  periodDays: group.rules.periodDays ? String(group.rules.periodDays) : "",
  products: { scope: "products", categoryIds: [], productIds: group.rules.productIds ?? [], variantIds: group.rules.variantIds ?? [] },
});
const ruleSummary = (group: Group) => {
  if (group.kind === "manual") return "Customers added by hand";
  const parts: string[] = [];
  if (group.rules.minSpentMinor) parts.push(`spent ≥ ${formatKzt({ minor: group.rules.minSpentMinor }, "en")}`);
  if (group.rules.minItems) parts.push(`${group.rules.minItems}+ items`);
  const bought = (group.rules.productIds?.length ?? 0) + (group.rules.variantIds?.length ?? 0);
  if (bought) parts.push(`bought one of ${bought} chosen`);
  if (group.rules.periodDays) parts.push(`last ${group.rules.periodDays} days`);
  return parts.join(" · ") || "No rules";
};

export function GroupsPanel() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Group | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<GroupForm>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/customer-groups");
      if (!response.ok) throw new Error(await responseError(response, "Customer groups are unavailable."));
      setGroups(((await response.json()) as { groups?: Group[] }).groups ?? []);
      setError(null);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Customer groups are unavailable."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadGroups(); }, [loadGroups]);

  const loadMembers = useCallback(async (id: string) => {
    try {
      const response = await fetch(`/api/admin/customer-groups?id=${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error(await responseError(response, "Members are unavailable."));
      const data = (await response.json()) as { group: Group; members: Member[] };
      setSelected(data.group); setMembers(data.members); setMembersError(null);
    } catch (failure) { setMembersError(failure instanceof Error ? failure.message : "Members are unavailable."); }
  }, []);

  const open = (group: Group) => { setSelected(group); setForm(formFor(group)); setEditing(true); setFormError(null); setMembers(null); void loadMembers(group.id); };
  const openNew = () => { setSelected(null); setForm(emptyForm()); setEditing(true); setFormError(null); setMembers(null); };
  const setProducts = useCallback((products: TargetValue) => setForm(prev => ({ ...prev, products: { ...products, scope: "products" } })), []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    // Only rules that are set are sent (the server's schema is strict and minimums start at 1).
    const rules: GroupRules = {};
    if (form.kind === "auto") {
      if (form.minSpent.trim()) {
        const minor = toMinor({ major: form.minSpent.trim() });
        if (!minor || minor.startsWith("-")) { setFormError("Total spent must be an amount in tenge, e.g. 500000."); return; }
        if (minor !== "0") rules.minSpentMinor = minor;
      }
      if (form.minItems.trim()) rules.minItems = Number(form.minItems);
      if (form.products.productIds.length) rules.productIds = form.products.productIds;
      if (form.products.variantIds.length) rules.variantIds = form.products.variantIds;
      if (form.periodDays.trim()) rules.periodDays = Number(form.periodDays);
      if (!rules.minSpentMinor && !rules.minItems && !rules.productIds && !rules.variantIds) {
        setFormError("An automatic group needs at least one rule: total spent, items bought or products bought."); return;
      }
    }
    setSaving(true);
    try {
      const body = { ...(selected ? { id: selected.id, version: selected.version } : {}), name: form.name.trim(), kind: form.kind, rules };
      const response = await fetch("/api/admin/customer-groups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await responseError(response, "The group could not be saved."));
      const { group } = (await response.json()) as { group: Group };
      setSelected(group); setForm(formFor(group));
      await Promise.all([loadGroups(), loadMembers(group.id)]);
    } catch (failure) { setFormError(failure instanceof Error ? failure.message : "The group could not be saved."); }
    finally { setSaving(false); }
  };

  const archive = async () => {
    if (!selected || !confirm(`Archive the group ${selected.name}? Promo codes can no longer use it.`)) return;
    try {
      const response = await fetch(`/api/admin/customer-groups?id=${encodeURIComponent(selected.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await responseError(response, "The group could not be archived."));
      setSelected(null); setEditing(false); setMembers(null);
      await loadGroups();
    } catch (failure) { setFormError(failure instanceof Error ? failure.message : "The group could not be archived."); }
  };

  const changeMembers = async (action: "add" | "remove", userId: string) => {
    if (!selected) return;
    try {
      const response = await fetch(`/api/admin/customer-groups?id=${encodeURIComponent(selected.id)}&action=${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userIds: [userId] }) });
      if (!response.ok) throw new Error(await responseError(response, "Members could not be changed."));
      const data = (await response.json()) as { members?: Member[] };
      if (data.members) setMembers(data.members);
      setMembersError(null);
      await loadGroups();
    } catch (failure) { setMembersError(failure instanceof Error ? failure.message : "Members could not be changed."); }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section aria-label="Customer groups" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-black">Groups</h2>
          <Button variant="primary" size="sm" type="button" onClick={openNew}><Plus aria-hidden="true" className="h-4 w-4" />New group</Button>
        </div>
        {error && <div role="alert" className="border border-garmin-error bg-white p-3 text-sm text-garmin-error">{error}<button type="button" className="ml-3 underline" onClick={() => void loadGroups()}>Reload</button></div>}
        <div className="overflow-x-auto border border-[#d9d9d9] bg-white">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#d9d9d9] bg-muted text-xs font-bold uppercase tracking-[-0.2px] text-black [&>th]:px-3 [&>th]:py-3 [&>th]:font-semibold">
                <th scope="col">Name</th><th scope="col">Type</th><th scope="col" className="text-right">Members</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d9d9d9]">
              {loading && !groups.length ? (
                <tr><td colSpan={3} className="py-8 text-center text-muted-foreground">Loading groups…</td></tr>
              ) : !groups.length ? (
                <tr><td colSpan={3} className="py-8 text-center text-muted-foreground">No groups yet.</td></tr>
              ) : groups.map(group => (
                <tr key={group.id} data-group-row={group.id} className={selected?.id === group.id ? "bg-[#f2f2f2]" : "hover:bg-neutral-50"}>
                  <td className="px-3 py-2.5">
                    <button type="button" onClick={() => open(group)} aria-current={selected?.id === group.id ? "true" : undefined} className="text-left font-semibold text-black underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-black">{group.name}</button>
                    <p className="text-xs text-muted-foreground">{ruleSummary(group)}</p>
                  </td>
                  <td className="px-3 py-2.5 text-xs">{group.kind === "auto" ? "Automatic" : "Manual"}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{group.memberCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editing ? (
        <section aria-label={selected ? `Group ${selected.name}` : "New group"} className="space-y-5">
          <form onSubmit={submit} className="space-y-4 border border-[#d9d9d9] bg-white p-4">
            <h2 className="text-sm font-semibold text-black">{selected ? `Edit ${selected.name}` : "New group"}</h2>
            <div>
              <label htmlFor="group-name" className={labelClass}>Name *</label>
              <input id="group-name" required maxLength={120} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. VIP" className={inputClass} />
            </div>
            <fieldset>
              <legend className={labelClass}>Type</legend>
              <div className="flex flex-wrap gap-4">
                {(["manual", "auto"] as const).map(kind => (
                  <label key={kind} className="flex cursor-pointer items-center gap-2 text-sm text-black">
                    <input type="radio" name="group-kind" value={kind} checked={form.kind === kind} onChange={() => setForm({ ...form, kind })} className="h-4 w-4 accent-black" />
                    {kind === "manual" ? "Manual (customers added by hand)" : "Automatic (by purchases)"}
                  </label>
                ))}
              </div>
            </fieldset>
            {form.kind === "auto" && (
              <div className="space-y-4 border border-[#d9d9d9] bg-neutral-50/50 p-4">
                <p className="text-xs text-black">Every rule you fill in must be met. Counts paid orders with real payments; demo orders don&apos;t count.</p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label htmlFor="group-min-spent" className={labelClass}>Total spent at least (₸)</label>
                    <input id="group-min-spent" type="number" min="0" step="0.01" inputMode="decimal" value={form.minSpent} onChange={e => setForm({ ...form, minSpent: e.target.value })} placeholder="e.g. 500000" className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="group-min-items" className={labelClass}>Items bought at least</label>
                    <input id="group-min-items" type="number" min="1" step="1" value={form.minItems} onChange={e => setForm({ ...form, minItems: e.target.value })} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="group-period" className={labelClass}>Only orders from the last N days</label>
                    <input id="group-period" type="number" min="1" max="3650" step="1" value={form.periodDays} onChange={e => setForm({ ...form, periodDays: e.target.value })} placeholder="Empty = all time" className={inputClass} />
                  </div>
                </div>
                <TargetPicker value={form.products} onChange={setProducts} allowedScopes={["products"]} label="Bought any of these products (optional)" />
              </div>
            )}
            {formError && <p role="alert" className="border border-garmin-error p-3 text-sm text-garmin-error">{formError}</p>}
            <div className="flex flex-wrap justify-between gap-3 border-t border-neutral-200 pt-4">
              {selected ? <Button variant="outline" size="md" type="button" onClick={() => void archive()}><Archive aria-hidden="true" className="h-4 w-4" />Archive group</Button> : <span />}
              <div className="flex gap-3">
                <Button variant="outline" size="md" type="button" onClick={() => { setEditing(false); setSelected(null); setMembers(null); }}>Close</Button>
                <Button variant="primary" size="md" type="submit" loading={saving}>Save group</Button>
              </div>
            </div>
          </form>
          {selected && <MembersSection members={members} error={membersError} onAdd={id => void changeMembers("add", id)} onRemove={id => void changeMembers("remove", id)} />}
        </section>
      ) : (
        <p className="border border-[#d9d9d9] bg-white p-4 text-sm text-muted-foreground">Choose a group to see its members, or make a new one. Groups can be chosen in a promo code under &ldquo;Only for chosen customers&rdquo;.</p>
      )}
    </div>
  );
}

function MembersSection({ members, error, onAdd, onRemove }: { members: Member[] | null; error: string | null; onAdd: (userId: string) => void; onRemove: (userId: string) => void }) {
  const [query, setQuery] = useState("");
  const { term, results, searching, error: searchError } = useCustomerSearch(query);

  const manual = new Set((members ?? []).filter(m => m.source === "manual").map(m => m.userId));

  return (
    <div className="space-y-4 border border-[#d9d9d9] bg-white p-4">
      <h3 className="text-sm font-semibold text-black">Members {members ? `(${members.length})` : ""}</h3>
      {error && <p role="alert" className="text-sm text-garmin-error">{error}</p>}
      <div className="space-y-2">
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" aria-label="Search customers to add" value={query} onChange={e => setQuery(e.target.value)} placeholder="Add a customer: name or phone" className={`${inputClass} pl-9`} />
        </div>
        <p aria-live="polite" className="text-xs text-muted-foreground">{searchError ? <span role="alert" className="text-garmin-error">{searchError}</span> : term.length < 2 ? "Type at least 2 letters or 3 digits." : searching ? "Searching…" : results.length ? "" : "No customers found."}</p>
        {term.length >= 2 && results.length > 0 && (
          <ul aria-label="Customers found" className="max-h-48 divide-y divide-[#ececec] overflow-y-auto border border-[#d9d9d9]">
            {results.map(customer => (
              <li key={customer.userId} className="flex items-center gap-2 px-2 py-1.5 text-sm">
                <span className="truncate">{customer.name || "No name"}</span>
                {customer.phone && <span className="tabular-nums text-xs text-muted-foreground">{customer.phone}</span>}
                {manual.has(customer.userId) ? <span className="ml-auto text-xs text-muted-foreground">Already added</span> : (
                  <Button variant="outline" size="sm" type="button" className="ml-auto" data-add-customer={customer.userId} aria-label={`Add ${customer.name || "customer"} to the group`} onClick={() => onAdd(customer.userId)}>
                    <UserPlus aria-hidden="true" className="h-3.5 w-3.5" />Add
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {members === null ? <p className="text-sm text-muted-foreground">Loading members…</p> : !members.length ? <p className="text-sm text-muted-foreground">No members yet.</p> : (
        <ul aria-label="Members" className="divide-y divide-[#ececec] border border-[#d9d9d9]">
          {members.map(member => (
            <li key={member.userId} data-member-id={member.userId} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="truncate font-medium">{member.name || "No name"}</span>
              {member.phone && <span className="tabular-nums text-xs text-muted-foreground">{member.phone}</span>}
              <span className={`ml-auto px-2 py-0.5 text-xs font-semibold ${member.source === "rule" ? "border border-[#d9d9d9] bg-neutral-100 text-black" : "border border-black bg-white text-black"}`}>{member.source === "rule" ? "Rule" : "Added by hand"}</span>
              {member.source === "manual" ? (
                <button type="button" aria-label={`Remove ${member.name || "customer"} from the group`} title="Remove from the group" onClick={() => onRemove(member.userId)} className="p-1.5 text-muted-foreground hover:text-garmin-error focus-visible:outline-2 focus-visible:outline-black">
                  <UserMinus aria-hidden="true" className="h-4 w-4" />
                </button>
              ) : <span className="w-7" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Customers added by hand stay until removed. Rule members join and leave on their own as their orders change.</p>
    </div>
  );
}
