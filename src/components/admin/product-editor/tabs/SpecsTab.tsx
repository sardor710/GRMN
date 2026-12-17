"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, ClipboardPaste, Plus, Trash2 } from "lucide-react";
import type { SpecGroup } from "@/lib/cms/types";
import { Button } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import { BlockScope } from "../BlockScope";
import { TranslationScope } from "../TranslationScope";
import { NO_PRODUCT_CONTENT, VariantContentEditor } from "../VariantContentEditor";
import { Section } from "../Field";
import { SpecPasteDialog } from "../SpecPasteDialog";
import { inputClass, smallInputClass } from "../shared";
import { editVariantBlock, groupsOf, specsOverride } from "../variant-content-state";
import type { ProductEditorState } from "../useProductEditorState";
import { clearOverlayList, moveOverlayRow, removeOverlayRow, type ContentLocale, type LocalizedValue, type OverlayPath, type ProductTranslations } from "../localized-field";
import { TranslationBar, missingClass, useLocalizedFields, type LocaleProps } from "../TranslationBar";

const move = <T,>(list: T[], from: number, to: number): T[] => {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/** Whether `next` keeps every current group and row in place (an append), so existing translations still match. */
const keepsRows = (current: SpecGroup[], next: SpecGroup[]) =>
  current.every((group, g) => next[g] && next[g].title === group.title && group.items.every((item, i) => next[g].items[i]?.label === item.label && next[g].items[i]?.value === item.value));

// Spec groups (plan M3.5): group title + label/value rows, all editable and reorderable. New products start
// empty; "Paste specs" fills them from Excel, a website table or text. M4: the EN | RU | KZ switch shows the same
// rows in each language; RU/KZ edit only the texts, and deleting or moving an English row does the same to RU/KZ.
// English can also be edited per variant (BlockScope): a variant's own rows have no translations.
type Patch = (fn: (groups: SpecGroup[]) => SpecGroup[], translations?: (t: ProductTranslations) => ProductTranslations) => void;

export function SpecsTab({ editor, locale, onLocale }: { editor: ProductEditorState } & LocaleProps) {
  const { form, update } = editor;
  const main = useLocalizedFields(editor, locale);
  const mainPatch: Patch = (fn, translations) =>
    update((previous) => ({ ...previous, specGroups: fn(previous.specGroups), translations: translations ? translations(previous.translations) : previous.translations }));
  const mainPaste = (next: SpecGroup[]) =>
    update((previous) => ({ ...previous, specGroups: next, translations: keepsRows(previous.specGroups, next) ? previous.translations : clearOverlayList(previous.translations, ["specGroups", "specs"]) }));
  return (
    <div>
      <TranslationBar editor={editor} window="specs" locale={locale} onLocale={onLocale} />
      {locale === "en" ? (
        <BlockScope editor={editor} block="specs">
          {(scope) => {
            const variantId = scope.variant?.id;
            if (!variantId) return <SpecsSection key={scope.scopeKey} locale={locale} groups={form.specGroups} get={main.get} set={main.set} patch={mainPatch} onPaste={mainPaste} />;
            const groups = groupsOf(scope.shown);
            const write = (next: SpecGroup[]) => update((previous) => editVariantBlock(previous, variantId, specsOverride(next)));
            return (
              <SpecsSection
                key={scope.scopeKey}
                locale={locale}
                groups={groups}
                get={(path) => ({ value: readSpec(groups, path), fallback: "", missing: false })}
                set={(path, value) => write(writeSpec(groups, path, value))}
                patch={(fn) => write(fn(groups))}
                onPaste={write}
              />
            );
          }}
        </BlockScope>
      ) : (
        <TranslationScope editor={editor} block="specs">
          {(variant) => variant
            ? <VariantContentEditor variant={variant} product={NO_PRODUCT_CONTENT} translation={{ locale, get: main.get, set: main.set }} blocks={["specs"]} onChange={() => undefined} />
            : <SpecsSection locale={locale} groups={form.specGroups} get={main.get} set={main.set} patch={mainPatch} onPaste={mainPaste} />}
        </TranslationScope>
      )}
    </div>
  );
}

const readSpec = (groups: SpecGroup[], path: OverlayPath): string => {
  const [, g, key, r, field] = path as (string | number)[];
  const group = groups[g as number];
  if (!group) return "";
  if (key === "title") return group.title;
  return String((group.items[r as number] as unknown as Record<string, string> | undefined)?.[field as string] ?? "");
};

const writeSpec = (groups: SpecGroup[], path: OverlayPath, value: string): SpecGroup[] => {
  const [, g, key, r, field] = path as (string | number)[];
  return groups.map((group, i) => {
    if (i !== g) return group;
    if (key === "title") return { ...group, title: value };
    return { ...group, items: group.items.map((item, j) => (j === r ? { ...item, [field as string]: value } : item)) };
  });
};

interface SpecsSectionProps {
  locale: ContentLocale;
  groups: SpecGroup[];
  get: (path: OverlayPath) => LocalizedValue;
  set: (path: OverlayPath, value: string) => void;
  patch: Patch;
  onPaste: (next: SpecGroup[]) => void;
}

function SpecsSection({ locale, groups, get, set, patch: patchGroups, onPaste: applyPaste }: SpecsSectionProps) {
  const tr = useTranslations("products");
  const [pasteOpen, setPasteOpen] = useState(false);
  const english = locale === "en";
  const structure = english ? undefined : tr("blocks.structureEnglish");
  const patchItems = (groupIndex: number, fn: (items: SpecGroup["items"]) => SpecGroup["items"], translations?: (t: ProductTranslations) => ProductTranslations) =>
    patchGroups((list) => list.map((group, i) => (i === groupIndex ? { ...group, items: fn(group.items) } : group)), translations);
  const rows = groups.reduce((total, group) => total + group.items.length, 0);

  return (
    <Section
      id="specs"
      title={tr("specs.title")}
      description={rows ? tr("specs.summary", { groups: groups.length, rows }) : tr("specs.empty")}
      actions={
        <>
          <Button size="sm" variant="secondary" onClick={() => setPasteOpen(true)} disabled={!english} title={structure}>
            <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" /> {tr("specs.paste")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => patchGroups((list) => [...list, { title: "", items: [{ label: "", value: "" }] }])} disabled={!english} title={structure}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {tr("specs.addGroup")}
          </Button>
        </>
      }
    >
      {groups.length === 0 ? (
        <div className="grid place-items-center border border-dashed border-[#bfbfbf] bg-white px-6 py-12 text-center">
          <p className="max-w-md text-[14px] text-[#333]">{english ? tr("specs.emptyEnglish") : tr("specs.emptyTranslation")}</p>
          {english && (
            <Button className="mt-4" variant="primary" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste className="h-4 w-4" aria-hidden="true" /> {tr("specs.paste")}
            </Button>
          )}
        </div>
      ) : (
        <ol className="space-y-4">
          {groups.map((group, groupIndex) => {
            const title = get(["specGroups", groupIndex, "title"]);
            return (
            <li key={groupIndex} className="border border-[#d9d9d9] bg-white">
              <div className="flex flex-wrap items-center gap-2 border-b border-[#e5e5e5] bg-[#f7f7f7] px-3 py-2">
                <label className="sr-only" htmlFor={`spec-group-${groupIndex}`}>{tr("specs.groupTitle")}</label>
                <input
                  id={`spec-group-${groupIndex}`}
                  lang={locale}
                  value={title.value}
                  onChange={(event) => set(["specGroups", groupIndex, "title"], event.target.value)}
                  placeholder={english ? tr("specs.groupTitlePlaceholder") : title.fallback}
                  className={cn(inputClass, "h-9 min-w-0 flex-1 basis-56 font-bold", missingClass(title))}
                />
                <span className="text-[12px] text-[#666]">{tr("specs.rowCount", { count: group.items.length })}</span>
                <div className="ml-auto flex items-center">
                  <Button size="icon-sm" variant="ghost" aria-label={tr("specs.moveGroupUp")} title={structure} disabled={!english || groupIndex === 0} onClick={() => patchGroups((list) => move(list, groupIndex, groupIndex - 1), (t) => moveOverlayRow(t, ["specGroups"], groupIndex, groupIndex - 1))}><ArrowUp className="h-4 w-4" /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label={tr("specs.moveGroupDown")} title={structure} disabled={!english || groupIndex === groups.length - 1} onClick={() => patchGroups((list) => move(list, groupIndex, groupIndex + 1), (t) => moveOverlayRow(t, ["specGroups"], groupIndex, groupIndex + 1))}><ArrowDown className="h-4 w-4" /></Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={tr("specs.deleteGroup", { name: group.title || groupIndex + 1 })}
                    title={structure}
                    disabled={!english}
                    className="text-[#c20f2f]"
                    onClick={() => { if (!group.items.some((item) => item.label || item.value) || window.confirm(tr("specs.confirmDeleteGroup", { name: group.title || tr("specs.untitled"), count: group.items.length }))) patchGroups((list) => list.filter((_, i) => i !== groupIndex), (t) => removeOverlayRow(t, ["specGroups"], groupIndex)); }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <ul className="divide-y divide-[#f0f0f0]">
                {group.items.map((item, rowIndex) => {
                  const label = get(["specGroups", groupIndex, "items", rowIndex, "label"]);
                  const value = get(["specGroups", groupIndex, "items", rowIndex, "value"]);
                  return (
                  <li key={rowIndex} className="grid grid-cols-[1fr_auto] gap-2 px-3 py-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] sm:items-center">
                    <input
                      aria-label={tr("specs.labelRow", { row: rowIndex + 1 })}
                      lang={locale}
                      value={label.value}
                      onChange={(event) => set(["specGroups", groupIndex, "items", rowIndex, "label"], event.target.value)}
                      placeholder={english ? tr("specs.label") : label.fallback}
                      className={cn(smallInputClass, "font-medium", missingClass(label))}
                    />
                    <input
                      aria-label={tr("specs.valueRow", { row: rowIndex + 1 })}
                      lang={locale}
                      value={value.value}
                      onChange={(event) => set(["specGroups", groupIndex, "items", rowIndex, "value"], event.target.value)}
                      placeholder={english ? tr("specs.value") : value.fallback}
                      className={cn(smallInputClass, "col-start-1 sm:col-start-auto", missingClass(value))}
                    />
                    <div className="col-start-2 row-span-2 row-start-1 flex sm:col-start-auto items-center self-start sm:row-span-1 sm:row-start-auto sm:self-auto">
                      <Button size="icon-sm" variant="ghost" aria-label={tr("specs.moveRowUp")} title={structure} disabled={!english || rowIndex === 0} onClick={() => patchItems(groupIndex, (items) => move(items, rowIndex, rowIndex - 1), (t) => moveOverlayRow(t, ["specGroups", groupIndex, "items"], rowIndex, rowIndex - 1))}><ArrowUp className="h-3.5 w-3.5" /></Button>
                      <Button size="icon-sm" variant="ghost" aria-label={tr("specs.moveRowDown")} title={structure} disabled={!english || rowIndex === group.items.length - 1} onClick={() => patchItems(groupIndex, (items) => move(items, rowIndex, rowIndex + 1), (t) => moveOverlayRow(t, ["specGroups", groupIndex, "items"], rowIndex, rowIndex + 1))}><ArrowDown className="h-3.5 w-3.5" /></Button>
                      <Button size="icon-sm" variant="ghost" aria-label={tr("specs.deleteRow")} title={structure} disabled={!english} className="text-[#c20f2f]" onClick={() => patchItems(groupIndex, (items) => items.filter((_, i) => i !== rowIndex), (t) => removeOverlayRow(t, ["specGroups", groupIndex, "items"], rowIndex))}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </div>
                  </li>
                  );
                })}
              </ul>
              {english && (
                <div className="px-3 py-2">
                  <Button size="sm" variant="link" onClick={() => patchItems(groupIndex, (items) => [...items, { label: "", value: "" }])}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {tr("specs.addRow")}
                  </Button>
                </div>
              )}
            </li>
            );
          })}
        </ol>
      )}
      <SpecPasteDialog open={pasteOpen} onClose={() => setPasteOpen(false)} existing={groups} onApply={applyPaste} />
    </Section>
  );
}
