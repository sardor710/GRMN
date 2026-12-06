import test from "node:test";
import assert from "node:assert/strict";
import {
  getLocalizedField,
  setLocalizedField,
  removeOverlayRow,
  moveOverlayRow,
  toTranslatableRecord,
  savedTranslations,
  adoptLegacySpecOverlay,
  translationErrorTarget,
  windowPaths,
  windowMissing,
} from "../../src/components/admin/product-editor/localized-field.ts";
import { blankForm, buildCommand, formFromPayload } from "../../src/components/admin/product-editor/editor-state.ts";

// M4 T4.3: the EN | RU | KZ switch in the product editor reads and writes the `translations` overlay
// (PRODUCT_SPEC in src/i18n/translate-record.js) through one path-based helper.

const form = (patch = {}) => ({
  ...blankForm(),
  name: "fēnix 8",
  description: "Multisport GPS watch",
  overviewHtml: "<p>Built for adventure</p>",
  specGroups: [
    { title: "General", items: [{ label: "Weight", value: "70 g" }, { label: "Lens", value: "Sapphire" }, { label: "Strap", value: "22 mm" }] },
    { title: "Battery", items: [{ label: "Smartwatch", value: "Up to 16 days" }] },
  ],
  inTheBox: [{ label: "Watch" }, { label: "Charging cable", image: "/cable.jpg" }, { label: "Manual" }],
  variants: [
    { id: "v-1", sku: "010-1", title: "47 mm, Slate", price: 1, stock: 0, imageIds: [], isDefault: true, status: "active", selections: {}, content: { overviewHtml: "<p>Slate only</p>", inTheBox: ["Watch", "Extra strap"] } },
    { id: "v-2", sku: "010-2", title: "51 mm, Titanium", price: 1, stock: 0, imageIds: [], isDefault: false, status: "active", selections: {} },
  ],
  options: [{ id: "opt-size", name: "Case size", display: "buttons", values: [{ id: "val-47", label: "47 mm" }] }],
  seoTitle: "fēnix 8 – Garmin",
  seoDescription: "",
  translations: {},
  ...patch,
});

test("en reads and writes the base field", () => {
  const state = form();
  assert.deepEqual(getLocalizedField(state, "en", ["name"]), { value: "fēnix 8", fallback: "", missing: false });
  assert.equal(getLocalizedField(state, "en", ["specGroups", 1, "items", 0, "value"]).value, "Up to 16 days");
  assert.equal(getLocalizedField(state, "en", ["inTheBox", 1]).value, "Charging cable");
  assert.equal(getLocalizedField(state, "en", ["variantTitles", "v-2"]).value, "51 mm, Titanium");
  assert.equal(getLocalizedField(state, "en", ["variants", "v-1", "content", "inTheBox", 1]).value, "Extra strap");

  const next = setLocalizedField(state, "en", ["specGroups", 0, "items", 1, "value"], "Sapphire crystal");
  assert.equal(next.specGroups[0].items[1].value, "Sapphire crystal");
  assert.equal(state.specGroups[0].items[1].value, "Sapphire", "the input state is not mutated");
  assert.deepEqual(next.translations, {}, "EN never touches the overlay");
  const box = setLocalizedField(state, "en", ["inTheBox", 1], "USB-C cable");
  assert.deepEqual(box.inTheBox[1], { label: "USB-C cable", image: "/cable.jpg" }, "the item photo is kept");
  assert.equal(setLocalizedField(state, "en", ["variantTitles", "v-2"], "51 mm").variants[1].title, "51 mm");
  assert.equal(setLocalizedField(state, "en", ["name"], "fēnix 8 Pro").name, "fēnix 8 Pro");
});

