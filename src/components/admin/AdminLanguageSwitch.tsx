"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { ADMIN_LOCALES, adminLocaleCookie, resolveAdminLocale, type AdminLocale } from "@/i18n/admin";
import { LOCALE_CODE_LABEL, LOCALE_LABEL } from "@/i18n/config";
import { cn } from "@/lib/utils";

/** Stores the admin language for a year (browser only). */
function rememberAdminLocale(locale: AdminLocale): void {
  document.cookie = adminLocaleCookie(locale);
}

/**
 * Plan 2026-12-06 M2: admin language dropdown at the top right (header and login page). The button shows the
 * current code (EN / RU / KZ); each option is the language's own name. The choice goes into the GRMN_ADMIN_LOCALE
 * cookie for a year and the page re-renders on the server in that language (URLs stay the same).
 * Keyboard: Enter/Space/↓ opens and focuses the current option, ↑/↓/Home/End move, Esc closes, Tab leaves.
 */
export function AdminLanguageSwitch({ className }: { className?: string }) {
  const t = useTranslations("common.language");
  const router = useRouter();
  const current = resolveAdminLocale(useLocale());
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    itemRefs.current[ADMIN_LOCALES.indexOf(current)]?.focus();
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open, current]);

  const choose = (locale: AdminLocale) => {
    setOpen(false);
    buttonRef.current?.focus();
    if (locale === current) return;
    rememberAdminLocale(locale);
    router.refresh();
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (next: number) => { event.preventDefault(); items[(next + items.length) % items.length]?.focus(); };
    if (event.key === "Escape") { event.preventDefault(); setOpen(false); buttonRef.current?.focus(); }
    else if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(items.length - 1);
    else if (event.key === "Tab") setOpen(false);
  };

  return (
    <div ref={rootRef} className={cn("relative", className)} onKeyDown={open ? onMenuKey : undefined}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t("button", { language: LOCALE_LABEL[current] })}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => { if (event.key === "ArrowDown" && !open) { event.preventDefault(); setOpen(true); } }}
        className="flex h-10 items-center gap-1.5 px-1 text-sm font-medium tracking-[0.64px] text-black hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
      >
        {LOCALE_CODE_LABEL[current]}
        <svg aria-hidden="true" viewBox="0 0 18.2 11.2" className={cn("h-2 w-3 fill-current transition-transform", open && "rotate-180")}>
          <path d="M9.1 11.2L0 2.2 2.2 0l6.9 7L16 0l2.2 2.2-9.1 9z" />
        </svg>
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label={t("menu")} className="absolute right-0 z-50 mt-1 w-44 border border-garmin-rule bg-white py-1 shadow-garmin-raised">
          {ADMIN_LOCALES.map((locale, index) => (
            <button
              key={locale}
              ref={(node) => { itemRefs.current[index] = node; }}
              type="button"
              role="menuitemradio"
              aria-checked={locale === current}
              lang={locale}
              onClick={() => choose(locale)}
              className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm text-black hover:bg-[#f2f2f2] focus:bg-[#f2f2f2] focus:outline-none"
            >
              <span className={cn(locale === current && "font-bold")}>{LOCALE_LABEL[locale]}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {LOCALE_CODE_LABEL[locale]}
                {locale === current ? <Check aria-hidden="true" className="h-3.5 w-3.5 text-black" /> : <span aria-hidden="true" className="w-3.5" />}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
