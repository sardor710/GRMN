"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { Permission } from "@/server/context";
import { accessRequest, type RoleDTO } from "./access-api";
import { useAccessText } from "./access-i18n";
import { ConfirmButton } from "./ConfirmButton";
import { PermissionMatrix } from "./PermissionMatrix";

const field = "h-10 w-full border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none disabled:bg-neutral-50";
interface Draft { id: string | null; name: string; description: string; permissions: Set<Permission> }
const draftOf = (role: RoleDTO): Draft => ({ id: role.id, name: role.name, description: role.description, permissions: new Set(role.permissions) });
const blank = (): Draft => ({ id: null, name: "", description: "", permissions: new Set() });

export function RolesTab({ roles, currentRoleIds, permissions, canManage, reload }: {
  roles: RoleDTO[]; currentRoleIds: string[]; permissions: readonly string[]; canManage: boolean; reload: () => Promise<void>;
}) {
  const t = useTranslations("access.roles");
  const text = useAccessText();
  const [draft, setDraft] = useState<Draft>(() => draftOf(roles[0]));
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [saved, setSaved] = useState(false);
  const role = draft.id ? roles.find(item => item.id === draft.id) ?? null : null;
  const own = !!role && currentRoleIds.includes(role.id);
  const stronger = !!role && !role.permissions.every(code => permissions.includes(code));
  const readOnly = !canManage || (!!role && (role.isSystem || own || stronger));
  const note = !canManage ? t("notes.viewOnly")
    : role?.isSystem ? t("notes.system") : own ? t("notes.own") : stronger ? t("notes.stronger") : null;

  const select = (next: Draft) => { setDraft(next); setError(null); setSaved(false); };
  async function save() {
    setBusy(true); setError(null); setSaved(false);
    try {
      const body = { name: draft.name, description: draft.description, permissions: [...draft.permissions] };
      const result = await accessRequest<{ role: RoleDTO }>("roles", { method: draft.id ? "PATCH" : "POST", body: draft.id ? { id: draft.id, ...body } : body });
      setDraft(draftOf(result.role)); setSaved(true);
      await reload().catch(() => setError(t("refreshFailed")));
    } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
  }
  async function remove() {
    if (!role) return;
    setError(null);
    try { await accessRequest(`roles&id=${role.id}`, { method: "DELETE" }); await reload(); select(draftOf(roles.find(item => item.id !== role.id) ?? roles[0])); }
    catch (failure) { setError((failure as Error).message); }
  }

  return (
    <section aria-label={t("label")} className="grid gap-6 lg:grid-cols-[17rem_1fr]">
      <div className="space-y-3">
        {canManage && <button type="button" className="g-btn g-btn--sm g-btn--black w-full" onClick={() => select(blank())}>{t("new")}</button>}
        <ul className="border border-garmin-rule bg-white">
          {roles.map(item => (
            <li key={item.id} className="border-b border-garmin-rule last:border-b-0">
              <button type="button" onClick={() => select(draftOf(item))} aria-current={draft.id === item.id}
                className={cn("block w-full px-4 py-3 text-left text-sm hover:bg-neutral-50", draft.id === item.id && "bg-neutral-100")}>
                <span className="font-medium">{text.roleName(item)}</span>{item.isSystem && <span className="ml-2 border border-black px-1.5 py-0.5 text-[11px]">{t("system")}</span>}
                <br /><span className="text-neutral-600">{t("listMeta", { users: item.userCount, permissions: item.permissions.length })}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-5 border border-garmin-rule bg-white p-6">
        <h2 className="g-heading g-h3">{role ? text.roleName(role) : t("new")}</h2>
        {note && <p className="border border-garmin-rule bg-neutral-50 p-3 text-sm text-neutral-700">{note}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-bold">{t("name")}
            <input className={`${field} mt-1 font-normal`} maxLength={60} value={readOnly && role ? text.roleName(role) : draft.name} disabled={readOnly} onChange={event => setDraft({ ...draft, name: event.target.value })} />
          </label>
          <label className="block text-sm font-bold">{t("description")}
            <input className={`${field} mt-1 font-normal`} maxLength={300} value={draft.description} disabled={readOnly} onChange={event => setDraft({ ...draft, description: event.target.value })} />
          </label>
        </div>
        <PermissionMatrix value={draft.permissions} held={permissions} readOnly={readOnly} onChange={next => setDraft({ ...draft, permissions: next })} />
        {error && <p role="alert" className="border border-garmin-error p-2 text-sm text-garmin-error">{text.error(error)}</p>}
        {saved && <p role="status" className="text-sm font-medium">{t("saved")}</p>}
        <div className="flex flex-wrap items-center gap-3">
          {!readOnly && <button type="button" className="g-btn g-btn--sm g-btn--black" disabled={busy || !draft.name.trim()} onClick={() => void save()}>{busy ? t("saving") : draft.id ? t("saveChanges") : t("create")}</button>}
          {canManage && role && <button type="button" className="g-btn g-btn--sm g-btn--secondary" onClick={() => select({ ...draftOf(role), id: null, name: t("copyName", { name: text.roleName(role) }).slice(0, 60), permissions: new Set(role.permissions.filter(code => permissions.includes(code))) })}>{t("duplicate")}</button>}
          {!readOnly && role && permissions.includes("roles:delete") && <ConfirmButton danger label={t("delete")} confirmLabel={t("confirmDelete")} disabled={role.userCount > 0} title={role.userCount > 0 ? t("moveFirst") : undefined} onConfirm={remove} />}
        </div>
      </div>
    </section>
  );
}
