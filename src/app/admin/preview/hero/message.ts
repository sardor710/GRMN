import type { HeroBanner } from "@/lib/cms/types";

export const HERO_PREVIEW_TYPE = "hero-preview";
export const HERO_PREVIEW_READY_TYPE = "hero-preview-ready";

export interface HeroPreviewMessage {
  type: typeof HERO_PREVIEW_TYPE;
  banner: HeroBanner;
}

/** True only for a same-origin message shaped {type:"hero-preview", banner}. Anything else is ignored. */
export function isHeroPreviewMessage(data: unknown, origin: string, expectedOrigin: string): data is HeroPreviewMessage {
  if (origin !== expectedOrigin) return false;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return false;
  const message = data as { type?: unknown; banner?: unknown };
  if (message.type !== HERO_PREVIEW_TYPE) return false;
  const banner = message.banner as Record<string, unknown> | null | undefined;
  if (typeof banner !== "object" || banner === null || Array.isArray(banner)) return false;
  return typeof banner.title === "string" && typeof banner.image === "string";
}
