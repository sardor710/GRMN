"use client";

import { AutoTranslateButton } from "@/components/admin/AutoTranslateButton";
import { useState } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import {
  ExternalLink,
  Trash2,
  Edit,
} from "lucide-react";
import type { Banner, BannerPosition } from "@/lib/cms/types";
import { useAdminCollection } from "@/hooks/useAdminCollection";
import { AdminPageControls } from "@/components/admin/AdminPageControls";
import { writeAdminRecord, archiveAdminRecord } from "@/lib/admin-collection";
import type { BannerTranslatable, Translations } from "@/lib/cms/types";
import { AdminModal } from "@/components/admin/AdminModal";
import { LocaleTabs, SharedAcrossLanguages, type ContentLocale } from "@/components/admin/LocaleTabs";
import { TranslationField } from "@/components/admin/TranslationField";
import { translationStatus } from "@/lib/cms/translation-input";
import { getOverlayString, setOverlayValue } from "@/lib/cms/translation-edit";
import { BANNER_SPEC } from "@/i18n/translate-record";
import { Button, Select } from "@/components/admin/ui";
import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";

export default function AdminBannersPage() {
  const t = useTranslations("banners");
  const errorText = useAdminErrorText();
  const tc = useTranslations("common");
  const collection = useAdminCollection<Banner>("banners");
  const {items:banners, loading} = collection;
  const fetchBanners = collection.reload;
  // Task 24: ru/kk translations are stored on both backends (PostgreSQL: page_version_translations).
  const translatable = true;
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBanner, setEditingBanner] = useState<Banner | null>(null);
  const [contentLocale, setContentLocale] = useState<ContentLocale>("en");
  const [saveError, setSaveError] = useState("");

  // Form State
  const [formData, setFormData] = useState({
    title: "",
    subtitle: "",
    ctaLabel: "Shop Now",
    ctaUrl: "/minisite/marq",
    image: "/marq/images/kv-bg.jpg",
    position: "hero" as BannerPosition,
    active: true,
    order: 1,
    translations: {} as Translations<BannerTranslatable>,
  });


  const handleOpenAdd = () => {
    setEditingBanner(null);
    setFormData({
      title: "New banner", // i18n-ignore: prefilled EN base content, not interface text
      subtitle: "",
      ctaLabel: "Shop",
      ctaUrl: "/minisite/marq",
      image: "/marq/images/kv-bg.jpg",
      position: "hero",
      active: true,
      order: banners.length + 1,
      translations: {},
    });
    setContentLocale("en");
    setSaveError("");
    setIsModalOpen(true);
  };

  const handleOpenEdit = (b: Banner) => {
    setEditingBanner(b);
    setFormData({
      title: b.title,
      subtitle: b.subtitle || "",
      ctaLabel: b.ctaLabel || "Learn More",
      ctaUrl: b.ctaUrl || "#",
      image: b.image || "/marq/images/kv-bg.jpg",
      position: b.position,
      active: b.active,
      order: b.order,
      translations: b.translations || {},
    });
    setContentLocale("en");
    setSaveError("");
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if(!confirm(collection.backend==="postgres"?t("confirm.archive"):t("confirm.delete"))) return;
    try {
      const item=banners.find(item=>item.id===id); if(!item) return;
      await archiveAdminRecord(fetch,"banners",item);
      fetchBanners();
    } catch(error) { collection.setError(errorText(error, t("changeFailed"))); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError("");
    try {
      // ru/kk overlays are stored by the legacy JSON CMS only (the PostgreSQL service rejects them).
      const { translations, ...base } = formData;
      const payload = {
        ...(editingBanner ? { id: editingBanner.id, ...(editingBanner.version===undefined?{}:{version:editingBanner.version}) } : {}),
        ...base,
        ...(translatable ? { translations } : {}),
      };

      await writeAdminRecord(fetch,"banners",payload);
      setIsModalOpen(false);
      fetchBanners();
    } catch (err) {
      const message = errorText(err, t("changeFailed"));
      const badLocale = /^translations\.(ru|kk)\b/.exec(message)?.[1] as "ru" | "kk" | undefined;
      if (badLocale) { setContentLocale(badLocale); setSaveError(message); return; }
      collection.setError(message);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageControls page={collection} />
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="g-heading g-h2 text-black">{t("title")}</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {t("intro")}
          </p>
        </div>

        <Button variant="primary" size="md"
          type="button"
          onClick={handleOpenAdd}
        >
          <span>{t("add")}</span>
        </Button>
      </div>

      {/* Grid of Banners */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {loading ? (
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        ) : (
          banners.map((b) => (
            <div
              key={b.id}
              className="border border-border bg-white rounded-none overflow-hidden flex flex-col justify-between hover:border-neutral-300 transition-colors"
            >
              {/* Media Preview Box */}
              <div className="relative h-48 w-full bg-neutral-100 overflow-hidden border-b border-border">
                <Image
                  src={b.image || "/marq/images/kv-bg.jpg"}
                  alt={b.title}
                  fill
                  className="object-cover"
                />
                <div className="absolute inset-0 bg-black/40" />

                {/* Badges */}
                <div className="absolute top-3 left-3 flex gap-2">
                  <span className="text-xs font-semibold px-2 py-0.5 bg-neutral-900/90 text-white rounded-none">
                    {t(`position.${b.position}`)}
                  </span>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-none text-white ${
                      b.active ? "bg-garmin-badge-lime" : "bg-neutral-500"
                    }`}
                  >
                    {b.active ? tc("status.active") : tc("status.disabled")}
                  </span>
                </div>

                <div className="absolute top-3 right-3 text-xs font-semibold bg-white/95 text-black px-2.5 py-0.5 rounded-none">
                  {t("card.order", { order: b.order })}
                </div>

                <div className="absolute bottom-3 left-3 right-3">
                  <h3 className="g-heading text-lg text-white line-clamp-1">
                    {b.title}
                  </h3>
                </div>
              </div>

              {/* Card Body */}
              <div className="p-4 flex-1 flex flex-col justify-between">
                <div>
                  {b.subtitle && (
                    <p className="text-xs text-neutral-600 line-clamp-2">{b.subtitle}</p>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-neutral-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {b.ctaLabel && (
                      <span className="text-xs font-semibold text-garmin-blue bg-garmin-blue/10 px-2.5 py-1 rounded-none border border-garmin-blue/20">
                        {b.ctaLabel}
                      </span>
                    )}
                    {b.ctaUrl && (
                      <a
                        href={b.ctaUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-muted-foreground hover:text-black transition-colors"
                        title={t("card.openLink")}
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(b)}
                      className="p-2 text-muted-foreground hover:text-black hover:bg-neutral-100 transition-colors rounded-none"
                      title={t("card.edit")} aria-label={t("card.edit")}
                    >
                      <Edit className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(b.id)}
                      className="p-2 text-muted-foreground hover:text-garmin-error hover:bg-white transition-colors rounded-none"
                      title={t("card.delete")} aria-label={t("card.delete")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Add / Edit Banner Modal */}
      <AdminModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingBanner ? t("modal.editTitle") : t("modal.createTitle")}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {collection.error&&<div role="alert" className="border border-garmin-error bg-white p-3 text-sm text-garmin-error">{collection.error}<button type="button" className="ml-3 underline" onClick={()=>{setIsModalOpen(false);collection.reload();}}>{t("reload")}</button></div>}
          {translatable && <LocaleTabs
            value={contentLocale}
            onChange={setContentLocale}
            status={{
              ru: translationStatus(formData, "ru", BANNER_SPEC),
              kk: translationStatus(formData, "kk", BANNER_SPEC),
            }}
          />}
          <AutoTranslateButton kind="banner" record={() => formData} onTranslated={(translations) => setFormData((prev) => ({ ...prev, translations: translations as typeof prev.translations }))} />

          {contentLocale !== "en" ? (
            <div key={contentLocale} className="space-y-4">
              <TranslationField
                label={t("fields.title")}
                field="title"
                value={getOverlayString(formData.translations, contentLocale, ["title"])}
                source={formData.title}
                onChange={(v) =>
                  setFormData({ ...formData, translations: setOverlayValue(formData.translations, contentLocale, ["title"], v) })
                }
              />
              <TranslationField
                label={t("fields.subtitle")}
                field="subtitle"
                multiline
                rows={2}
                value={getOverlayString(formData.translations, contentLocale, ["subtitle"])}
                source={formData.subtitle}
                onChange={(v) =>
                  setFormData({ ...formData, translations: setOverlayValue(formData.translations, contentLocale, ["subtitle"], v) })
                }
              />
              <TranslationField
                label={t("fields.ctaLabel")}
                field="ctaLabel"
                value={getOverlayString(formData.translations, contentLocale, ["ctaLabel"])}
                source={formData.ctaLabel}
                onChange={(v) =>
                  setFormData({ ...formData, translations: setOverlayValue(formData.translations, contentLocale, ["ctaLabel"], v) })
                }
              />
              <section className="space-y-2 border border-dashed border-border bg-neutral-50 p-3">
                <SharedAcrossLanguages />
                <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  <div>
                    <dt className="font-semibold text-muted-foreground">{t("shared.image")}</dt>
                    <dd className="mt-1 truncate tabular-nums text-black">{formData.image}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-muted-foreground">{t("shared.ctaUrl")}</dt>
                    <dd className="mt-1 truncate tabular-nums text-black">{formData.ctaUrl}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-muted-foreground">{t("shared.position")}</dt>
                    <dd className="mt-1 text-black">{t(`position.${formData.position}`)}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-muted-foreground">{t("shared.activeOrder")}</dt>
                    <dd className="mt-1 text-black">
                      {t("shared.activeOrderValue", { active: formData.active ? "yes" : "no", order: formData.order })}
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          ) : (
          <>
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              {t("fields.titleRequired")}
            </label>
            <input
              type="text"
              required
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder={t("placeholders.title")}
              className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              {t("fields.subtitle")}
            </label>
            <textarea
              rows={2}
              value={formData.subtitle}
              onChange={(e) => setFormData({ ...formData, subtitle: e.target.value })}
              placeholder={t("placeholders.subtitle")}
              className="w-full border border-border bg-white p-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              {t("fields.imageRequired")}
            </label>
            <input
              type="text"
              required
              value={formData.image}
              onChange={(e) => setFormData({ ...formData, image: e.target.value })}
              placeholder={t("placeholders.image")}
              className="h-10 w-full border border-border bg-white px-3 text-sm tabular-nums text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("fields.ctaLabel")}
              </label>
              <input
                type="text"
                value={formData.ctaLabel}
                onChange={(e) => setFormData({ ...formData, ctaLabel: e.target.value })}
                placeholder={t("placeholders.ctaLabel")}
                className="h-10 w-full border border-border bg-white px-3 text-sm font-semibold text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("fields.ctaUrl")}
              </label>
              <input
                type="text"
                value={formData.ctaUrl}
                onChange={(e) => setFormData({ ...formData, ctaUrl: e.target.value })}
                placeholder={t("placeholders.ctaUrl")}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("fields.position")}
              </label>
              <Select
                value={formData.position}
                onChange={(e) => setFormData({ ...formData, position: e.target.value as BannerPosition })}
              >
                <option value="hero">{t("position.hero")}</option>
                <option value="promo_pod">{t("position.promo_pod")}</option>
                <option value="announcement">{t("position.announcement")}</option>
              </Select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("fields.order")}
              </label>
              <input
                type="number"
                value={formData.order}
                onChange={(e) => setFormData({ ...formData, order: Number(e.target.value) })}
                className="h-10 w-full border border-border bg-white px-3 text-sm font-semibold text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>

            <div className="flex items-center pt-5">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-black">
                <input
                  type="checkbox"
                  checked={formData.active}
                  onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                  className="h-4 w-4 accent-black rounded-none"
                />
                <span>{t("fields.active")}</span>
              </label>
            </div>
          </div>
          </>
          )}

          {saveError && (
            <p role="alert" className="border border-garmin-error bg-white px-3 py-2 text-xs text-garmin-error">
              {saveError}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-neutral-200">
            <Button variant="outline" size="md"
              type="button"
              onClick={() => setIsModalOpen(false)}
            >
              {tc("actions.cancel")}
            </Button>
            <Button variant="primary" size="md"
              type="submit"
            >
              {editingBanner ? t("modal.save") : t("modal.create")}
            </Button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
