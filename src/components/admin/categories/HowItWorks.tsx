import type { Tab } from "./selection";

const GUIDES: Record<Tab, { title: string; lines: string[] }> = {
  menu: {
    title: "How the menu works",
    lines: [
      "Top items are the words in the black menu bar of the store (Smartwatches, Sports & Fitness…).",
      "Opening a top item shows its dropdown: headings in up to three columns, links under each heading. The Products heading lists the item’s subcategories.",
      "Pick any row on the left to edit it. Your changes show in the live preview at once; nothing changes in the store until you press Save.",
    ],
  },
  accessories: {
    title: "How accessories work",
    lines: [
      "Accessory categories (Bands, Chargers…) group accessory products.",
      "Types inside them (band sizes, charger types) say what fits what: a watch links to a type in the product editor’s Accessories & compatibility tab.",
      "Pick a row on the left to rename, reorder or delete it; press Save to apply.",
    ],
  },
  series: {
    title: "How series work",
    lines: [
      "Series (fēnix, Forerunner, MARQ…) are the options of the Series filter on category pages.",
      "They are not shown in the menu; the order here is the order of the filter.",
      "Pick a row on the left to rename, reorder or delete it; press Save to apply.",
    ],
  },
};

/** The editor pane when nothing is selected: a three-line guide. */
export function HowItWorks({ tab }: { tab: Tab }) {
  const guide = GUIDES[tab];
  return (
    <section aria-labelledby="categories-guide" className="border border-[#d9d9d9] bg-white p-5">
      <h2 id="categories-guide" className="text-[16px] font-medium uppercase tracking-[0.04em] text-black">{guide.title}</h2>
      <ol className="mt-3 space-y-2 text-[14px] text-black">
        {guide.lines.map((line, index) => (
          <li key={index} className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-black text-[12px] font-medium text-white">{index + 1}</span>
            <span className="pt-0.5">{line}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
