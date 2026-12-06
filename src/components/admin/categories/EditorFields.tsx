"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/admin/ui";
import { HomepageImageField } from "@/app/admin/homepage/_components/HomepageImageField";
import { translateName, type MenuTarget } from "./category-api";
import { MENU_COLUMNS, type HeadingDraft, type LinkDraft, type NodeDraft, type PromoDraft, type Texts } from "./drafts";

// Owner 2026-12-06 (M6): the fields of the editor pane — the former dialogs' forms, controlled by the screen's
// draft, each with one line of help. Field ids are unchanged (category-en, menu-column, menu-category, …).

const input = "h-10 w-full border border-[#d9d9d9] bg-white px-3 text-[14px] text-black outline-none focus:border-black";
const labelClass = "block text-[12px] font-medium uppercase tracking-[0.04em] text-[#595959]";
const helpClass = "mt-1 text-[12px] text-[#595959]";

/** Changes are functions of the latest value, so a slow auto-translate or upload never undoes later typing. */
export type Update<T> = (update: (current: T) => T) => void;

function Help({ children }: { children: ReactNode }) {
  return <p className={helpClass}>{children}</p>;
}

/** A tick box with its help line ("Hidden from the menu"). */
function Check({ id, label, checked, onChange, help }: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void; help?: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="flex items-center gap-2 text-[14px] text-black">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-black" />
        {label}
      </label>
      {help && <Help>{help}</Help>}
    </div>
  );
}

