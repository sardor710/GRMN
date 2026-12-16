"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useAccessText } from "./access-i18n";
import { accessRequest, type RoleDTO, type StaffUserDTO } from "./access-api";

const field = "h-10 w-full border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none";

export function AddStaffDialog({ roles, grantable, onClose, onCreated }: {
  roles: RoleDTO[]; grantable: (role: RoleDTO) => boolean; onClose: () => void; onCreated: (result: { user: StaffUserDTO; password: string }) => void;
}) {
  const t = useTranslations("access.addStaff");
  const text = useAccessText();
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(""), [email, setEmail] = useState(""), [roleId, setRoleId] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(null);
    try { onCreated(await accessRequest("users", { method: "POST", body: { action: "create", name, email, roleId } })); }
    catch (failure) { setError((failure as Error).message); setBusy(false); }
  }
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="add-staff-title" className="m-auto w-[min(30rem,calc(100vw-2rem))] border border-black bg-white p-6 text-black backdrop:bg-black/50">
      <form onSubmit={submit} className="space-y-4">
        <h2 id="add-staff-title" className="g-heading g-h3">{t("title")}</h2>
        <label className="block text-sm font-bold">{t("name")}
          <input required maxLength={200} value={name} onChange={event => setName(event.target.value)} className={`${field} mt-1 font-normal`} autoComplete="off" />
        </label>
        <label className="block text-sm font-bold">{t("email")}
          <input required type="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} className={`${field} mt-1 font-normal`} autoComplete="off" />
        </label>
        <label className="block text-sm font-bold">{t("role")}
          <select required value={roleId} onChange={event => setRoleId(event.target.value)} className={`${field} mt-1 font-normal`}>
            <option value="" disabled>{t("choose")}</option>
            {roles.map(role => <option key={role.id} value={role.id} disabled={!grantable(role)}>{grantable(role) ? text.roleName(role) : t("outranked", { name: text.roleName(role) })}</option>)}
          </select>
        </label>
        <p className="text-xs text-neutral-600">{t("note")}</p>
        {error && <p role="alert" className="border border-garmin-error p-2 text-sm text-garmin-error">{text.error(error)}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" className="g-btn g-btn--sm g-btn--secondary" onClick={() => ref.current?.close()}>{t("cancel")}</button>
          <button type="submit" disabled={busy || !roleId} className="g-btn g-btn--sm g-btn--black">{busy ? t("adding") : t("submit")}</button>
        </div>
      </form>
    </dialog>
  );
}