test("ru reads overlay and reports missing with English fallback", () => {
  const state = form({ translations: { ru: { name: "фēnix 8", specGroups: [{ items: [{ label: "Вес" }] }] } } });
  assert.deepEqual(getLocalizedField(state, "ru", ["name"]), { value: "фēnix 8", fallback: "fēnix 8", missing: false });
  assert.deepEqual(getLocalizedField(state, "ru", ["description"]), { value: "", fallback: "Multisport GPS watch", missing: true });
  assert.deepEqual(getLocalizedField(state, "ru", ["specGroups", 0, "items", 0, "value"]), { value: "", fallback: "70 g", missing: true });
  assert.equal(getLocalizedField(state, "ru", ["specGroups", 0, "items", 0, "label"]).value, "Вес");
  // A blank English source is not "missing" in RU: there is nothing to translate.
  assert.equal(getLocalizedField(state, "kk", ["seoDescription"]).missing, false);
  assert.equal(windowMissing(state, "ru", "general"), true);
  assert.equal(windowMissing(form({ translations: { ru: { name: "a", description: "b" } } }), "ru", "general"), false);
});

test("setLocalizedField does not copy source into overlay", () => {
  const state = form();
  const next = setLocalizedField(state, "ru", ["specGroups", 1, "items", 0, "value"], "До 16 дней");
  assert.deepEqual(next.translations, { ru: { specGroups: [{}, { items: [{ value: "До 16 дней" }] }] } });
  assert.deepEqual(next.specGroups, state.specGroups, "English is untouched");
  const box = setLocalizedField(state, "kk", ["inTheBox", 2], "Нұсқаулық");
  assert.deepEqual(box.translations, { kk: { inTheBox: ["", "", "Нұсқаулық"] } }, "earlier rows stay blank (= English fallback), never copies");
  const title = setLocalizedField(state, "ru", ["variantTitles", "v-1"], "47 мм, Сланец");
  assert.deepEqual(title.translations, { ru: { variantTitles: { "v-1": "47 мм, Сланец" } } });
  assert.equal(title.variants[0].title, "47 mm, Slate");
});

test("clearing ru removes the overlay key", () => {
  let state = form({ translations: { ru: { name: "Имя", description: "Описание", inTheBox: ["Часы", "Кабель"] } } });
  state = setLocalizedField(state, "ru", ["name"], "");
  assert.deepEqual(state.translations.ru, { description: "Описание", inTheBox: ["Часы", "Кабель"] });
  state = setLocalizedField(state, "ru", ["inTheBox", 1], "");
  assert.deepEqual(state.translations.ru.inTheBox, ["Часы"], "a trailing blank row is trimmed");
  state = setLocalizedField(state, "ru", ["description"], "");
  state = setLocalizedField(state, "ru", ["inTheBox", 0], "");
  // The locale object stays (sent as `ru: {}`), so the save deletes the stored RU row instead of keeping it.
  assert.deepEqual(state.translations, { ru: { inTheBox: [] } });
  const whitespace = setLocalizedField(form({ translations: { kk: { name: "Атауы" } } }), "kk", ["name"], "   ");
  assert.deepEqual(whitespace.translations, { kk: {} });
});

test("variant content paths (variants.<id>.content.overviewHtml) round-trip", () => {
  const path = ["variants", "v-1", "content", "overviewHtml"];
  const state = form();
  assert.deepEqual(getLocalizedField(state, "ru", path), { value: "", fallback: "<p>Slate only</p>", missing: true });
  const next = setLocalizedField(state, "ru", path, "<p>Только сланец</p>");
  assert.deepEqual(next.translations, { ru: { variants: { "v-1": { content: { overviewHtml: "<p>Только сланец</p>" } } } } });
  assert.equal(getLocalizedField(next, "ru", path).value, "<p>Только сланец</p>");
  const en = setLocalizedField(state, "en", path, "<p>Slate</p>");
  assert.equal(en.variants[0].content.overviewHtml, "<p>Slate</p>");
  assert.equal(en.variants[1].content, undefined, "other variants untouched");
  const cleared = setLocalizedField(next, "ru", path, "");
  assert.deepEqual(cleared.translations, { ru: { variants: { "v-1": { content: {} } } } }, "the variants key stays, so the save clears stored variant overlays");
});

