"use client";

import { Box, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ProductSpecItem, SpecGroup } from "@/lib/cms/types";
import { useAdminFormat } from "@/lib/admin/format";

// The Specs, Overview and In the box editors. The product tabs and the per-variant content panel
// (VariantContentEditor) both use these, so the two places always edit content the same way.

const addButtonClass =
  "flex items-center gap-1 text-xs uppercase font-bold text-garmin-blue hover:underline";
const rowClass = "flex items-center gap-2 bg-neutral-50 p-2 border border-border rounded-none";
const removeButtonClass = "text-muted-foreground hover:text-garmin-error p-1";

interface SpecsListEditorProps {
  specs: ProductSpecItem[];
  onChange: (specs: ProductSpecItem[]) => void;
  hint: string;
  /** The 1-based group number when several lists share a screen; the row labels then name it. */
  group?: number;
}

/** Flat label/value spec rows with add and remove. */
export function SpecsListEditor({ specs, onChange, hint, group }: SpecsListEditorProps) {
  const t = useTranslations("products");
  const rowLabel = (plain: string, grouped: string, row: number) => (group === undefined ? t(plain, { row }) : t(grouped, { group, row }));
  const update = (index: number, field: "label" | "value", value: string) =>
    onChange(specs.map((spec, i) => (i === index ? { ...spec, [field]: value } : spec)));
  return (
    <>
      <div className="flex items-center justify-between border-b border-border pb-2">
        <p className="text-[13px] text-muted-foreground">{hint}</p>
        {/* i18n-ignore: "New Spec" / "Value" are prefilled EN base content, not interface text */}
        <button type="button" onClick={() => onChange([...specs, { label: "New Spec", value: "Value" }])} className={addButtonClass}>
          <Plus className="h-3.5 w-3.5" />
          <span>{t("blocks.addSpecRow")}</span>
        </button>
      </div>

      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
        {specs.map((spec, idx) => (
          <div key={idx} className={rowClass}>
            <input
              type="text"
              value={spec.label}
              onChange={(e) => update(idx, "label", e.target.value)}
              placeholder={t("blocks.specLabelPlaceholder")}
              aria-label={rowLabel("blocks.specLabel", "blocks.groupSpecLabel", idx + 1)}
              className="w-1/3 h-8 border border-border bg-white px-2.5 text-xs text-black focus:border-black focus:outline-none font-medium rounded-none"
            />
            <input
              type="text"
              value={spec.value}
              onChange={(e) => update(idx, "value", e.target.value)}
              placeholder={t("blocks.specValuePlaceholder")}
              aria-label={rowLabel("blocks.specValue", "blocks.groupSpecValue", idx + 1)}
              className="flex-1 h-8 border border-border bg-white px-2.5 text-xs text-black focus:border-black focus:outline-none rounded-none"
            />
            <button
              type="button"
              onClick={() => onChange(specs.filter((_, i) => i !== idx))}
              aria-label={rowLabel("blocks.removeSpecRow", "blocks.groupRemoveSpecRow", idx + 1)}
              className={removeButtonClass}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

interface SpecGroupsEditorProps {
  groups: SpecGroup[];
  onChange: (groups: SpecGroup[]) => void;
}

/** Grouped specs: a title per section, each with its own spec rows; sections can be added and removed. */
export function SpecGroupsEditor({ groups, onChange }: SpecGroupsEditorProps) {
  const t = useTranslations("products");
  const update = (index: number, change: Partial<SpecGroup>) =>
    onChange(groups.map((group, i) => (i === index ? { ...group, ...change } : group)));
  return (
    <div className="space-y-3">
      {groups.map((group, g) => (
        <div key={g} className="space-y-2 border border-border p-3" data-spec-group={g}>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={group.title}
              onChange={(e) => update(g, { title: e.target.value })}
              placeholder={t("blocks.groupTitlePlaceholder")}
              aria-label={t("blocks.groupTitle", { group: g + 1 })}
              className="flex-1 h-8 border border-border bg-white px-2.5 text-xs font-semibold text-black focus:border-black focus:outline-none rounded-none"
            />
            <button
              type="button"
              onClick={() => onChange(groups.filter((_, i) => i !== g))}
              aria-label={t("blocks.removeGroup", { group: g + 1 })}
              className={removeButtonClass}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <SpecsListEditor
            specs={group.items}
            onChange={(items) => update(g, { items })}
            hint={t("blocks.rowCount", { count: group.items.length })}
            group={g + 1}
          />
        </div>
      ))}
      {/* i18n-ignore: "New Group" is prefilled EN base content */}
      <button type="button" onClick={() => onChange([...groups, { title: "New Group", items: [] }])} className={addButtonClass}>
        <Plus className="h-3.5 w-3.5" />
        <span>{t("blocks.addGroup")}</span>
      </button>
    </div>
  );
}

interface SpecsBlockEditorProps {
  specs: ProductSpecItem[];
  specGroups: SpecGroup[];
  onChange: (next: { specs: ProductSpecItem[]; specGroups: SpecGroup[] }) => void;
  hint: string;
}

/**
 * The whole Specs block: grouped sections when there are any (the flat list is rebuilt from them),
 * otherwise the flat list.
 */
export function SpecsBlockEditor({ specs, specGroups, onChange, hint }: SpecsBlockEditorProps) {
  const t = useTranslations("products");
  if (!specGroups.length) {
    return <SpecsListEditor specs={specs} onChange={(next) => onChange({ specs: next, specGroups })} hint={hint} />;
  }
  const flatten = (groups: SpecGroup[]) => groups.flatMap((g) => g.items.map((i) => ({ label: i.label, value: i.value })));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border border-garmin-control bg-muted px-3 py-2 text-xs text-black">
        <span>
          {t("blocks.groupedSummary", { groups: specGroups.length, rows: specGroups.reduce((n, g) => n + g.items.length, 0) })}
        </span>
        <button
          type="button"
          onClick={() => {
            if (window.confirm(t("blocks.confirmFlat"))) {
              onChange({ specs: flatten(specGroups), specGroups: [] });
            }
          }}
          className="font-semibold underline"
        >
          {t("blocks.useFlat")}
        </button>
      </div>
      <SpecGroupsEditor groups={specGroups} onChange={(groups) => onChange({ specs: flatten(groups), specGroups: groups })} />
    </div>
  );
}

interface InTheBoxEditorProps {
  items: string[];
  onChange: (items: string[]) => void;
}

/** The itemized In the box list with add and remove. */
export function InTheBoxEditor({ items, onChange }: InTheBoxEditorProps) {
  const t = useTranslations("products");
  return (
    <>
      <div className="flex items-center justify-between border-b border-border pb-2">
        <p className="text-[13px] text-muted-foreground">{t("blocks.boxHint")}</p>
        {/* i18n-ignore: "Included Item in Packaging" is prefilled EN base content */}
        <button type="button" onClick={() => onChange([...items, "Included Item in Packaging"])} className={addButtonClass}>
          <Plus className="h-3.5 w-3.5" />
          <span>{t("blocks.addItem")}</span>
        </button>
      </div>

      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
        {items.map((item, idx) => (
          <div key={idx} className={rowClass}>
            <Box className="h-4 w-4 text-garmin-blue shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={item}
              onChange={(e) => onChange(items.map((current, i) => (i === idx ? e.target.value : current)))}
              placeholder={t("blocks.boxPlaceholder")}
              aria-label={t("blocks.boxItem", { row: idx + 1 })}
              className="flex-1 h-8 border border-border bg-white px-2.5 text-xs text-black focus:border-black focus:outline-none rounded-none"
            />
            <button
              type="button"
              onClick={() => onChange(items.filter((_, i) => i !== idx))}
              aria-label={t("blocks.removeItem", { row: idx + 1 })}
              className={removeButtonClass}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

interface OverviewHtmlEditorProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** The Overview tab HTML (sanitized on the server when saved). */
export function OverviewHtmlEditor({ id, label, value, onChange }: OverviewHtmlEditorProps) {
  const t = useTranslations("products");
  const format = useAdminFormat();
  return (
    <div>
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="block text-xs font-semibold text-neutral-600">
          {label}
        </label>
        {value && (
          <button type="button" onClick={() => onChange("")} className="text-xs font-medium text-garmin-error hover:underline">
            {t("blocks.clearOverview")}
          </button>
        )}
      </div>
      <textarea
        id={id}
        rows={4}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("blocks.htmlPlaceholder", { example: "<h2>Headline</h2><p>Text…</p>" })}
        className="mt-1 w-full border border-border bg-white p-3 tabular-nums text-xs text-black focus:border-black focus:outline-none rounded-none"
      />
      <p className="mt-1 text-xs text-muted-foreground">{t("blocks.characters", { count: format.number(value.length) })}</p>
    </div>
  );
}
