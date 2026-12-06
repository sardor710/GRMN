"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AdminModal } from "@/components/admin/AdminModal";
import { Button } from "@/components/admin/ui";
import { requestErrorText, type AdminMenuItem, type CategoryUsage } from "./category-api";

/** Usage counts in display order; each has a plural line at categories.blocked.usage.<key>. */
const USAGE_KEYS: (keyof CategoryUsage)[] = ["products", "children", "typeLinks", "promotions", "priceRules", "presets"];

/** Why a delete was refused, with the counts, so the owner knows what to move first. */
export function DeleteBlockedDialog({ name, counts, onClose }: { name: string; counts: CategoryUsage; onClose: () => void }) {
  const t = useTranslations("categories.blocked");
  const lines = USAGE_KEYS.filter(key => counts[key] > 0);
  return (
    <AdminModal isOpen onClose={onClose} title={t("title", { name })} maxWidth="md">
      <div className="space-y-3 font-sans text-[14px] text-black">
        <p>{t("intro")}</p>
        <ul className="list-disc space-y-1 pl-5">{lines.map(key => <li key={key} className="tabular-nums">{t(`usage.${key}`, { count: counts[key] })}</li>)}</ul>
        <p className="text-[13px] text-[#595959]">{t("hint")}</p>
        <div className="flex justify-end border-t border-[#d9d9d9] pt-4"><Button variant="primary" onClick={onClose}>{t("ok")}</Button></div>
      </div>
    </AdminModal>
  );
}

/** Which top menu items list this subcategory in their Products column. */
export function PlacementDialog({ name, categoryKey, menu, onSave, onClose }: {
  name: string; categoryKey: string; menu: AdminMenuItem[];
  onSave: (menuKeys: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  const [chosen, setChosen] = useState<Set<string>>(new Set(menu.filter(item => item.placements.some(p => p.key === categoryKey)).map(item => item.key)));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const toggle = (key: string) => setChosen(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const save = async () => {
    setBusy(true); setMessage("");
    try { await onSave([...chosen]); } catch (error) { setMessage(requestErrorText(error, t("errors.saveFailed"), t)); setBusy(false); }
  };
  return (
    <AdminModal isOpen onClose={onClose} title={t("placement.title", { name })} subtitle={t("placement.subtitle")} maxWidth="md">
      <div className="space-y-3 font-sans text-[14px] text-black">
        {menu.map(item => (
          <label key={item.key} className="flex items-center gap-2">
            <input type="checkbox" checked={chosen.has(item.key)} onChange={() => toggle(item.key)} className="h-4 w-4 accent-black" />
            {item.name.en}
          </label>
        ))}
        {message && <p role="status" className="text-[13px] text-[#c20f2f]">{message}</p>}
        <div className="flex justify-end gap-2 border-t border-[#d9d9d9] pt-4">
          <Button variant="secondary" onClick={onClose} disabled={busy}>{tc("actions.cancel")}</Button>
          <Button variant="primary" onClick={() => { void save(); }} loading={busy}>{tc("actions.save")}</Button>
        </div>
      </div>
    </AdminModal>
  );
}
