"use client";

import { Suspense, useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link, usePathname } from "@/i18n/navigation";
import { LOCALE_CODE_LABEL, LOCALE_LABEL, SWITCHER_ORDER, type Locale } from "@/i18n/config";
import styles from "./LanguageSwitcher.module.css";

export type LanguageSwitcherVariant = "header" | "footer" | "mobile";

/**
 * Owner 2026-12-06: the header language control is a dropdown (current code + chevron). The list stays in the HTML
 * when closed (real <a> links with hreflang, crawlable); following one sets NEXT_LOCALE for a year, and the proxy
 * also remembers the last language viewed.
 */
function LanguageDropdown({ search }: { search: string }) {
  const t = useTranslations("Header");
  const current = useLocale() as Locale;
  const pathname = usePathname();
  const href = search ? `${pathname}?${search}` : pathname;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", key); };
  }, [open]);
  const links = () => [...(root.current?.querySelectorAll<HTMLAnchorElement>("a[hreflang]") ?? [])];
  const openAndFocus = (index: number) => { setOpen(true); requestAnimationFrame(() => { const all = links(); all[(index + all.length) % all.length]?.focus(); }); };
  const onListKey = (event: React.KeyboardEvent) => {
    const all = links(), at = all.indexOf(document.activeElement as HTMLAnchorElement);
    if (event.key === "ArrowDown") { event.preventDefault(); all[(at + 1) % all.length]?.focus(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); all[(at - 1 + all.length) % all.length]?.focus(); }
    else if (event.key === "Tab") setOpen(false);
  };
  return (
    <div ref={root} className={styles.dropdown} data-language-dropdown>
      <button
        ref={button}
        type="button"
        className={styles.trigger}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${t("language")}: ${LOCALE_LABEL[current]}`}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); openAndFocus(0); } else if (event.key === "ArrowUp") { event.preventDefault(); openAndFocus(-1); } }}
      >
        {LOCALE_CODE_LABEL[current]}
        <svg aria-hidden="true" width="10" height="7" viewBox="0 0 18.2 11.2" preserveAspectRatio="xMidYMid meet" className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`}><path d="M9.1 11.2L0 2.2 2.2 0l6.9 7L16 0l2.2 2.2-9.1 9z" /></svg>
      </button>
      <ul id={id} className={styles.menu} hidden={!open} aria-label={t("language")} onKeyDown={onListKey}>
        {SWITCHER_ORDER.map((locale) => (
          <li key={locale}>
            <Link href={href} locale={locale} hrefLang={locale} lang={locale} className={styles.option} aria-current={locale === current ? "true" : undefined} onClick={() => setOpen(false)}>
              <span>{LOCALE_LABEL[locale]}</span><span className={styles.code}>{LOCALE_CODE_LABEL[locale]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LanguageLinks({ variant, search }: { variant: LanguageSwitcherVariant; search: string }) {
  const t = useTranslations("Header");
  const current = useLocale() as Locale;
  const pathname = usePathname();
  const compact = variant === "header";
  const href = search ? `${pathname}?${search}` : pathname;
  if (variant === "header") return <LanguageDropdown search={search} />;

  return (
    <ul className={`${styles.list} ${styles[variant]}`} aria-label={t("language")}>
      {SWITCHER_ORDER.map((locale) => (
        <li key={locale}>
          <Link
            href={href}
            locale={locale}
            hrefLang={locale}
            lang={locale}
            className={styles.link}
            aria-current={locale === current ? "true" : undefined}
            aria-label={compact ? LOCALE_LABEL[locale] : undefined}
            title={compact ? LOCALE_LABEL[locale] : undefined}
          >
            {compact ? LOCALE_CODE_LABEL[locale] : LOCALE_LABEL[locale]}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Reads the query string client-side; the Suspense fallback below renders the same links without it. */
function LanguageLinksWithSearch({ variant }: { variant: LanguageSwitcherVariant }) {
  const search = useSearchParams().toString();
  return <LanguageLinks variant={variant} search={search} />;
}

/**
 * Real `<a>` links to the current page in every locale (crawlable). Following one sets the
 * NEXT_LOCALE cookie (next-intl `Link` with `locale`) and keeps the query string.
 */
export function LanguageSwitcher({ variant }: { variant: LanguageSwitcherVariant }) {
  return (
    <Suspense fallback={<LanguageLinks variant={variant} search="" />}>
      <LanguageLinksWithSearch variant={variant} />
    </Suspense>
  );
}
