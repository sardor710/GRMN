"use client";

import { useAccessText } from "./access-i18n";
import { useTranslations } from "next-intl";
import { permissionAreas } from "@/lib/access/permission-catalog";
import type { Permission } from "@/server/context";

/** Permissions grouped by area. A box is disabled when the signed-in admin does not hold that permission themselves. */
export function PermissionMatrix({ value, onChange, held, readOnly }: {
  value: ReadonlySet<Permission>; onChange: (next: Set<Permission>) => void; held: readonly string[]; readOnly: boolean;
}) {
  const t = useTranslations("access.roles");
  const text = useAccessText();
  const toggle = (code: Permission) => { const next = new Set(value); if (next.has(code)) next.delete(code); else next.add(code); onChange(next); };
  return (
    <div className="space-y-5">
      {permissionAreas.map(area => (
        <fieldset key={area.area} className="border border-garmin-rule p-4">
          <legend className="px-2 text-xs font-medium uppercase tracking-[0.64px] text-neutral-600">{text.areaLabel(area)}</legend>
          <ul className="space-y-3">
            {area.permissions.map(entry => {
              const mine = held.includes(entry.code), disabled = readOnly || (!mine && !value.has(entry.code)) || (!mine && value.has(entry.code));
              return (
                <li key={entry.code}>
                  <label className="flex items-start gap-3 text-sm">
                    <input type="checkbox" className="mt-1 size-4 accent-black" checked={value.has(entry.code)} disabled={disabled} onChange={() => toggle(entry.code)} />
                    <span><span className="font-medium">{text.permissionLabel(entry)}</span>{!mine && !readOnly && <span className="ml-2 text-xs text-neutral-500">{t("notHeld")}</span>}
                      <br /><span className="text-neutral-600">{text.permissionDescription(entry)}</span></span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}
    </div>
  );
}
