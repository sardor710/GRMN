"use client";

import { useEffect, useState } from "react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { HomeHero } from "@/components/home/HomeHero";
import type { HeroBanner } from "@/lib/cms/types";
import enMessages from "../../../../../messages/en.json";
import { HERO_PREVIEW_READY_TYPE, isHeroPreviewMessage } from "./message";

const messages = { HomeHero: enMessages.HomeHero };

export function HeroPreviewClient() {
  const t = useTranslations("preview");
  const [banner, setBanner] = useState<HeroBanner | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isHeroPreviewMessage(event.data, event.origin, window.location.origin)) return;
      setBanner({ ...event.data.banner, active: true });
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: HERO_PREVIEW_READY_TYPE }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="min-h-screen max-w-full overflow-x-hidden bg-white">
      {banner ? (
        <NextIntlClientProvider locale="en" messages={messages}>
          <HomeHero banners={[banner]} />
        </NextIntlClientProvider>
      ) : (
        <p className="p-4 text-sm text-muted-foreground">{t("hero.waiting")}</p>
      )}
    </div>
  );
}
