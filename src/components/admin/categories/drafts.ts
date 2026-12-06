import type { MenuText } from "./category-api";
import type { Resolved } from "./selection";

// Owner 2026-12-06 (M6): the editor's unsaved values. They live in the screen so the live preview, the breadcrumb
// and the title show them while typing; Save sends them, Cancel drops them.

export interface Texts { en: string; ru: string; kk: string }
/** 0030 (owner 2026-11-25): serial number at packing; null = same as the parent category. */
export type SerialPolicy = "required" | "none" | null;

export interface NodeDraft { type: "node"; en: string; ru: string; kk: string; navVisible: boolean; serialPolicy: SerialPolicy; warrantyMonths: string }
export interface HeadingDraft { type: "heading"; texts: Texts; column: number; hidden: boolean }
export interface LinkDraft { type: "link"; mode: "category" | "href"; category: string; href: string; texts: Texts; groupId: string; hidden: boolean }
export interface PromoDraft { type: "promo"; image: string; title: Texts; copy: Texts; href: string; hidden: boolean }
export type Draft = NodeDraft | HeadingDraft | LinkDraft | PromoDraft;

export const MENU_COLUMNS = [0, 1, 2];
export const MAX_PROMOS = 4;
/** Same rule as the server: a path on this site or an http(s) address. */
export const HREF = /^(\/(?![/\\])[^\s<>"\\]*|https?:\/\/[^\s<>"/\\]+[^\s<>"\\]*)$/;

export const texts = (value: Partial<Record<"en" | "ru" | "kk", string | null>> | null | undefined): Texts =>
  ({ en: value?.en ?? "", ru: value?.ru ?? "", kk: value?.kk ?? "" });

/** Trimmed texts without the empty languages (the stored menu shape). */
export const clean = (values: Texts): MenuText => {
  const out: MenuText = {};
  for (const locale of ["en", "ru", "kk"] as const) { const value = values[locale].trim(); if (value) out[locale] = value; }
  return out;
};

const blankNode: NodeDraft = { type: "node", en: "", ru: "", kk: "", navVisible: true, serialPolicy: null, warrantyMonths: "" };

/** The editor's starting values for what is selected (null for the folder rows, which have no fields). */
export function initialDraft(resolved: Resolved): Draft | null {
  switch (resolved.kind) {
    case "item": case "placement": case "other": case "accessory": case "type": case "series": {
      const node = resolved.kind === "item" ? resolved.item : resolved.kind === "placement" ? resolved.placement : resolved.kind === "accessory" ? resolved.accessory : resolved.node;
      return { type: "node", en: node.name.en, ru: node.name.ru ?? "", kk: node.name.kk ?? "", navVisible: node.navVisible, serialPolicy: node.serialPolicy, warrantyMonths: node.warrantyMonths ? String(node.warrantyMonths) : "" };
    }
    case "new-item": case "new-placement": case "new-accessory": case "new-type": case "new-series":
      return blankNode;
    case "group":
      return { type: "heading", texts: texts(resolved.layout.heading), column: resolved.layout.column, hidden: !!resolved.layout.hidden };
    case "new-group":
      return { type: "heading", texts: texts(null), column: 0, hidden: false };
    case "link":
      return { type: "link", mode: resolved.layout.href !== undefined ? "href" : "category", category: resolved.layout.category ?? "", href: resolved.layout.href ?? "", texts: texts(resolved.layout.label), groupId: resolved.group.id, hidden: !!resolved.layout.hidden };
    case "new-link":
      return { type: "link", mode: "category", category: "", href: "", texts: texts(null), groupId: resolved.group.id, hidden: false };
    case "promo":
      return { type: "promo", image: resolved.promo.image, title: texts(resolved.promo.title), copy: texts(resolved.promo.copy), href: resolved.promo.href, hidden: !!resolved.promo.hidden };
    case "new-promo":
      return { type: "promo", image: "", title: texts(null), copy: texts(null), href: "", hidden: false };
    case "promos": case "others":
      return null;
  }
}

export const sameDraft = (a: Draft | null, b: Draft | null) => JSON.stringify(a) === JSON.stringify(b);

/** The same checks (and messages) the old dialogs ran before saving; null when the draft can be saved. */
export function draftError(draft: Draft, options: { products?: boolean }): string | null {
  switch (draft.type) {
    case "node": return draft.en.trim() ? null : "An English name is required.";
    case "heading": return !options.products && !draft.texts.en.trim() ? "An English heading is required." : null;
    case "link":
      if (draft.mode === "category" && !draft.category) return "Choose the category this link opens.";
      if (draft.mode === "href" && !HREF.test(draft.href.trim())) return "The address must start with / (a page of this store) or https://";
      if (draft.mode === "href" && !clean(draft.texts).en) return "An English text is required for a web address.";
      return null;
    case "promo":
      if (!HREF.test(draft.image.trim())) return "Upload a picture or paste a link that starts with / or https://";
      if (!draft.title.en.trim()) return "An English title is required.";
      if (!HREF.test(draft.href.trim())) return "The link must start with / (a page of this store) or https://";
      return null;
  }
}
