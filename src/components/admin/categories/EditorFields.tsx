"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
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
  const t = useTranslations("categories");
  const tc = useTranslations("common");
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
      setMessage(t("fields.machineTranslation"));
    } catch (error) { if (alive.current) setMessage(error instanceof Error ? error.message || t("errors.translateUnavailable") : t("errors.translateFailed")); } finally { if (alive.current) setBusy(false); }
  };
  return (
    <fieldset className="min-w-0">
      <legend className="text-[13px] font-medium text-black">{caption}</legend>
      <div className="mt-2 grid gap-3 @lg:grid-cols-3">
        <div><label className={labelClass} htmlFor={`${prefix}-en`}>{t("fields.english")}</label><input id={`${prefix}-en`} className={input} value={values.en} placeholder={enPlaceholder} onChange={(e) => { const value = e.target.value; onChange(current => ({ ...current, en: value })); }} /></div>
        <div><label className={labelClass} htmlFor={`${prefix}-ru`}>{t("fields.russian")}</label><input id={`${prefix}-ru`} className={input} value={values.ru} placeholder={otherPlaceholder} onChange={(e) => { const value = e.target.value; onChange(current => ({ ...current, ru: value })); }} /></div>
        <div><label className={labelClass} htmlFor={`${prefix}-kk`}>{t("fields.kazakh")}</label><input id={`${prefix}-kk`} className={input} value={values.kk} placeholder={otherPlaceholder} onChange={(e) => { const value = e.target.value; onChange(current => ({ ...current, kk: value })); }} /></div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={() => { void translate(); }} disabled={busy || !values.en.trim()} loading={busy}>{tc("autoTranslate.button")}</Button>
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
  const t = useTranslations("categories.fields");
  const set = <K extends keyof NodeDraft>(field: K, value: NodeDraft[K]) => onChange(current => ({ ...current, [field]: value }));
  return (
    <div className="space-y-5">
      <NameTexts prefix="category" caption={t("name")} help={nameHelp} values={{ en: draft.en, ru: draft.ru, kk: draft.kk }} onChange={(update) => onChange(current => ({ ...current, ...update({ en: current.en, ru: current.ru, kk: current.kk }) }))} otherPlaceholder={t("nameOtherPlaceholder")} />
      {fixedLink && <p className="text-[13px] text-[#595959]">{t.rich("fixedLink", { href: fixedLink, code: (chunks) => <code className="bg-[#f2f2f2] px-1">{chunks}</code> })}</p>}
      {showVisibility && (
        <Check id="category-hidden" label={t("hidden")} checked={!draft.navVisible} onChange={(hidden) => set("navVisible", !hidden)}
          help={t("hiddenHelp")} />
      )}
      {showPolicies && (
        <div className="grid gap-4 @lg:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="category-serial">{t("serial")}</label>
            <select id="category-serial" className={input} value={draft.serialPolicy ?? "inherit"} onChange={(e) => set("serialPolicy", e.target.value === "inherit" ? null : e.target.value === "required" ? "required" : "none")}>
              <option value="inherit">{t("serialInherit")}</option>
              <option value="required">{t("serialRequired")}</option>
              <option value="none">{t("serialNone")}</option>
            </select>
            <Help>{t("serialHelp")}</Help>
          </div>
          <div>
            <label className={labelClass} htmlFor="category-warranty">{t("warranty")}</label>
            <input id="category-warranty" inputMode="numeric" className={input} placeholder={t("warrantyPlaceholder")} value={draft.warrantyMonths} onChange={(e) => set("warrantyMonths", e.target.value.replace(/\D/g, "").slice(0, 3))} />
            <Help>{t("warrantyHelp")}</Help>
          </div>
        </div>
      )}
    </div>
  );
}

function ColumnSelect({ value, onChange }: { value: number; onChange: (column: number) => void }) {
  const t = useTranslations("categories.fields");
  return (
    <div>
      <label className={labelClass} htmlFor="menu-column">{t("column")}</label>
      <select id="menu-column" className={input} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {MENU_COLUMNS.map(index => <option key={index} value={index}>{t("columnOption", { number: index + 1 })}</option>)}
      </select>
      <Help>{t("columnHelp")}</Help>
    </div>
  );
}

/** A heading of a top item's dropdown: text, column, hidden. */
export function HeadingFields({ draft, onChange, products }: { draft: HeadingDraft; onChange: Update<HeadingDraft>; products: boolean }) {
  const t = useTranslations("categories.fields");
  return (
    <div className="space-y-5">
      <NameTexts prefix="menu" caption={t("headingText")} values={draft.texts} onChange={(update) => onChange(current => ({ ...current, texts: update(current.texts) }))} otherPlaceholder={t("textOtherPlaceholder")}
        help={products ? t("headingHelpProducts") : t("headingHelp")} />
      <ColumnSelect value={draft.column} onChange={(column) => onChange(current => ({ ...current, column }))} />
      <Check id="menu-hidden" label={t("hidden")} checked={draft.hidden} onChange={(hidden) => onChange(current => ({ ...current, hidden }))} help={t("headingHiddenHelp")} />
    </div>
  );
}

