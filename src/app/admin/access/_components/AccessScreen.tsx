"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { accessRequest, type RolesPayload, type UsersPayload } from "./access-api";
import { useAccessText } from "./access-i18n";
import { IdentitiesTab } from "./IdentitiesTab";
import { RolesTab } from "./RolesTab";

// Owner 2026-12-16: Admin ▸ Access Control. "Identities" are the people who sign in; "Roles" decide what they may do.
type Tab = "identities" | "roles";

export function AccessScreen({ permissions }: { permissions: readonly string[] }) {
  const t = useTranslations("access");
  const text = useAccessText();
  const canUsers = permissions.includes("staff:manage"), canRoles = permissions.includes("roles:manage");
  const [tab, setTab] = useState<Tab>(canUsers ? "identities" : "roles");
  const [data, setData] = useState<{ users: UsersPayload | null; roles: RolesPayload } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [roles, users] = await Promise.all([accessRequest<RolesPayload>("roles"), canUsers ? accessRequest<UsersPayload>("users") : Promise.resolve(null)]);
    return { roles, users };
  }, [canUsers]);
  const reload = useCallback(async () => { setData(await load()); }, [load]);
  useEffect(() => {
    let current = true;
    load().then(next => { if (current) setData(next); }, (failure: Error) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [load]);

  const tabs: { id: Tab; label: string }[] = [...(canUsers ? [{ id: "identities" as const, label: t("tabs.identities") }] : []), { id: "roles", label: t("tabs.roles") }];
  return (
    <div className="space-y-6">
      <header>
        <h1 className="g-heading g-h2 text-black">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-sm text-neutral-600">{t("intro")}</p>
      </header>
      <div role="tablist" aria-label={t("tabs.label")} className="flex gap-6 border-b border-garmin-rule">
        {tabs.map(item => (
          <button key={item.id} role="tab" type="button" id={`access-tab-${item.id}`} aria-controls={`access-panel-${item.id}`} aria-selected={tab === item.id} onClick={() => setTab(item.id)}
            className={cn("-mb-px border-b-2 px-1 py-3 text-sm font-bold", tab === item.id ? "border-black text-black" : "border-transparent text-neutral-600 hover:text-black")}>{item.label}</button>
        ))}
      </div>
      {error && <p role="alert" className="border border-garmin-error p-3 text-sm text-garmin-error">{text.error(error)}</p>}
      {!data && !error && <p className="text-sm text-muted-foreground">{t("loading")}</p>}
      {data && tab === "identities" && data.users && (
        <div role="tabpanel" id="access-panel-identities" aria-labelledby="access-tab-identities"><IdentitiesTab users={data.users.users} roles={data.roles.roles} currentUserId={data.users.currentUserId} permissions={permissions} canManage={canUsers} reload={reload} /></div>
      )}
      {data && tab === "roles" && (
        <div role="tabpanel" id="access-panel-roles" aria-labelledby="access-tab-roles"><RolesTab roles={data.roles.roles} currentRoleIds={data.roles.currentRoleIds} permissions={permissions} canManage={canRoles} reload={reload} /></div>
      )}
    </div>
  );
}
