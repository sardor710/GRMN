"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/admin/ui";
import { BlogBodyField } from "@/components/admin/blog-editor/BlogBodyField";
import { Section } from "@/components/admin/product-editor/Field";
import { overlayValue, textOfHtml, withContent, withOverlay, wordCount, type BlogForm, type BlogLocale } from "./blog-form";

interface BodyTabProps {
  form: BlogForm;
  locale: BlogLocale;
  /** Changes whenever the body is replaced from outside the editor (Copy from English, Auto-translate, save). */
  generation: number;
  onReplaced: () => void;
  update: (change: (form: BlogForm) => BlogForm) => void;
}

/** The article body in CKEditor: full width, tall; RU/KZ edit `translations.<locale>.content`. */
export function BlogBodyTab({ form, locale, generation, onReplaced, update }: BodyTabProps) {
  const t = useTranslations("blog");
  const html = locale === "en" ? form.content : overlayValue(form, locale, "content");
  const words = wordCount(html);
  const characters = textOfHtml(html).length;
  return (
    <Section
      title={locale === "en" ? t("bodyTab.title") : t("bodyTab.titleLocale", { locale: locale === "kk" ? "KZ" : "RU" })}
      id="blog-body-heading"
      description={locale === "en" ? t("bodyTab.descriptionEn") : t("bodyTab.descriptionOther")}
      actions={locale !== "en" ? (
        <Button size="sm" variant="outline" onClick={() => { update((current) => withOverlay(current, locale, "content", current.content)); onReplaced(); }}>
          {t("bodyTab.copyEnglish")}
        </Button>
      ) : undefined}
    >
      <BlogBodyField
        id={`${form.id ?? "new"}-${locale}-${generation}`}
        label={locale === "en" ? t("bodyTab.title") : t("bodyTab.titleLocale", { locale: locale === "kk" ? "KZ" : "RU" })}
        value={html}
        onChange={(next) => update((current) => locale === "en" ? withContent(current, next) : withOverlay(current, locale, "content", next))}
      />
      <p className="mt-2 text-[12px] tabular-nums text-[#666]" aria-live="polite">{t("bodyTab.counts", { words, characters })}</p>
    </Section>
  );
}