test("legacy flat specs overlay is read as group 0", () => {
  // A product whose English came from a flat `specs` list is shown as one "General" group (specGroupsFrom).
  const legacy = formFromPayload({
    name: "Edge 1050", specs: [{ label: "Weight", value: "160 g" }, { label: "Screen", value: "3.5 in" }],
    translations: { ru: { specs: [{ label: "Вес", value: "160 г" }, { label: "Экран" }] } },
  });
  assert.equal(legacy.specGroups.length, 1);
  assert.equal(getLocalizedField(legacy, "ru", ["specGroups", 0, "items", 0, "label"]).value, "Вес");
  assert.equal(getLocalizedField(legacy, "ru", ["specGroups", 0, "items", 1, "label"]).value, "Экран");
  assert.equal(getLocalizedField(legacy, "ru", ["specGroups", 0, "items", 1, "value"]).missing, true);
  // Even without the load-time adoption, the reader falls back to the flat overlay by flat index.
  const raw = form({ translations: { kk: { specs: [{ label: "Салмағы" }, {}, {}, { value: "16 күнге дейін" }] } } });
  assert.equal(getLocalizedField(raw, "kk", ["specGroups", 0, "items", 0, "label"]).value, "Салмағы");
  assert.equal(getLocalizedField(raw, "kk", ["specGroups", 1, "items", 0, "value"]).value, "16 күнге дейін");
  // Writing adopts the flat rows into specGroups first, so the save (which sends specGroups) keeps every row.
  const written = setLocalizedField(raw, "kk", ["specGroups", 0, "items", 1, "label"], "Әйнек");
  assert.equal(getLocalizedField(written, "kk", ["specGroups", 0, "items", 0, "label"]).value, "Салмағы");
  assert.equal(getLocalizedField(written, "kk", ["specGroups", 1, "items", 0, "value"]).value, "16 күнге дейін");
  assert.equal(getLocalizedField(written, "kk", ["specGroups", 0, "items", 1, "label"]).value, "Әйнек");
  assert.deepEqual(adoptLegacySpecOverlay({ ru: { specGroups: [{ title: "Общие" }], specs: [{ label: "x" }] } }, raw.specGroups), { ru: { specGroups: [{ title: "Общие" }] } }, "an existing grouped overlay wins and the stale flat list is dropped (review 2026-12-06)");
  assert.equal("specs" in (legacy.translations.ru ?? {}), false, "after adoption the flat list is gone, so it cannot drift");
});

test("removeOverlayRow keeps ru aligned after deleting an English spec row", () => {
  const translations = { ru: { specGroups: [{ items: [{ label: "Вес" }, { label: "Стекло" }, { label: "Ремешок" }] }] }, kk: { name: "x" } };
  const next = removeOverlayRow(translations, ["specGroups", 0, "items"], 1);
  assert.deepEqual(next.ru.specGroups[0].items, [{ label: "Вес" }, { label: "Ремешок" }]);
  assert.deepEqual(next.kk, { name: "x" }, "a locale without that list is unchanged");
  assert.deepEqual(translations.ru.specGroups[0].items.length, 3, "input not mutated");
  assert.deepEqual(removeOverlayRow(translations, ["specGroups", 0, "items"], 7), translations, "an index past the overlay is a no-op");
  assert.deepEqual(removeOverlayRow({ ru: { inTheBox: ["a", "b"] } }, ["inTheBox"], 0), { ru: { inTheBox: ["b"] } });
  assert.deepEqual(removeOverlayRow({ ru: { specGroups: [{ title: "A" }, { title: "B" }] } }, ["specGroups"], 0), { ru: { specGroups: [{ title: "B" }] } });
});

test("moveOverlayRow keeps kk aligned after reordering", () => {
  const translations = { kk: { inTheBox: ["Сағат", "Кабель", "Нұсқаулық"] }, ru: { inTheBox: ["Часы"] } };
  const next = moveOverlayRow(translations, ["inTheBox"], 0, 2);
  assert.deepEqual(next.kk.inTheBox, ["Кабель", "Нұсқаулық", "Сағат"]);
  // RU only has row 0: moving it to 2 pads the overlay so the translation follows its English row.
  assert.deepEqual(next.ru.inTheBox, ["", "", "Часы"]);
  const groups = moveOverlayRow({ kk: { specGroups: [{ title: "Жалпы" }, { title: "Батарея" }] } }, ["specGroups"], 1, 0);
  assert.deepEqual(groups.kk.specGroups, [{ title: "Батарея" }, { title: "Жалпы" }]);
});

