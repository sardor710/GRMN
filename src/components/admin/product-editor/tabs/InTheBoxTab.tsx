"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, ImageIcon, Loader2, Plus, Trash2, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import { EditorDialog } from "../EditorDialog";
import { BlockScope } from "../BlockScope";
import { TranslationScope } from "../TranslationScope";
import { NO_PRODUCT_CONTENT, VariantContentEditor } from "../VariantContentEditor";
import { Section } from "../Field";
import { inputClass } from "../shared";
import { uploadImageFile } from "../upload";
import type { InTheBoxItem } from "../editor-state";
import { editVariantBlock } from "../variant-content-state";
import type { ProductEditorState } from "../useProductEditorState";
import { moveOverlayRow, removeOverlayRow, type ContentLocale, type LocalizedValue, type OverlayPath, type ProductTranslations } from "../localized-field";
import { TranslationBar, missingClass, useLocalizedFields, type LocaleProps } from "../TranslationBar";
import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";

const move = <T,>(list: T[], from: number, to: number): T[] => {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

// In the box (plan M3.6): starts empty everywhere; each item is {label, image?}. The photo comes from the
// product's photos or a new upload. M4: the EN | RU | KZ switch shows the same items in each language; RU/KZ edit only
// the names, and deleting or moving an English item does the same to RU/KZ. English can also be edited per variant
// (BlockScope): a variant's list is text only and has no translations.
type Restructure = (fn: (list: InTheBoxItem[]) => InTheBoxItem[], translations?: (t: ProductTranslations) => ProductTranslations) => void;

export function InTheBoxTab({ editor, locale, onLocale }: { editor: ProductEditorState } & LocaleProps) {
  const { form, update } = editor;
  const main = useLocalizedFields(editor, locale);
  const productImages = form.images.map((image) => image.src);
  const mainRestructure: Restructure = (fn, translations) =>
    update((previous) => ({ ...previous, inTheBox: fn(previous.inTheBox), translations: translations ? translations(previous.translations) : previous.translations }));
  return (
    <div>
      <TranslationBar editor={editor} window="box" locale={locale} onLocale={onLocale} />
      {locale === "en" ? (
        <BlockScope editor={editor} block="box">
          {(scope) => {
            const variantId = scope.variant?.id;
            if (!variantId) return <BoxSection key={scope.scopeKey} locale={locale} items={form.inTheBox} photos productImages={productImages} get={main.get} set={main.set} restructure={mainRestructure} />;
            const items: InTheBoxItem[] = scope.shown.inTheBox.map((label) => ({ label }));
            const write = (next: InTheBoxItem[]) => update((previous) => editVariantBlock(previous, variantId, { inTheBox: next.map((item) => item.label) }));
            return (
              <BoxSection
                key={scope.scopeKey}
                locale={locale}
                items={items}
                photos={false}
                productImages={productImages}
                get={(path) => ({ value: items[Number(path[1])]?.label ?? "", fallback: "", missing: false })}
                set={(path, value) => write(items.map((item, i) => (i === Number(path[1]) ? { ...item, label: value } : item)))}
                restructure={(fn) => write(fn(items))}
              />
            );
          }}
        </BlockScope>
      ) : (
        <TranslationScope editor={editor} block="box">
          {(variant) => variant
            ? <VariantContentEditor variant={variant} product={NO_PRODUCT_CONTENT} translation={{ locale, get: main.get, set: main.set }} blocks={["box"]} onChange={() => undefined} />
            : <BoxSection locale={locale} items={form.inTheBox} photos productImages={productImages} get={main.get} set={main.set} restructure={mainRestructure} />}
        </TranslationScope>
      )}
    </div>
  );
}

interface BoxSectionProps {
  locale: ContentLocale;
  items: InTheBoxItem[];
  /** The main model's items can have a photo each; a variant's list is text only. */
  photos: boolean;
  productImages: string[];
  get: (path: OverlayPath) => LocalizedValue;
  set: (path: OverlayPath, value: string) => void;
  restructure: Restructure;
}

function BoxSection({ locale, items, photos, productImages, get, set, restructure }: BoxSectionProps) {
  const tr = useTranslations("products");
  const english = locale === "en";
  const structure = english ? undefined : tr("blocks.structureEnglish");
  const setItems = (next: InTheBoxItem[]) => restructure(() => next);
  const [picking, setPicking] = useState<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const patch = (index: number, value: Partial<InTheBoxItem>) =>
    setItems(items.map((item, i) => {
      if (i !== index) return item;
      const merged = { ...item, ...value };
      return merged.image ? merged : { label: merged.label };
    }));
  const add = () => {
    setItems([...items, { label: "" }]);
    window.setTimeout(() => listRef.current?.querySelector<HTMLInputElement>("li:last-child input")?.focus(), 0);
  };

  return (
    <Section
      id="in-the-box"
      title={tr("inTheBox.title")}
      description={tr("inTheBox.description")}
      actions={items.length > 0 ? <Button size="sm" variant="outline" onClick={add} disabled={!english} title={structure}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> {tr("inTheBox.addItem")}</Button> : undefined}
    >
      {items.length === 0 ? (
        <div className="grid place-items-center border border-dashed border-[#bfbfbf] bg-white px-6 py-12 text-center">
          <p className="max-w-md text-[14px] text-[#333]">{english ? tr("inTheBox.emptyEnglish") : tr("inTheBox.emptyTranslation")}</p>
          {english && <Button className="mt-4" variant="primary" onClick={add}><Plus className="h-4 w-4" aria-hidden="true" /> {tr("inTheBox.addFirst")}</Button>}
        </div>
      ) : (
        <ol ref={listRef} className="divide-y divide-[#f0f0f0] border border-[#d9d9d9] bg-white">
          {items.map((item, index) => {
            const label = get(["inTheBox", index]);
            return (
            <li key={index} className="flex items-center gap-3 px-3 py-2">
              {photos && <button
                type="button"
                disabled={!english}
                title={structure}
                onClick={() => setPicking(index)}
                aria-label={tr(item.image ? "inTheBox.changePhoto" : "inTheBox.addPhoto", { name: item.label || tr("inTheBox.itemFallback", { number: index + 1 }) })}
                className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden border border-[#d9d9d9] bg-[#fafafa] text-[#8c8c8c] enabled:hover:border-black disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              >
                {item.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- admin preview of uploaded/imported paths
                  <img src={item.image} alt="" className="h-full w-full object-contain p-1" />
                ) : (
                  <ImageIcon className="h-5 w-5" aria-hidden="true" />
                )}
              </button>}
              <div className="min-w-0 flex-1">
                <label className="sr-only" htmlFor={`box-item-${index}`}>{tr("inTheBox.item", { number: index + 1 })}</label>
                <input
                  id={`box-item-${index}`}
                  lang={locale}
                  value={label.value}
                  onChange={(event) => set(["inTheBox", index], event.target.value)}
                  placeholder={english ? tr("inTheBox.placeholder") : label.fallback}
                  className={cn(inputClass, english && !item.label.trim() && "border-[#c20f2f]", missingClass(label))}
                />
              </div>
              <div className="flex shrink-0 items-center">
                <Button size="icon-sm" variant="ghost" aria-label={tr("blocks.moveUp")} title={structure} disabled={!english || index === 0} onClick={() => restructure((list) => move(list, index, index - 1), (t) => moveOverlayRow(t, ["inTheBox"], index, index - 1))}><ArrowUp className="h-4 w-4" /></Button>
                <Button size="icon-sm" variant="ghost" aria-label={tr("blocks.moveDown")} title={structure} disabled={!english || index === items.length - 1} onClick={() => restructure((list) => move(list, index, index + 1), (t) => moveOverlayRow(t, ["inTheBox"], index, index + 1))}><ArrowDown className="h-4 w-4" /></Button>
                <Button size="icon-sm" variant="ghost" aria-label={tr("inTheBox.delete", { name: item.label || tr("inTheBox.itemFallback", { number: index + 1 }) })} title={structure} disabled={!english} className="text-[#c20f2f]" onClick={() => restructure((list) => list.filter((_, i) => i !== index), (t) => removeOverlayRow(t, ["inTheBox"], index))}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </li>
            );
          })}
        </ol>
      )}
      <ItemPhotoDialog
        open={picking !== null}
        item={picking !== null ? items[picking] : undefined}
        images={productImages}
        onClose={() => setPicking(null)}
        onChoose={(src) => { if (picking !== null) patch(picking, { image: src }); setPicking(null); }}
      />
    </Section>
  );
}

function ItemPhotoDialog({ open, item, images, onClose, onChoose }: { open: boolean; item?: InTheBoxItem; images: string[]; onClose: () => void; onChoose: (src: string | undefined) => void }) {
  const tr = useTranslations("products");
  const errorText = useAdminErrorText();
  const tc = useTranslations("common");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError("");
    try { onChoose(await uploadImageFile(file)); }
    catch (reason) { setError(errorText(reason, tr("blocks.uploadFailed"))); }
    finally { setBusy(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  return (
    <EditorDialog
      open={open}
      onClose={() => { setError(""); onClose(); }}
      title={tr("inTheBox.photoTitle")}
      subtitle={item?.label ? tr("inTheBox.photoFor", { name: item.label }) : undefined}
      footer={
        <>
          {item?.image && <Button variant="ghost" className="mr-auto text-[#c20f2f]" onClick={() => onChoose(undefined)}><X className="h-3.5 w-3.5" aria-hidden="true" /> {tr("inTheBox.removePhoto")}</Button>}
          <Button variant="ghost" onClick={onClose}>{tc("actions.cancel")}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" id="box-item-upload" onChange={(event) => upload(event.target.files?.[0])} />
          <Button variant="secondary" loading={busy} onClick={() => fileRef.current?.click()}>
            {!busy && <UploadCloud className="h-4 w-4" aria-hidden="true" />} {tr("inTheBox.uploadPhoto")}
          </Button>
          {busy && <span className="ml-3 inline-flex items-center gap-1 text-[12px] text-[#666]"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> {tr("fields.uploading")}</span>}
          {error && <p role="alert" className="mt-2 text-[13px] text-[#c20f2f]">{error}</p>}
        </div>
        <div>
          <p className="mb-2 text-[12px] font-bold text-black">{tr("inTheBox.pickPhoto")}</p>
          {images.length === 0 ? (
            <p className="text-[13px] text-[#666]">{tr("inTheBox.noPhotos")}</p>
          ) : (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {images.map((src) => (
                <li key={src}>
                  <button
                    type="button"
                    onClick={() => onChoose(src)}
                    aria-pressed={item?.image === src}
                    className={cn("block aspect-square w-full border bg-white p-1 hover:border-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black", item?.image === src ? "border-2 border-black" : "border-[#d9d9d9]")}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of uploaded/imported paths */}
                    <img src={src} alt="" loading="lazy" className="h-full w-full object-contain" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </EditorDialog>
  );
}
