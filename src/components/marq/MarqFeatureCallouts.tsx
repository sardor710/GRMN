import { getTranslations } from "next-intl/server";

/** Section 10 — two short feature callouts (Sapphire crystal · AMOLED). */
export async function MarqFeatureCallouts() {
  const t = await getTranslations("Marq");
  const callouts = [
    { id: "sapphire", title: t("callouts.sapphire.title"), subtitle: t("callouts.sapphire.subtitle") },
    { id: "amoled", title: t("callouts.amoled.title"), subtitle: t("callouts.amoled.subtitle") },
  ];
  return (
    <section className="flex w-full items-center justify-center gap-16 bg-black py-20 md:gap-28">
      {callouts.map((c) => (
        <div key={c.id} className="text-center">
          <h3 className="marq-display text-[18px] tracking-[0.02em] md:text-[24px]">{c.title}</h3>
          <span className="mx-auto mt-3 block h-px w-[40px] bg-white/50" />
          <p className="mt-3 text-[14px] font-light text-white/80 md:text-[16px]">{c.subtitle}</p>
        </div>
      ))}
    </section>
  );
}