/** English, Russian and Kazakh side by side (stacked on phones), with auto-translate for the empty RU/KZ. */
function NameTexts({ prefix, caption, help, values, onChange, enPlaceholder, otherPlaceholder }: {
  prefix: string; caption: string; help: string; values: Texts; onChange: Update<Texts>; enPlaceholder?: string; otherPlaceholder: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Another row can be selected while the translation runs; its result is then dropped.
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const translate = async () => {
    setBusy(true); setMessage("");
    try {
      const result = await translateName(values.en.trim());
      if (!alive.current) return;
      onChange(current => ({ ...current, ru: current.ru || result.ru || "", kk: current.kk || result.kk || "" }));
      setMessage("Machine translation — check it before saving.");
    } catch (error) { if (alive.current) setMessage(error instanceof Error ? error.message : "Automatic translation failed."); } finally { if (alive.current) setBusy(false); }
  };
  return (
    <fieldset className="min-w-0">
      <legend className="text-[13px] font-medium text-black">{caption}</legend>
      <div className="mt-2 grid gap-3 @lg:grid-cols-3">
        <div><label className={labelClass} htmlFor={`${prefix}-en`}>English (EN)</label><input id={`${prefix}-en`} className={input} value={values.en} placeholder={enPlaceholder} onChange={(e) => { const value = e.target.value; onChange(current => ({ ...current, en: value })); }} /></div>
        <div><label className={labelClass} htmlFor={`${prefix}-ru`}>Russian (RU)</label><input id={`${prefix}-ru`} className={input} value={values.ru} placeholder={otherPlaceholder} onChange={(e) => { const value = e.target.value; onChange(current => ({ ...current, ru: value })); }} /></div>
        <div><label className={labelClass} htmlFor={`${prefix}-kk`}>Kazakh (KZ)</label><input id={`${prefix}-kk`} className={input} value={values.kk} placeholder={otherPlaceholder} onChange={(e) => { const value = e.target.value; onChange(current => ({ ...current, kk: value })); }} /></div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={() => { void translate(); }} disabled={busy || !values.en.trim()} loading={busy}>Auto-translate RU &amp; KZ</Button>
        {message && <p role="status" className="text-[13px] text-[#595959]">{message}</p>}
      </div>
      <Help>{help}</Help>
    </fieldset>
  );
}

/** A category, top item, accessory category, type or series: names, visibility, serial number and warranty. */
export function NodeFields({ draft, onChange, showVisibility, showPolicies, fixedLink, nameHelp }: {
  draft: NodeDraft; onChange: Update<NodeDraft>;
  /** The "Hidden from the menu" box (menu categories only, not the top item's own-page row). */
  showVisibility: boolean;
  /** Serial number and warranty (existing categories only, as before). */
  showPolicies: boolean;
  /** A fixed menu link (e.g. Sports & Fitness opens Running), shown read-only. */
  fixedLink?: string | null;
  nameHelp: string;
}) {
  const set = <K extends keyof NodeDraft>(field: K, value: NodeDraft[K]) => onChange(current => ({ ...current, [field]: value }));
  return (
    <div className="space-y-5">
      <NameTexts prefix="category" caption="Name" help={nameHelp} values={{ en: draft.en, ru: draft.ru, kk: draft.kk }} onChange={(update) => onChange(current => ({ ...current, ...update({ en: current.en, ru: current.ru, kk: current.kk }) }))} otherPlaceholder="Uses the English name when empty" />
      {fixedLink && <p className="text-[13px] text-[#595959]">Opens <code className="bg-[#f2f2f2] px-1">{fixedLink}</code> — this link is fixed.</p>}
      {showVisibility && (
        <Check id="category-hidden" label="Hidden from the menu" checked={!draft.navVisible} onChange={(hidden) => set("navVisible", !hidden)}
          help="Hiding takes it out of every menu it is in. To remove it from one menu only, use “Show under other menus…”." />
      )}
      {showPolicies && (
        <div className="grid gap-4 @lg:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="category-serial">Serial number at packing</label>
            <select id="category-serial" className={input} value={draft.serialPolicy ?? "inherit"} onChange={(e) => set("serialPolicy", e.target.value === "inherit" ? null : e.target.value === "required" ? "required" : "none")}>
              <option value="inherit">Same as parent category</option>
              <option value="required">Needs a serial (electronic devices)</option>
              <option value="none">No serial (bands, cables, chargers, cases)</option>
            </select>
            <Help>Products here ask for one serial per unit when packed. A product can override this on its General tab.</Help>
          </div>
          <div>
            <label className={labelClass} htmlFor="category-warranty">Warranty (months)</label>
            <input id="category-warranty" inputMode="numeric" className={input} placeholder="Same as parent (12 if none)" value={draft.warrantyMonths} onChange={(e) => set("warrantyMonths", e.target.value.replace(/\D/g, "").slice(0, 3))} />
            <Help>Shown in customers’ My devices from the delivery or pickup day. Empty = same as the parent category; 12 months when nothing is set. A product can override this on its General tab.</Help>
          </div>
        </div>
      )}
    </div>
  );
}

function ColumnSelect({ value, onChange }: { value: number; onChange: (column: number) => void }) {
  return (
    <div>
      <label className={labelClass} htmlFor="menu-column">Column</label>
      <select id="menu-column" className={input} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {MENU_COLUMNS.map(index => <option key={index} value={index}>Column {index + 1}</option>)}
      </select>
      <Help>Which of the three dropdown columns the heading sits in (1 = left).</Help>
    </div>
  );
}

/** A heading of a top item's dropdown: text, column, hidden. */
export function HeadingFields({ draft, onChange, products }: { draft: HeadingDraft; onChange: Update<HeadingDraft>; products: boolean }) {
  return (
    <div className="space-y-5">
      <NameTexts prefix="menu" caption="Heading text" values={draft.texts} onChange={(update) => onChange(current => ({ ...current, texts: update(current.texts) }))} otherPlaceholder="Uses the English text when empty"
        help={products ? "The Products heading lists this top item’s subcategories; its text is optional." : "Shown in capitals above the links of this heading."} />
      <ColumnSelect value={draft.column} onChange={(column) => onChange(current => ({ ...current, column }))} />
      <Check id="menu-hidden" label="Hidden from the menu" checked={draft.hidden} onChange={(hidden) => onChange(current => ({ ...current, hidden }))} help="Customers do not see this heading or any link under it." />
    </div>
  );
}

/** A link under a heading: what it opens (a category or a web address), its text, its heading, hidden. */
export function LinkFields({ draft, onChange, targets, headings, missingCategory }: {
  draft: LinkDraft; onChange: Update<LinkDraft>; targets: MenuTarget[]; headings: { id: string; name: string }[];
  /** The link's stored category no longer exists: keep it selectable as "(deleted)". */
  missingCategory?: string;
}) {
  return (
    <div className="space-y-5">
      <fieldset className="space-y-2">
        <legend className={labelClass}>Opens</legend>
        <label className="flex items-center gap-2 text-[14px] text-black"><input type="radio" name="menu-mode" checked={draft.mode === "category"} onChange={() => onChange(current => ({ ...current, mode: "category" }))} className="h-4 w-4 accent-black" />A category page</label>
        <label className="flex items-center gap-2 text-[14px] text-black"><input type="radio" name="menu-mode" checked={draft.mode === "href"} onChange={() => onChange(current => ({ ...current, mode: "href" }))} className="h-4 w-4 accent-black" />A web address</label>
      </fieldset>
      {draft.mode === "category" ? (
        <div>
          <label className={labelClass} htmlFor="menu-category">Category</label>
          <select id="menu-category" className={input} value={draft.category} onChange={(e) => { const category = e.target.value; onChange(current => ({ ...current, category })); }}>
            <option value="">Choose…</option>
            {missingCategory && <option value={missingCategory}>{missingCategory} (deleted)</option>}
            {targets.map(target => <option key={target.key} value={target.key}>{target.name} — /c/{target.slug}{target.hidden ? " (hidden)" : ""}</option>)}
          </select>
          <Help>The category page customers land on. A hidden category’s link is not shown.</Help>
        </div>
      ) : (
        <div>
          <label className={labelClass} htmlFor="menu-href">Address</label>
          <input id="menu-href" className={input} value={draft.href} placeholder="/minisite/fenix-8 or https://…" onChange={(e) => { const href = e.target.value; onChange(current => ({ ...current, href })); }} />
          <Help>A page of this store (starts with /) or another site (starts with https://).</Help>
        </div>
      )}
      <NameTexts prefix="menu" caption="Link text" values={draft.texts} onChange={(update) => onChange(current => ({ ...current, texts: update(current.texts) }))}
        enPlaceholder={draft.mode === "category" ? "The category's name when empty" : undefined}
        otherPlaceholder={draft.mode === "category" ? "The category's name when empty" : "Uses the English text when empty"}
        help={draft.mode === "category" ? "Leave empty to use the category’s own name." : "Required in English for a web address."} />
      <div>
        <label className={labelClass} htmlFor="menu-heading">Under heading</label>
        <select id="menu-heading" className={input} value={draft.groupId} onChange={(e) => { const groupId = e.target.value; onChange(current => ({ ...current, groupId })); }}>
          {headings.map(heading => <option key={heading.id} value={heading.id}>{heading.name}</option>)}
        </select>
        <Help>Moving it to another heading puts it at the end of that heading.</Help>
      </div>
      <Check id="menu-link-hidden" label="Hidden from the menu" checked={draft.hidden} onChange={(hidden) => onChange(current => ({ ...current, hidden }))} help="Customers do not see this link; the page or category itself stays." />
    </div>
  );
}

/** A promo picture of the open menu: picture (upload from PC or a link), title, short text, where it opens, hidden. */
export function PromoFields({ draft, onChange }: { draft: PromoDraft; onChange: Update<PromoDraft> }) {
  return (
    <div className="space-y-5">
      <HomepageImageField label="Picture" value={draft.image} onChange={(image) => onChange(current => ({ ...current, image }))} target="600 × 525 px" aspect="promo" />
      <NameTexts prefix="promo-title" caption="Title" values={draft.title} onChange={(update) => onChange(current => ({ ...current, title: update(current.title) }))} otherPlaceholder="Uses the English title when empty" help="Bold line under the picture." />
      <NameTexts prefix="promo-copy" caption="Short text (optional)" values={draft.copy} onChange={(update) => onChange(current => ({ ...current, copy: update(current.copy) }))} otherPlaceholder="Uses the English text when empty" help="One short line under the title." />
      <div>
        <label className={labelClass} htmlFor="promo-href">Opens</label>
        <input id="promo-href" className={input} value={draft.href} placeholder="/c/promotions, /p/… or https://…" onChange={(e) => { const href = e.target.value; onChange(current => ({ ...current, href })); }} />
        <Help>Where a click on the picture goes.</Help>
      </div>
      <Check id="promo-hidden" label="Hidden from the menu" checked={draft.hidden} onChange={(hidden) => onChange(current => ({ ...current, hidden }))} help="Customers do not see this picture." />
    </div>
  );
}
