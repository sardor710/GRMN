"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useAdminFormat } from "@/lib/admin/format";
import { accessRequest, type RoleDTO, type StaffUserDTO } from "./access-api";
import { useAccessText } from "./access-i18n";
import { AddStaffDialog } from "./AddStaffDialog";
import { ConfirmButton } from "./ConfirmButton";
import { SecretDialog } from "./SecretDialog";

const selectClass = "h-9 border border-garmin-control bg-white px-2 text-sm text-black focus:border-black focus:outline-none disabled:bg-neutral-50 disabled:text-neutral-500";

export function IdentitiesTab({ users, roles, currentUserId, permissions, canManage, reload }: {
  users: StaffUserDTO[]; roles: RoleDTO[]; currentUserId: string; permissions: readonly string[]; canManage: boolean; reload: () => Promise<void>;
}) {
  const t = useTranslations("access.identities");
  const text = useAccessText();
  const fmt = useAdminFormat();
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ kind: "newPassword" | "staffAdded"; email: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const grantable = (role: RoleDTO) => role.permissions.every(code => permissions.includes(code));

  async function run(work: () => Promise<void>) {
    setError(null);
    try { await work(); await reload(); } catch (failure) { setError((failure as Error).message); await reload().catch(() => undefined); }
  }
  const patch = (user: StaffUserDTO, body: Record<string, unknown>) => run(async () => { await accessRequest("users", { method: "PATCH", body: { id: user.id, ...body } }); });
  const reset = (user: StaffUserDTO) => run(async () => {
    const { password } = await accessRequest<{ password: string }>("users", { method: "POST", body: { action: "reset-password", id: user.id } });
    setSecret({ kind: "newPassword", email: user.email, password });
  });
  const remove = (user: StaffUserDTO) => run(async () => { await accessRequest(`users&id=${user.id}`, { method: "DELETE" }); });
  const revoke = (user: StaffUserDTO) => run(async () => { await accessRequest("users", { method: "POST", body: { action: "revoke-sessions", id: user.id } }); });

  return (
    <section aria-label={t("label")} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-600">{t("summary", { count: users.length })}</p>
        {canManage && <button type="button" className="g-btn g-btn--sm g-btn--black" onClick={() => setAdding(true)}>{t("add")}</button>}
      </div>
      {error && <p role="alert" className="border border-garmin-error p-2 text-sm text-garmin-error">{text.error(error)}</p>}
      <div className="overflow-x-auto border border-garmin-rule bg-white">
        <table className="w-full min-w-[56rem] text-left text-sm">
          <thead><tr className="border-b border-garmin-rule text-xs uppercase tracking-[0.64px] text-neutral-600">
            <th className="px-4 py-3 font-medium">{t("columns.person")}</th><th className="px-4 py-3 font-medium">{t("columns.role")}</th><th className="px-4 py-3 font-medium">{t("columns.status")}</th>
            <th className="px-4 py-3 font-medium">{t("columns.lastSignIn")}</th><th className="px-4 py-3 text-right font-medium">{t("columns.actions")}</th>
          </tr></thead>
          <tbody>
            {users.map(user => {
              const self = user.id === currentUserId, role = roles.find(item => item.id === user.roleId);
              const outranked = !!role && !grantable(role), locked = self || !canManage || outranked;
              const why = self ? t("locked.self") : outranked ? t("locked.outranked") : undefined;
              return (
                <tr key={user.id} className="border-b border-garmin-rule align-middle last:border-b-0">
                  <td className="px-4 py-3"><span className="font-medium">{user.name}</span>{self && <span className="ml-2 border border-black px-1.5 py-0.5 text-[11px] font-medium">{t("you")}</span>}<br /><span className="text-neutral-600">{user.email}</span></td>
                  <td className="px-4 py-3">
                    <select aria-label={t("roleFor", { name: user.name })} className={selectClass} value={user.roleId} disabled={locked} title={why}
                      onChange={event => void patch(user, { roleId: event.target.value })}>
                      {roles.map(role => <option key={role.id} value={role.id} disabled={role.id !== user.roleId && !grantable(role)}>{text.roleName(role)}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3"><span className={cn("inline-block border px-2 py-0.5 text-xs font-medium", user.status === "active" ? "border-black text-black" : "border-garmin-error text-garmin-error")}>{t(`status.${user.status}`)}</span></td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums text-neutral-700">{user.lastSignInAt ? fmt.dateTime(user.lastSignInAt) : t("never")}</td>
                  <td className="px-4 py-3"><div className="flex flex-wrap justify-end gap-2">
                    <ConfirmButton label={t("actions.resetPassword")} confirmLabel={t("actions.confirmReset")} disabled={locked} title={why} onConfirm={() => reset(user)} />
                    <ConfirmButton label={t("actions.signOutEverywhere")} confirmLabel={t("actions.confirm")} disabled={locked} title={why} onConfirm={() => revoke(user)} />
                    {user.status === "active"
                      ? <ConfirmButton danger label={t("actions.disable")} confirmLabel={t("actions.confirmDisable")} disabled={locked} title={why} onConfirm={() => patch(user, { status: "disabled" })} />
                      : user.status === "disabled" ? <button type="button" className="g-btn g-btn--sm g-btn--secondary" disabled={locked} title={why} onClick={() => void patch(user, { status: "active" })}>{t("actions.enable")}</button> : null}
                    {permissions.includes("staff:delete") && <ConfirmButton danger label={t("actions.delete")} confirmLabel={t("actions.confirmDelete")} disabled={locked} title={why} onConfirm={() => remove(user)} />}
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {adding && <AddStaffDialog roles={roles} grantable={grantable} onClose={() => setAdding(false)}
        onCreated={result => { setAdding(false); setSecret({ kind: "staffAdded", email: result.user.email, password: result.password }); void reload(); }} />}
      {secret && <SecretDialog {...secret} onClose={() => setSecret(null)} />}
    </section>
  );
}
