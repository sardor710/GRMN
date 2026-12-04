import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { initPageLocale } from "@/i18n/page-locale";
import { cmsBackend } from "@/server/cms/source";
import { getDatabase } from "@/server/db/client";
import { readOffer, type OfferViewDTO } from "@/server/requests/service";
import { publicImage } from "@/server/catalog/service";
import { formatKzt } from "@/lib/money";
import { OfferCheckoutButton } from "./OfferCheckoutButton";

// Owner 2026-12-04 (plan F5): the 72 h payment link staff send after agreeing price and delivery time by phone.
// It shows the agreed offer; "Continue to checkout" puts it into the cart and the normal checkout takes payment.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[lang]/pay/[token]">): Promise<Metadata> {
  await initPageLocale(params);
  const t = await getTranslations("PayOffer");
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function PayOfferPage({ params }: PageProps<"/[lang]/pay/[token]">) {
  const locale = await initPageLocale(params);
  const { token } = await params;
  const t = await getTranslations("PayOffer");
  const offer: OfferViewDTO = cmsBackend() === "postgres" ? await readOffer(getDatabase().pool, token) : { state: "unavailable" };
  const image = offer.image ? publicImage(offer.image) : null;
  const total = offer.unitPriceMinor && offer.quantity ? (BigInt(offer.unitPriceMinor) * BigInt(offer.quantity)).toString() : null;
  const expires = offer.expiresAt ? new Intl.DateTimeFormat(locale === "kk" ? "ru-KZ" : locale === "ru" ? "ru-RU" : "en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Almaty" }).format(new Date(offer.expiresAt)) : null;
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-[760px] px-5 py-12 text-black">
        <h1 className="g-heading text-[28px] leading-[34px] md:text-[34px] md:leading-[40px]">{t("title")}</h1>
        {offer.state === "valid" && offer.productName ? (
          <section className="mt-8 border border-[#d9d9d9] p-5 md:p-6">
            <div className="flex flex-col gap-5 sm:flex-row">
              {image && <div className="relative h-36 w-36 shrink-0 bg-white"><Image src={image} alt="" fill sizes="144px" className="object-contain" /></div>}
              <div className="flex-1 space-y-2">
                <h2 className="text-[20px] font-bold leading-[26px]">{offer.productName}</h2>
                {offer.variantName && <p className="text-[15px]">{offer.variantName}</p>}
                <p className="text-[13px] text-[#555]">{t("sku", { sku: offer.sku ?? "" })}</p>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[15px]">
                  <dt className="text-[#555]">{t("price")}</dt><dd className="font-bold tabular-nums">{formatKzt({ minor: offer.unitPriceMinor! }, locale)}</dd>
                  <dt className="text-[#555]">{t("quantity")}</dt><dd className="tabular-nums">{offer.quantity}</dd>
                  {total && offer.quantity! > 1 && (<><dt className="text-[#555]">{t("total")}</dt><dd className="font-bold tabular-nums">{formatKzt({ minor: total }, locale)}</dd></>)}
                  {offer.deliveryText && (<><dt className="text-[#555]">{t("deliveryTime")}</dt><dd>{offer.deliveryText}</dd></>)}
                </dl>
              </div>
            </div>
            <p className="mt-5 text-[14px] leading-[21px] text-[#333]">{t("validUntil", { date: expires ?? "" })}</p>
            <p className="mt-1 text-[14px] leading-[21px] text-[#333]">{t("next")}</p>
            <div className="mt-5"><OfferCheckoutButton token={token} label={t("continue")} failed={t("failed")} /></div>
          </section>
        ) : (
          <section className="mt-8 border border-[#d9d9d9] p-6">
            <p className="text-[16px] leading-[24px]">{offer.state === "expired" ? t("expired") : offer.state === "paid" ? t("paid") : t("unavailable")}</p>
          </section>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
