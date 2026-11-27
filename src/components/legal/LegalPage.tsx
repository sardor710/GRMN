import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { PaymentLogos } from "@/components/legal/PaymentLogos";
import { ROUTE_LOCALES, localizedSeo } from "@/i18n/seo";
import { initPageLocale } from "@/i18n/page-locale";
import { SELLER, getLegalPage, telHref, type LegalBlock, type LegalLocale, type LegalSlug } from "@/lib/legal";

// One layout for the seven legal pages (Freedom Pay approval 2026-11-27). Texts live in src/lib/legal; the
// requisites / contacts / card blocks are drawn from SELLER so the facts exist in one place.

export async function legalMetadata(slug: LegalSlug, params: Promise<{ lang: string }>): Promise<Metadata> {
  const locale = await initPageLocale(params);
  const page = getLegalPage(slug, locale);
  return {
    title: page.title,
    description: page.description,
    ...localizedSeo({ path: `/${slug}`, locale, indexedLocales: ROUTE_LOCALES.legal }),
  };
}

type Labels = Awaited<ReturnType<typeof getTranslations<"Legal">>>;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-neutral-200 py-3 sm:grid-cols-[220px_1fr] sm:gap-6">
      <dt className="text-[14px] font-medium text-neutral-500">{label}</dt>
      <dd className="m-0 text-[15px] text-black">{children}</dd>
    </div>
  );
}

function Requisites({ locale, t }: { locale: LegalLocale; t: Labels }) {
  return (
    <dl className="m-0 border-t border-neutral-200" data-legal="requisites">
      <Row label={t("company")}>{SELLER.legalName[locale]}</Row>
      <Row label={t("bin")}>{SELLER.bin}</Row>
      <Row label={t("legalAddress")}>{SELLER.legalAddress[locale]}</Row>
      <Row label={t("officeAddress")}>{SELLER.office.address[locale]}</Row>
      <Row label={t("bank")}>{SELLER.bank.name[locale]}</Row>
      <Row label={t("iban")}><span className="break-all font-mono text-[14px]">{SELLER.bank.iban}</span></Row>
      <Row label={t("bik")}><span className="font-mono text-[14px]">{SELLER.bank.bik}</span></Row>
      <Row label={t("currency")}>{SELLER.bank.currency}</Row>
      <Row label={t("phone")}><Phones /></Row>
      <Row label={t("email")}><a className="underline" href={`mailto:${SELLER.email}`}>{SELLER.email}</a></Row>
    </dl>
  );
}

function Phones() {
  return (
    <span className="flex flex-col gap-1">
      {SELLER.phones.map((phone) => <a key={phone} className="underline" href={telHref(phone)}>{phone}</a>)}
    </span>
  );
}

function Contacts({ locale, t }: { locale: LegalLocale; t: Labels }) {
  return (
    <dl className="m-0 mt-6 border-t border-neutral-200" data-legal="contacts">
      <Row label={t("officeAddress")}>{SELLER.office.address[locale]}</Row>
      <Row label={t("hours")}>{SELLER.office.hours[locale]}</Row>
      <Row label={t("phone")}><Phones /></Row>
      <Row label={t("email")}><a className="underline" href={`mailto:${SELLER.email}`}>{SELLER.email}</a></Row>
      <Row label={t("company")}>{SELLER.legalName[locale]}, {t("bin")} {SELLER.bin}</Row>
    </dl>
  );
}

function Block({ block, locale, t }: { block: LegalBlock; locale: LegalLocale; t: Labels }) {
  switch (block.kind) {
    case "p":
      return <p className="mt-4 text-[15px] leading-relaxed text-neutral-800">{block.text}</p>;
    case "list": {
      const List = block.ordered ? "ol" : "ul";
      return (
        <List className={`mt-4 space-y-2 pl-5 text-[15px] leading-relaxed text-neutral-800 ${block.ordered ? "list-decimal" : "list-disc"}`}>
          {block.items.map((item) => <li key={item}>{item}</li>)}
        </List>
      );
    }
    case "requisites":
      return <div className="mt-4"><Requisites locale={locale} t={t} /></div>;
    case "contacts":
      return <Contacts locale={locale} t={t} />;
    case "cards":
      return <PaymentLogos className="mt-5" />;
  }
}

export async function LegalPage({ slug, params }: { slug: LegalSlug; params: Promise<{ lang: string }> }) {
  const locale = await initPageLocale(params);
  const t = await getTranslations({ locale, namespace: "Legal" });
  const page = getLegalPage(slug, locale);
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />
      <main className="flex-1 bg-white" data-legal-page={slug}>
        <article className="mx-auto max-w-[860px] px-4 pt-12 pb-20">
          <h1 className="g-heading text-[32px] leading-tight text-black sm:text-[40px]">{page.title}</h1>
          <p className="mt-3 text-[13px] text-neutral-500">{page.updated}</p>
          {page.sections.map((section, index) => (
            <section key={section.heading ?? index} className="mt-10 first-of-type:mt-6">
              {section.heading && <h2 className="g-heading text-[22px] leading-snug text-black sm:text-[24px]">{section.heading}</h2>}
              {section.blocks.map((block, blockIndex) => <Block key={blockIndex} block={block} locale={locale} t={t} />)}
            </section>
          ))}
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