test("toTranslatableRecord matches the document editor shape", () => {
  const state = form({ translations: { ru: { name: "Имя" } } });
  const record = toTranslatableRecord(state);
  assert.deepEqual(Object.keys(record).sort(), ["description", "inTheBox", "name", "options", "overviewHtml", "priceSuffix", "seoDescription", "seoTitle", "specGroups", "translations", "variants"].sort());
  assert.deepEqual(record.inTheBox, ["Watch", "Charging cable", "Manual"], "labels as strings, in form order");
  assert.deepEqual(record.specGroups, state.specGroups);
  assert.deepEqual(record.variants, [
    { id: "v-1", title: "47 mm, Slate", content: { overviewHtml: "<p>Slate only</p>", inTheBox: ["Watch", "Extra strap"] } },
    { id: "v-2", title: "51 mm, Titanium" },
  ]);
  assert.deepEqual(record.options, state.options, "option names and value labels are translated too, as before");
  assert.deepEqual(record.translations, { ru: { name: "Имя" } });
});

test("the save drops overlay rows for English rows the save drops, and always sends the overlay", () => {
  const state = form({
    specGroups: [
      { title: "General", items: [{ label: "Weight", value: "70 g" }, { label: " ", value: "" }, { label: "Strap", value: "22 mm" }] },
      { title: "Empty", items: [{ label: "", value: "" }] },
      { title: "Battery", items: [{ label: "Smartwatch", value: "16 days" }] },
    ],
    translations: { ru: { specGroups: [{ items: [{ label: "Вес" }, { label: "?" }, { label: "Ремешок" }] }, { title: "Пусто" }, { title: "Батарея" }] } },
  });
  const saved = savedTranslations(state);
  assert.deepEqual(saved.ru.specGroups, [{ items: [{ label: "Вес" }, { label: "Ремешок" }] }, { title: "Батарея" }]);
  const command = buildCommand({ id: "p", version: 2, translations: { ru: { name: "stale" } } }, state, false);
  assert.deepEqual(command.translations, saved, "the form's overlay replaces the stale GET copy");
  assert.equal(command.specGroups.length, 2);
  assert.equal(buildCommand({}, form(), true).translations, undefined, "a new product without translations sends none");
  assert.deepEqual(buildCommand({ translations: { ru: { name: "x" } } }, form({ translations: { ru: {} } }), false).translations, { ru: {} });
});

test("a translations save error names the locale and the tab that owns the field", () => {
  assert.deepEqual(translationErrorTarget("Check the form: Invalid translations: translations.kk.name is longer than 300 characters"), { locale: "kk", tab: "general" });
  assert.deepEqual(translationErrorTarget("Invalid translations: translations.ru.specGroups[0].items[2].value is longer than 500 characters"), { locale: "ru", tab: "specs" });
  assert.deepEqual(translationErrorTarget("translations.ru.inTheBox[3] is longer"), { locale: "ru", tab: "box" });
  assert.deepEqual(translationErrorTarget("translations.kk.variants.v-1.content.overviewHtml"), { locale: "kk", tab: "variants" });
  assert.deepEqual(translationErrorTarget("translations.kk.variantTitles.v-1"), { locale: "kk", tab: "variants" });
  assert.deepEqual(translationErrorTarget("translations.ru.seoTitle is longer"), { locale: "ru", tab: "seo" });
  assert.deepEqual(translationErrorTarget("translations.ru.overviewHtml is longer"), { locale: "ru", tab: "overview" });
  assert.equal(translationErrorTarget("A SKU already belongs to another product."), null);
});

