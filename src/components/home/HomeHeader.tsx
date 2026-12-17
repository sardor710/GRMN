"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { megaNav, resolveMegaNav, takeoverBar, type NavItem } from "@/lib/homepage-nav";
import { useMegaNav } from "./MegaNavProvider";
import { useCart } from "@/lib/cart";
import { GarminDistributorLogo } from "@/components/icons";
import {
  GhAccountIcon,
  GhCartIcon,
  GhHelpIcon,
  GhMenuIcon,
  GhMinusIcon,
  GhPlusIcon,
  GhSearchIcon,
} from "./header-icons";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import styles from "./HomeHeader.module.css";
import { useLocalizeHref } from "@/i18n/useLocalizeHref";
import { SearchPanel } from "@/components/search/SearchPanel";

const HELP_HREF = "https://support.garmin.com/en-US/";
/** Free space kept below the open desktop mega menu so the dimmed page stays visible (owner 2026-12-04). */
const MEGA_BOTTOM_GAP = 120;
/** Delay before a hover-opened menu closes, so crossing small gaps does not flicker. */
const MEGA_CLOSE_DELAY = 150;

function NavHref({ href, className, children, onClick }: { href: string; className?: string; children: React.ReactNode; onClick?: () => void }) {
  if (href.startsWith("/")) {
    return (
      <Link href={href} className={className} onClick={onClick}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={className} onClick={onClick}>
      {children}
    </a>
  );
}

// SSR-safe layout effect: the menu only renders after a client interaction, but keep React quiet on the server.
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function MegaMenu({ item, onNavigate, onTop }: { item: NavItem; onNavigate: () => void; onTop: (top: number) => void }) {
  const t = useTranslations();
  const ref = useRef<HTMLDivElement>(null);

  // Cap the panel so it ends MEGA_BOTTOM_GAP px above the viewport bottom; longer content scrolls inside it.
  useIsoLayoutEffect(() => {
    const fit = () => {
      const panel = ref.current;
      if (!panel) return;
      const top = panel.getBoundingClientRect().top;
      panel.style.maxHeight = `${Math.max(160, Math.floor(window.innerHeight - top - MEGA_BOTTOM_GAP))}px`;
      onTop(top);
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, { passive: true });
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit);
    };
  }, [onTop]);

  return (
    <div ref={ref} className={styles.megaMenu} role="region" aria-label={t("Header.menuLabel", { label: item.label })}>
      {item.columns?.map((column, columnIndex) => (
        <div key={columnIndex} className={styles.megaColumn}>
          {column.map((group, groupIndex) => (
            <Fragment key={`${group.heading ?? ""}-${groupIndex}`}>
              <span className={styles.megaHeading}>{group.heading ||" "}</span>
              <div className={styles.megaLinks}>
                {group.links.map((link) => (
                  <NavHref key={`${link.href}-${link.label}`} href={link.href} className={styles.megaLink} onClick={onNavigate}>
                    {link.label}
                  </NavHref>
                ))}
              </div>
            </Fragment>
          ))}
        </div>
      ))}
      {item.promos && (
        <div className={`${styles.megaColumn} ${styles.promoColumn}`}>
          {item.promos.map((promo) => (
            <NavHref key={promo.title} href={promo.href} className={styles.promoCard} onClick={onNavigate}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={promo.image} alt="" className={styles.promoImage} width={600} height={525} />
              <span className={styles.promoGrouping}>
                <span className={styles.promoHeading}>{promo.title}</span>
                <span className={styles.promoCopy}>{promo.copy}</span>
                <span className={styles.promoCta} />
              </span>
            </NavHref>
          ))}
        </div>
      )}
    </div>
  );
}

