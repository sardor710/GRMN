"use client";

import { useId, useMemo } from "react";
import { useTranslations } from "next-intl";
import { Images } from "lucide-react";
import type { ProductImage, ProductOption, ProductVariant } from "@/lib/cms/types";
import { variantChips } from "./variants-state";

interface VariantPhotoGroupsProps {
  images: ProductImage[];
  variants: ProductVariant[];
  options: ProductOption[];
}

interface Group {
  key: string;
  title: string;
  photos: ProductImage[];
  /** A variant without photos of its own shows the whole product gallery. */
  whole?: boolean;
}

// Photos ▸ "Groups" (plan T1.2): a read-only view of the gallery by variant. One block per variant (its own photos
// in its order), then the photos no variant uses. Editing stays in the grid and in the variant photo panel.
export function VariantPhotoGroups({ images, variants, options }: VariantPhotoGroupsProps) {
  const t = useTranslations("products");
  const idPrefix = useId();
  const groups = useMemo<Group[]>(() => {
    const byId = new Map(images.map((image) => [image.id, image]));
    const used = new Set<string>();
    const list: Group[] = variants.map((variant) => {
      // Same name as the variant row in the Variants tab.
      const title = variantChips(options, variant).map((chip) => chip.label).join(" / ") || variant.title || variant.sku || t("variants.photoGroups.variantFallback");
      const photos = [...new Set(variant.imageIds)].map((id) => byId.get(id)).filter((image): image is ProductImage => Boolean(image));
      for (const photo of photos) used.add(photo.id);
      return { key: variant.id, title, photos, whole: photos.length === 0 };
    });
    list.push({ key: "shared", title: t("variants.photoGroups.shared"), photos: images.filter((image) => !used.has(image.id)) });
    return list;
  }, [images, variants, options, t]);

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{t("variants.photoGroups.readOnly")}</p>
      {groups.map((group, index) => (
        <section key={group.key} data-photo-group={group.key === "shared" ? "shared" : "variant"} aria-labelledby={`${idPrefix}-${index}`} className="border border-[#d9d9d9] bg-white p-3">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h4 id={`${idPrefix}-${index}`} className="text-[13px] font-bold text-black">{group.title}</h4>
            <span className="shrink-0 text-[12px] tabular-nums text-[#666]">
              {group.whole ? t("variants.photoGroups.wholeGallery") : t("variants.photoGroups.photoCount", { count: group.photos.length })}
            </span>
          </div>
          {group.whole ? (
            <p className="flex items-center gap-2 text-[12px] text-[#666]">
              <Images className="h-3.5 w-3.5 shrink-0 text-[#8c8c8c]" aria-hidden="true" />
              {t("variants.photoGroups.noOwn")}
            </p>
          ) : group.photos.length === 0 ? (
            <p className="text-[12px] text-[#666]">{t("variants.photoGroups.allUsed")}</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {group.photos.map((image, position) => (
                <li key={image.id} className="relative h-20 w-20 border border-[#d9d9d9] bg-neutral-50">
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of arbitrary upload/remote paths */}
                  <img src={image.src} alt={image.alt} loading="lazy" className="h-full w-full object-contain p-1" />
                  {group.key !== "shared" && <span className="absolute left-0 top-0 bg-white/90 px-1 text-[10px] tabular-nums text-[#666]">{position + 1}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
