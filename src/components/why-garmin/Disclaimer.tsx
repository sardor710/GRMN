import { useTranslations } from "next-intl";
import { useLocalizeHref } from "@/i18n/useLocalizeHref";
const LINK = "/c/wearables-smartwatches";

/** "This feature is only supported by certain watches…" disclaimer text. */
export function Disclaimer({ kind }: { kind: "see-more" | "find-watch" }) {
  const localize = useLocalizeHref();
  const t = useTranslations("WhyGarmin");
  return (
    <>
      {t.rich(kind === "find-watch" ? "disclaimer.findWatch" : "disclaimer.seeMore", {
        link: (chunks) => <a href={localize(LINK)}>{chunks}</a>,
      })}
    </>
  );
}
