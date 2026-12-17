// PostgreSQL catalog variants ({ options: { "Case Size": "41 mm", … } }) → the option/variant model the
// garmin.com-style VariantPicker renders, so both catalog backends show the same pickers.

const slug = (s) =>
  String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';

/** `items` in the order `known` lists them (by `keyOf`); items `known` lacks keep their own order after those. Stable. */
const inOrder = (items, known, keyOf) => {
  const rank = (item) => {
    const index = known.findIndex((k) => keyOf(item) === k);
    return index < 0 ? known.length : index;
  };
  return items.map((item, index) => ({ item, index })).sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index).map((x) => x.item);
};

const isColorName = (name) => /colou?r/i.test(name);

/**
 * @param {{ variants: { id: string, sku: string, name: string, options: Record<string, string>, availability: string, gallery?: { url: string }[] }[], selectedVariantId?: string }} detail
 * @returns {{ options: object[], variants: object[] } | undefined} undefined when the product has no choices to make
 */
export function commerceVariantModel(detail) {
  const source = Array.isArray(detail?.variants) ? detail.variants : [];
  if (source.length < 2) return undefined;

  const names = [];
  for (const v of source) for (const name of Object.keys(v.options || {})) if (!names.includes(name)) names.push(name);
  if (!names.length) return undefined;
  // Owner 2026-12-17: options and their values show in the order the admin wrote them (`option_values.position`,
  // delivered as `detail.options`), not in the order the variants list them (default variant first, then by id).
  const definitions = Array.isArray(detail?.options) ? detail.options : [];
  const definitionOf = (key) => definitions.find((d) => d.key === key || d.name === key);
  if (definitions.length) names.splice(0, names.length, ...inOrder(names, definitions.map((d) => d.key), (key) => definitionOf(key)?.key));
  // PostgreSQL variants key options by their stable key; optionNames gives the display name.
  const display = (key) => detail?.optionNames?.[key] || key;

  const options = names.map((key) => {
    const name = key;
    const optionId = `opt-${slug(name)}`;
    const labels = [];
    for (const v of source) {
      const label = v.options?.[name];
      if (label && !labels.includes(label)) labels.push(label);
    }
    const stored = definitionOf(name)?.values?.map((v) => v.label) ?? [];
    const values = (stored.length ? inOrder(labels, stored, (label) => label) : labels).map((label) => {
      // garmin.com shows each color as a photo of the watch in that color.
      const owner = source.find((v) => v.options?.[name] === label && v.gallery?.length);
      const value = { id: `${optionId}-${slug(label)}`, key: label, label };
      if ((isColorName(name) || isColorName(display(name))) && owner) value.swatchImage = owner.gallery[0].url;
      return value;
    });
    const swatch = (isColorName(name) || isColorName(display(name))) && values.every((v) => v.swatchImage);
    return { id: optionId, key: slug(name), name: display(name), display: swatch ? 'swatch' : 'buttons', values };
  });

  const selected = detail.selectedVariantId || source[0].id;
  const variants = source.map((v) => {
    const selections = {};
    for (const [index, o] of options.entries()) {
      const label = v.options?.[names[index]];
      const value = o.values.find((x) => x.label === label);
      if (value) selections[o.id] = value.id;
    }
    return {
      id: v.id,
      sku: v.sku,
      title: v.name,
      selections,
      price: 0,
      // The server cart decides availability; every listed variant can be chosen, like garmin.com.
      stock: v.availability === 'available' ? 1 : 0,
      status: 'active',
      isDefault: v.id === selected,
      imageIds: [],
    };
  });
  return { options, variants };
}
