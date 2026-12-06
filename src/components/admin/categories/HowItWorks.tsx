import { useTranslations } from "next-intl";
import type { Tab } from "./selection";

/** Each tab's guide: categories.guide.<tab>.title and three lines. */
const LINES = ["line1", "line2", "line3"] as const;

/** The editor pane when nothing is selected: a three-line guide. */
export function HowItWorks({ tab }: { tab: Tab }) {
  const t = useTranslations(`categories.guide.${tab}`);
  return (
    <section aria-labelledby="categories-guide" className="border border-[#d9d9d9] bg-white p-5">
      <h2 id="categories-guide" className="text-[16px] font-medium uppercase tracking-[0.04em] text-black">{t("title")}</h2>
      <ol className="mt-3 space-y-2 text-[14px] text-black">
        {LINES.map((line, index) => (
          <li key={line} className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-black text-[12px] font-medium text-white">{index + 1}</span>
            <span className="pt-0.5">{t(line)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