test("each window lists the overlay paths it shows", () => {
  const state = form();
  assert.deepEqual(windowPaths(state, "general"), [["name"], ["description"]]);
  assert.deepEqual(windowPaths(state, "box"), [["inTheBox", 0], ["inTheBox", 1], ["inTheBox", 2]]);
  assert.equal(windowPaths(state, "specs").length, 2 + (3 + 1) * 2, "group titles plus label and value per row");
  assert.deepEqual(windowPaths(state, "variants"), [
    ["variantTitles", "v-1"], ["variants", "v-1", "content", "overviewHtml"], ["variants", "v-1", "content", "inTheBox", 0], ["variants", "v-1", "content", "inTheBox", 1],
    ["variantTitles", "v-2"],
  ]);
});

test("loading drops overlay rows of blank in-the-box items, like the English list", () => {
  const loaded = formFromPayload({ name: "x", inTheBox: ["Watch", "  ", { label: "Cable" }], translations: { kk: { inTheBox: ["Сағат", "?", "Кабель"] }, de: { name: "ignored" } } });
  assert.deepEqual(loaded.inTheBox.map(item => item.label), ["Watch", "Cable"]);
  assert.deepEqual(loaded.translations, { kk: { inTheBox: ["Сағат", "Кабель"] } });
});

test("deleting a row of a variant's own content in EN deletes it from that variant's overlays", async () => {
  const { alignVariantContentOverlay, removedIndex } = await import("../../src/components/admin/product-editor/localized-field.ts");
  assert.equal(removedIndex(["a", "b", "c"], ["a", "c"]), 1);
  assert.equal(removedIndex(["a", "b", "c"], ["a", "b"]), 2);
  assert.equal(removedIndex(["a", "b"], ["a", "b", "c"]), -1);
  const translations = { ru: { variants: { "v-1": { content: { inTheBox: ["Часы", "Ремешок", "Кабель"], specGroups: [{ title: "Общие", items: [{ label: "Вес" }, { label: "Стекло" }] }] } } } } };
  const box = alignVariantContentOverlay(translations, "v-1", { inTheBox: ["Watch", "Strap", "Cable"] }, { inTheBox: ["Watch", "Cable"] });
  assert.deepEqual(box.ru.variants["v-1"].content.inTheBox, ["Часы", "Кабель"]);
  const groups = [{ title: "General", items: [{ label: "Weight", value: "1" }, { label: "Lens", value: "2" }] }];
  const rows = alignVariantContentOverlay(translations, "v-1", { specGroups: groups }, { specGroups: [{ title: "General", items: [groups[0].items[1]] }] });
  assert.deepEqual(rows.ru.variants["v-1"].content.specGroups[0].items, [{ label: "Стекло" }]);
  assert.deepEqual(alignVariantContentOverlay(translations, "v-1", { inTheBox: ["a"] }, { inTheBox: ["b"] }), translations, "an edit is not a deletion");
});

test("savedTranslations rebuilds the flat RU specs from the groups, row for row with the English flat list", async () => {
  const { savedTranslations } = await import("../../src/components/admin/product-editor/localized-field.ts");
  const state = form({
    specGroups: [{ title: "General", items: [{ label: "Weight", value: "160 g" }, { label: "", value: "" }, { label: "Screen", value: "3.5 in" }] }, { title: "Battery", items: [{ label: "Life", value: "16 days" }] }],
    translations: { ru: { specGroups: [{ title: "Общие", items: [{ label: "Вес", value: "160 г" }, {}, { label: "Экран" }] }, { title: "Батарея", items: [{ value: "16 дней" }] }], specs: [{ label: "stale" }] } },
  });
  const saved = savedTranslations(state);
  // English saves specs = [Weight, Screen, Life] (blank row dropped); RU flat follows it exactly.
  assert.deepEqual(saved.ru.specs, [{ label: "Вес", value: "160 г" }, { label: "Экран" }, { value: "16 дней" }]);
  assert.equal(saved.ru.specGroups[0].items.length, 2, "the blank row is dropped from the groups too");
});