export function HomeHeader() {
  const t = useTranslations();
  const serverMenu = useMegaNav();
  const menu = serverMenu ?? resolveMegaNav(megaNav, (key) => t(key as Parameters<typeof t>[0]));
  const localize = useLocalizeHref();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileItem, setMobileItem] = useState<number | null>(null);
  const [mobileGroup, setMobileGroup] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [veilTop, setVeilTop] = useState(64);
  const { count } = useCart();

  const cancelClose = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);
  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setOpenIndex(null);
    }, MEGA_CLOSE_DELAY);
  }, [cancelClose]);
  const closeMega = useCallback(() => {
    cancelClose();
    setOpenIndex(null);
  }, [cancelClose]);

  useEffect(() => cancelClose, [cancelClose]);

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    const closeAll = () => {
      setSearchOpen(false);
      setMobileOpen(false);
      setOpenIndex(null);
    };
    const onKey = (event: KeyboardEvent) => {
      // Escape while an IME composes (Cyrillic/Kazakh layouts) cancels the composition, not the search.
      if (event.key === "Escape" && !event.isComposing && event.keyCode !== 229) closeAll();
    };
    const onPointer = (event: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setOpenIndex(null);
        setSearchOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  const closeMenus = () => {
    cancelClose();
    setOpenIndex(null);
    setMobileOpen(false);
  };

  return (
    <header ref={headerRef} className={styles.header}>
      <div className={styles.content}>
        <div className={styles.logoContainer}>
          <Link href="/" aria-label={t("Header.homeLabel")} className={styles.logo} onClick={closeMenus}>
            <GarminDistributorLogo label={t("Header.distributor")} />
          </Link>
        </div>

        <nav
          className={styles.nav}
          aria-label={t("Header.siteNav")}
          onPointerEnter={(event) => { if (event.pointerType === "mouse") cancelClose(); }}
          onPointerLeave={(event) => { if (event.pointerType === "mouse") scheduleClose(); }}
        >
          <ul className={styles.categories}>
            {menu.map((item, index) => {
              const active = openIndex === index;
              return (
                <li
                  key={`${item.href}-${index}`}
                  className={`${styles.item} ${active ? styles.itemActive : ""}`}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== "mouse") return;
                    cancelClose();
                    setSearchOpen(false);
                    setOpenIndex(item.columns ? index : null);
                  }}
                >
                  {item.columns ? (
                    <>
                      <button
                        type="button"
                        className={styles.itemLink}
                        aria-expanded={active}
                        onClick={() => {
                          cancelClose();
                          setSearchOpen(false);
                          setOpenIndex(active ? null : index);
                        }}
                      >
                        {item.label}
                      </button>
                      {active && <MegaMenu item={item} onNavigate={closeMenus} onTop={setVeilTop} />}
                    </>
                  ) : (
                    <NavHref href={item.href} className={styles.itemLink} onClick={closeMenus}>
                      {item.label}
                    </NavHref>
                  )}
                </li>
              );
            })}
            {/* Live site keeps a mobile-only "Help" item here (0px wide on desktop); it shifts the centered row by half a gap. */}
            <li className={styles.itemSpacer} aria-hidden="true" />
          </ul>
        </nav>

        <div className={styles.utility}>
          <LanguageSwitcher variant="header" />
          <a href={HELP_HREF} className={styles.help}>
            <GhHelpIcon />
            {t("Header.help")}
          </a>
          <button
            type="button"
            className={styles.utilityButton}
            aria-label={t("Header.search")}
            aria-expanded={searchOpen}
            onClick={() => {
              setSearchOpen((open) => !open);
              setOpenIndex(null);
              setMobileOpen(false);
            }}
          >
            <GhSearchIcon />
          </button>
          <Link href="/account" className={styles.utilityButton} aria-label={t("Header.account")} onClick={closeMenus}>
            <GhAccountIcon />
          </Link>
          <Link href="/cart" className={styles.utilityButton} aria-label={t("Header.cartLabel", { count })} onClick={closeMenus}>
            <GhCartIcon className={styles.cartIcon} />
            {count > 0 && <span className={styles.cartCount}>{count}</span>}
          </Link>
          <button
            type="button"
            className={styles.hamburger}
            aria-label={t("Header.toggleMenu")}
            aria-expanded={mobileOpen}
            onClick={() => {
              setMobileOpen((open) => !open);
              setSearchOpen(false);
            }}
          >
            <GhMenuIcon />
          </button>
        </div>
      </div>

      {openIndex !== null && (
        // Desktop-only dimmed veil under the open mega menu: hovering it closes the menu, clicking closes at once.
        <div
          className={styles.megaVeil}
          style={{ top: veilTop }}
          aria-hidden="true"
          data-mega-veil=""
          onPointerEnter={(event) => { if (event.pointerType === "mouse") scheduleClose(); }}
          onClick={closeMega}
        />
      )}

      {!mobileOpen && (
        <div className={styles.takeover}>
          <a href={localize(takeoverBar.href)} className={styles.takeoverLink}>
            {t(takeoverBar.labelKey)}
          </a>
        </div>
      )}

      {mobileOpen && (
        <nav className={styles.mobileNav} aria-label={t("Header.mobileNav")}>
          {menu.map((item, index) => {
            const expanded = mobileItem === index;
            return (
              <div key={`${item.href}-${index}`} className={styles.mobileItem}>
                {item.columns ? (
                  <button
                    type="button"
                    className={styles.mobileItemLink}
                    aria-expanded={expanded}
                    onClick={() => {
                      setMobileItem(expanded ? null : index);
                      setMobileGroup(null);
                    }}
                  >
                    {item.label}
                    {expanded ? <GhMinusIcon className={styles.mobileIcon} /> : <GhPlusIcon className={styles.mobileIcon} />}
                  </button>
                ) : (
                  <NavHref href={item.href} className={styles.mobileItemLink} onClick={closeMenus}>
                    {item.label}
                  </NavHref>
                )}
                {expanded && item.columns && (
                  <div className={styles.mobileMenu}>
                    {item.columns.flat().filter((group) => group.heading).map((group) => {
                      const groupKey = `${index}-${group.heading}`;
                      const groupOpen = mobileGroup === groupKey;
                      return (
                        <div key={groupKey}>
                          <button
                            type="button"
                            className={styles.mobileHeading}
                            aria-expanded={groupOpen}
                            onClick={() => setMobileGroup(groupOpen ? null : groupKey)}
                          >
                            {group.heading}
                            {groupOpen ? <GhMinusIcon className={styles.mobileIcon} /> : <GhPlusIcon className={styles.mobileIcon} />}
                          </button>
                          {groupOpen && (
                            <div className={styles.mobileLinks}>
                              {group.links.map((link) => (
                                <NavHref key={`${link.href}-${link.label}`} href={link.href} className={styles.mobileLink} onClick={closeMenus}>
                                  {link.label}
                                </NavHref>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          <div className={styles.mobileItem}>
            <a href={HELP_HREF} className={`${styles.mobileItemLink} ${styles.mobileHelp}`}>
              <span>
                <GhHelpIcon className={styles.mobileHelpIcon} />
                {t("Header.help")}
              </span>
            </a>
          </div>
          <div className={styles.mobileItem}>
            <LanguageSwitcher variant="mobile" />
          </div>
        </nav>
      )}

      {searchOpen && (
        <SearchPanel query={query} onQueryChange={setQuery} onClose={() => setSearchOpen(false)} inputRef={searchRef} />
      )}
    </header>
  );
}
