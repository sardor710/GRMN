"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { responseError, type CustomerOption, type GroupOption } from "./targets-client";
import { useCustomerSearch } from "./useCustomerSearch";

// Owner 2026-11-27 (plan T7.2, D3): a promo code only for chosen customers and/or customer groups (anyone in either
// qualifies). Customers are found by name or phone (debounced search), groups are ticked from the list; the choice
// shows as removable chips.

export interface CustomerPickerValue { customerIds: string[]; customers: CustomerOption[]; groupIds: string[] }
export interface CustomerPickerProps extends CustomerPickerValue {
  onChange: (value: CustomerPickerValue) => void;
}

const checkboxClass = "h-4 w-4 shrink-0 accent-black rounded-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";
const chipClass = "inline-flex items-center gap-1 border border-black bg-white py-0.5 pl-2 pr-0.5 text-xs text-black";

export function CustomerPicker({ customerIds, customers, groupIds, onChange }: CustomerPickerProps) {
  const t = useTranslations("discounts.customers");
  const [query, setQuery] = useState("");
  const { term, results, searching, error: searchError } = useCustomerSearch(query);
  const [groups, setGroups] = useState<GroupOption[] | null>(null);
  const [groupsError, setGroupsError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/customer-groups").then(async response => {
      if (!response.ok) throw new Error(await responseError(response, "", ""));
      const data = (await response.json()) as { groups?: GroupOption[] };
      if (live) setGroups((data.groups ?? []).map(g => ({ id: g.id, name: g.name })));
    }).catch(error => { if (live) setGroupsError(error instanceof Error ? error.message : ""); });
    return () => { live = false; };
  }, []);

  const chosen = useMemo(() => new Set(customerIds), [customerIds]);
  const label = (id: string) => customers.find(c => c.userId === id);
  const toggleCustomer = (customer: CustomerOption) => {
    if (chosen.has(customer.userId)) onChange({ customerIds: customerIds.filter(id => id !== customer.userId), customers, groupIds });
    else onChange({ customerIds: [...customerIds, customer.userId], customers: [...customers.filter(c => c.userId !== customer.userId), customer], groupIds });
  };
  const removeCustomer = (id: string) => onChange({ customerIds: customerIds.filter(x => x !== id), customers, groupIds });
  const toggleGroup = (id: string) => onChange({ customerIds, customers, groupIds: groupIds.includes(id) ? groupIds.filter(x => x !== id) : [...groupIds, id] });
  const groupName = (id: string) => groups?.find(g => g.id === id)?.name ?? t("groupFallback");

  return (
    <div className="space-y-3 border border-[#d9d9d9] bg-white p-4">
      <div aria-live="polite" className="space-y-1">
        <p className="text-xs font-semibold text-black">{t("chosen", { count: customerIds.length + groupIds.length })}</p>
        {customerIds.length + groupIds.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("nobody")}</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5" aria-label={t("chosenList")}>
            {customerIds.map(id => {
              const customer = label(id);
              const name = customer?.name || t("customerFallback");
              return (
                <li key={id} className={chipClass}>
                  <span>{name}{customer?.phone ? <span className="ml-1 tabular-nums text-muted-foreground">{customer.phone}</span> : null}</span>
                  <button type="button" aria-label={t("remove", { name })} onClick={() => removeCustomer(id)} className="p-0.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-black"><X aria-hidden="true" className="h-3.5 w-3.5" /></button>
                </li>
              );
            })}
            {groupIds.map(id => (
              <li key={id} className={cn(chipClass, "bg-[#f2f2f2]")}>
                <span>{t("groupChip", { name: groupName(id) })}</span>
                <button type="button" aria-label={t("removeGroup", { name: groupName(id) })} onClick={() => toggleGroup(id)} className="p-0.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-black"><X aria-hidden="true" className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-black">{t("customers")}</p>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input type="search" aria-label={t("search")} value={query} onChange={e => setQuery(e.target.value)} placeholder={t("searchPlaceholder")}
              className="h-10 w-full border border-[#d9d9d9] bg-white pl-9 pr-3 text-sm text-black focus:border-black focus:outline-none" />
          </div>
          <div aria-live="polite" className="text-xs text-muted-foreground">
            {searchError ? <span role="alert" className="text-garmin-error">{searchError}</span> : term.length < 2 ? t("minLength") : searching ? t("searching") : results.length ? null : t("noResults")}
          </div>
          {results.length > 0 && term.length >= 2 && (
            <ul aria-label={t("found")} className="max-h-48 divide-y divide-[#ececec] overflow-y-auto border border-[#d9d9d9]">
              {results.map(customer => (
                <li key={customer.userId}>
                  <label className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm hover:bg-[#f7f7f7]">
                    <input type="checkbox" className={checkboxClass} data-customer-id={customer.userId} checked={chosen.has(customer.userId)} onChange={() => toggleCustomer(customer)} aria-label={t(chosen.has(customer.userId) ? "removeFound" : "add", { name: customer.name || t("foundFallback") })} />
                    <span className="truncate">{customer.name || t("noName")}</span>
                    {customer.phone && <span className="ml-auto tabular-nums text-xs text-muted-foreground">{customer.phone}</span>}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="space-y-2">
          <p className="text-xs font-semibold text-black">{t("groups")}</p>
          {groupsError !== null ? <p role="alert" className="text-xs text-garmin-error">{groupsError || t("groupsUnavailable")}</p> : !groups ? <p className="text-xs text-muted-foreground">{t("loadingGroups")}</p> : groups.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("noGroups")}</p>
          ) : (
            <ul aria-label={t("groups")} className="max-h-48 divide-y divide-[#ececec] overflow-y-auto border border-[#d9d9d9]">
              {groups.map(group => (
                <li key={group.id}>
                  <label className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm hover:bg-[#f7f7f7]">
                    <input type="checkbox" className={checkboxClass} data-group-id={group.id} checked={groupIds.includes(group.id)} onChange={() => toggleGroup(group.id)} />
                    <span className="truncate">{group.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
