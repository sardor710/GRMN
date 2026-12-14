"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { footerColumns, footerLegalLinks } from "@/lib/content";
import { PaymentLogos } from "@/components/legal/PaymentLogos";
import { FooterChevronDownIcon } from "./footer-icons";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import styles from "./HomeFooter.module.css";
import { useLocalizeHref } from "@/i18n/useLocalizeHref";
import { useConfiguredFooter } from "@/components/footer/FooterProvider";

// Owner 2026-11-25: only the entries in footerColumns (src/lib/content.ts); the For Business column, the social
// icons and the garmin.com legal links are gone. An entry without href is plain text. Since 2026-11-27 the legal row
// links our own pages (footerLegalLinks) and shows the VISA / Mastercard marks.

// Live uses a "Superscripts-Roboto" face that draws ® as a small raised glyph.
function renderLabel(label: string) {
  const parts = label.split("®");
  if (parts.length === 1) return label;
  return parts.flatMap((part, index) =>
    index === 0 ? [part] : [<span key={index} className={styles.reg}>®</span>, part],
  );
}

export function HomeFooter() {
  const t = useTranslations();
  const localize = useLocalizeHref();
  const [open, setOpen] = useState<string | null>(null);
  // Admin ▸ Footer: when configured, its columns replace the built-in ones (same markup and styles).
  const { columns: configured, legal, copyright, showPayments } = useConfiguredFooter();

  return (
    <footer className={styles.footer} data-home="footer">
      <nav className={styles.nav} aria-label={t("Footer.navLabel")}>
        <ul className={styles.columns}>
          {configured
            ? configured.map((column) => {
                const expanded = open === column.id;
                const panelId = `gf-${column.id}`;
                return (
                  <li className={styles.column} key={column.id} data-open={expanded || undefined}>
                    <button
                      type="button"
                      className={styles.heading}
                      aria-expanded={expanded}
                      aria-controls={panelId}
                      onClick={() => setOpen(expanded ? null : column.id)}
                    >
                      <span>{column.title}</span>
                      <FooterChevronDownIcon aria-hidden="true" className={styles.chevron} />
                    </button>
                    <ul className={styles.links} id={panelId}>
                      {column.items.map((item) => (
                        <li key={item.id}>
                          {!item.href
                            ? <span className={styles.plain}>{renderLabel(item.label)}</span>
                            : item.external
                            ? <a href={item.href} {...(item.href.startsWith("https://") ? { target: "_blank" } : {})} rel="noopener noreferrer">{renderLabel(item.label)}</a>
                            : <a href={localize(item.href)}>{renderLabel(item.label)}</a>}
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })
            : footerColumns.map((column) => {
            const expanded = open === column.id;
            const panelId = `gf-${column.id}`;
            return (
              <li className={styles.column} key={column.id} data-open={expanded || undefined}>
                <button
                  type="button"
                  className={styles.heading}
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => setOpen(expanded ? null : column.id)}
                >
                  <span>{t(column.headingKey)}</span>
                  <FooterChevronDownIcon aria-hidden="true" className={styles.chevron} />
                </button>
                <ul className={styles.links} id={panelId}>
                  {column.links.map((link) => (
                    <li key={link.labelKey}>
                      {link.href
                        ? <a href={link.href.startsWith("/") ? localize(link.href) : link.href}>{renderLabel(t(link.labelKey))}</a>
                        : <span className={styles.plain}>{renderLabel(t(link.labelKey))}</span>}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className={styles.company}>
        <div className={styles.locale}>
          <a href={localize("/select-a-location")}>{t("Footer.region")}</a>
          <LanguageSwitcher variant="footer" />
        </div>
      </div>
      {/* Freedom Pay approval 2026-11-27: legal pages, accepted cards and the 2026 copyright, laid out like garmin.com. */}
      <div className={styles.legal}>
        <div>
          <p>{copyright ?? t("Footer.copyright")}</p>
        </div>
        <ul>
          {legal
            ? legal.map((item) => (
                <li key={item.id}>
                  {!item.href
                    ? <span className={styles.plain}>{item.label}</span>
                    : item.external
                    ? <a href={item.href} {...(item.href.startsWith("https://") ? { target: "_blank" } : {})} rel="noopener noreferrer">{item.label}</a>
                    : <a href={localize(item.href)}>{item.label}</a>}
                </li>
              ))
            : footerLegalLinks.map((link) => (
                <li key={link.href}><a href={localize(link.href)}>{t(link.labelKey)}</a></li>
              ))}
        </ul>
      </div>
      {showPayments && (
        <div className={styles.payments}>
          <span>{t("Footer.paymentMethods")}</span>
          <PaymentLogos size="sm" />
        </div>
      )}
    </footer>
  );
}