/** A link under a heading: what it opens (a category or a web address), its text, its heading, hidden. */
export function LinkFields({ draft, onChange, targets, headings, missingCategory }: {
  draft: LinkDraft; onChange: Update<LinkDraft>; targets: MenuTarget[]; headings: { id: string; name: string }[];
  /** The link's stored category no longer exists: keep it selectable as "(deleted)". */
  missingCategory?: string;
}) {
  const t = useTranslations("categories.fields");
  return (
    <div className="space-y-5">
      <fieldset className="space-y-2">
        <legend className={labelClass}>{t("opens")}</legend>
        <label className="flex items-center gap-2 text-[14px] text-black"><input type="radio" name="menu-mode" checked={draft.mode === "category"} onChange={() => onChange(current => ({ ...current, mode: "category" }))} className="h-4 w-4 accent-black" />{t("opensCategory")}</label>
        <label className="flex items-center gap-2 text-[14px] text-black"><input type="radio" name="menu-mode" checked={draft.mode === "href"} onChange={() => onChange(current => ({ ...current, mode: "href" }))} className="h-4 w-4 accent-black" />{t("opensHref")}</label>
      </fieldset>
      {draft.mode === "category" ? (
        <div>
          <label className={labelClass} htmlFor="menu-category">{t("category")}</label>
          <select id="menu-category" className={input} value={draft.category} onChange={(e) => { const category = e.target.value; onChange(current => ({ ...current, category })); }}>
            <option value="">{t("choose")}</option>
            {missingCategory && <option value={missingCategory}>{t("deletedCategory", { key: missingCategory })}</option>}
            {targets.map(target => <option key={target.key} value={target.key}>{t(target.hidden ? "targetHidden" : "target", { name: target.name, slug: target.slug })}</option>)}
          </select>
          <Help>{t("categoryHelp")}</Help>
        </div>
      ) : (
        <div>
          <label className={labelClass} htmlFor="menu-href">{t("address")}</label>
          <input id="menu-href" className={input} value={draft.href} placeholder={t("addressPlaceholder")} onChange={(e) => { const href = e.target.value; onChange(current => ({ ...current, href })); }} />
          <Help>{t("addressHelp")}</Help>
        </div>
      )}
      <NameTexts prefix="menu" caption={t("linkText")} values={draft.texts} onChange={(update) => onChange(current => ({ ...current, texts: update(current.texts) }))}
        enPlaceholder={draft.mode === "category" ? t("categoryNamePlaceholder") : undefined}
        otherPlaceholder={draft.mode === "category" ? t("categoryNamePlaceholder") : t("textOtherPlaceholder")}
        help={draft.mode === "category" ? t("linkHelpCategory") : t("linkHelpHref")} />
      <div>
        <label className={labelClass} htmlFor="menu-heading">{t("underHeading")}</label>
        <select id="menu-heading" className={input} value={draft.groupId} onChange={(e) => { const groupId = e.target.value; onChange(current => ({ ...current, groupId })); }}>
          {headings.map(heading => <option key={heading.id} value={heading.id}>{heading.name}</option>)}
        </select>
        <Help>{t("underHeadingHelp")}</Help>
      </div>
      <Check id="menu-link-hidden" label={t("hidden")} checked={draft.hidden} onChange={(hidden) => onChange(current => ({ ...current, hidden }))} help={t("linkHiddenHelp")} />
    </div>
  );
}

/** A promo picture of the open menu: picture (upload from PC or a link), title, short text, where it opens, hidden. */
export function PromoFields({ draft, onChange }: { draft: PromoDraft; onChange: Update<PromoDraft> }) {
  const t = useTranslations("categories.fields");
  return (
    <div className="space-y-5">
      <HomepageImageField label={t("picture")} value={draft.image} onChange={(image) => onChange(current => ({ ...current, image }))} target="600 × 525 px" aspect="promo" />
      <NameTexts prefix="promo-title" caption={t("promoTitle")} values={draft.title} onChange={(update) => onChange(current => ({ ...current, title: update(current.title) }))} otherPlaceholder={t("titleOtherPlaceholder")} help={t("promoTitleHelp")} />
      <NameTexts prefix="promo-copy" caption={t("promoCopy")} values={draft.copy} onChange={(update) => onChange(current => ({ ...current, copy: update(current.copy) }))} otherPlaceholder={t("textOtherPlaceholder")} help={t("promoCopyHelp")} />
      <div>
        <label className={labelClass} htmlFor="promo-href">{t("opens")}</label>
        <input id="promo-href" className={input} value={draft.href} placeholder={t("promoHrefPlaceholder")} onChange={(e) => { const href = e.target.value; onChange(current => ({ ...current, href })); }} />
        <Help>{t("promoHrefHelp")}</Help>
      </div>
      <Check id="promo-hidden" label={t("hidden")} checked={draft.hidden} onChange={(hidden) => onChange(current => ({ ...current, hidden }))} help={t("promoHiddenHelp")} />
    </div>
  );
}
