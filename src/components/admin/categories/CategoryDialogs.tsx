"use client";

import { useState } from "react";
import { AdminModal } from "@/components/admin/AdminModal";
import { Button } from "@/components/admin/ui";
import type { AdminMenuItem, CategoryUsage } from "./category-api";

const USAGE_LABELS: Record<keyof CategoryUsage, string> = {
  products: "products filed under it", children: "subcategories or types inside it", typeLinks: "devices linked to it as an accessory type",
  promotions: "discounts limited to it", priceRules: "price rules limited to it", presets: "category pages that filter by this series",
};

/** Why a delete was refused, with the counts, so the owner knows what to move first. */
export function DeleteBlockedDialog({ name, counts, onClose }: { name: string; counts: CategoryUsage; onClose: () => void }) {
  const lines = (Object.keys(USAGE_LABELS) as (keyof CategoryUsage)[]).filter(key => counts[key] > 0);
  return (
    <AdminModal isOpen onClose={onClose} title={`“${name}” cannot be deleted yet`} maxWidth="md">
      <div className="space-y-3 font-sans text-[14px] text-black">
        <p>It is still in use. Move or remove these first, then delete it:</p>
        <ul className="list-disc space-y-1 pl-5">{lines.map(key => <li key={key}><span className="font-medium tabular-nums">{counts[key]}</span> {USAGE_LABELS[key]}</li>)}</ul>
        <p className="text-[13px] text-[#595959]">To take it out of the menu without deleting it, select it and tick “Hidden from the menu”.</p>
        <div className="flex justify-end border-t border-[#d9d9d9] pt-4"><Button variant="primary" onClick={onClose}>OK</Button></div>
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
  const [chosen, setChosen] = useState<Set<string>>(new Set(menu.filter(item => item.placements.some(p => p.key === categoryKey)).map(item => item.key)));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const toggle = (key: string) => setChosen(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const save = async () => {
    setBusy(true); setMessage("");
    try { await onSave([...chosen]); } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save."); setBusy(false); }
  };
  return (
    <AdminModal isOpen onClose={onClose} title={`Show “${name}” under`} subtitle="It is added at the end of each menu you tick; reorder it there." maxWidth="md">
      <div className="space-y-3 font-sans text-[14px] text-black">
        {menu.map(item => (
          <label key={item.key} className="flex items-center gap-2">
            <input type="checkbox" checked={chosen.has(item.key)} onChange={() => toggle(item.key)} className="h-4 w-4 accent-black" />
            {item.name.en}
          </label>
        ))}
        {message && <p role="status" className="text-[13px] text-[#c20f2f]">{message}</p>}
        <div className="flex justify-end gap-2 border-t border-[#d9d9d9] pt-4">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={() => { void save(); }} loading={busy}>Save</Button>
        </div>
      </div>
    </AdminModal>
  );
}
