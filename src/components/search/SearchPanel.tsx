"use client";

import type { KeyboardEvent, RefObject } from "react";
import type { SearchResponse } from "@/contracts/search";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/i18n/useAppLocale";
import { useLocalizeHref } from "@/i18n/useLocalizeHref";
import { productPath } from "@/lib/catalog/product-url";
import { formatKzt } from "@/lib/money";
import { GhSearchIcon } from "../home/header-icons";
import { moveActive, searchPageHref, splitHighlight } from "./search-helpers";
import { useSearchSuggestions } from "./useSearchSuggestions";
import styles from "./SearchPanel.module.css";

const INPUT_ID = "home-search";
const LISTBOX_ID = "home-search-listbox";
const MAX_PRODUCTS = 6;
const optionId = (index: number) => `home-search-option-${index}`;

type Option =
  | { kind: "completion"; text: string; href: string }
  | { kind: "category"; text: string; href: string }
  | { kind: "product"; href: string }
  | { kind: "all"; href: string };

export interface SearchPanelProps {
  query: string;
  onQueryChange: (query: string) => void;
  onClose: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}

/**
 * The header search box and its predictions dropdown (garmin.com style): suggestions and category chips on the
 * left, products on the right, "See all results" at the bottom. One combined option list drives ↑/↓/Enter;
 * Escape and outside clicks are handled by the header. Hrefs are localized here and pushed as-is.
 */
export function SearchPanel({ query, onQueryChange, onClose, inputRef }: SearchPanelProps) {
  const t = useTranslations();
  const locale = useAppLocale();
  const localize = useLocalizeHref();
  const router = useRouter();
  const { data, loading } = useSearchSuggestions(query, locale);
  // The active option belongs to the result set it was picked in; new results start with nothing active.
  const [activeState, setActiveState] = useState<{ index: number; data: SearchResponse | null }>({ index: -1, data: null });
  const setActive = (index: number) => setActiveState({ index, data });

  const trimmed = query.trim();
  // The API gets the raw input; the results page gets the trimmed text the link shows.
  const resultsHref = localize(searchPageHref(trimmed));
  const completions = data?.completions ?? [];
  const categories = data?.categories ?? [];
  const hits = (data?.hits ?? []).slice(0, MAX_PRODUCTS);
  const hasResults = completions.length + categories.length + hits.length > 0;
  const expanded = Boolean(trimmed) && hasResults;

  // Visual order: suggestions, categories, products, see-all.
  const options: Option[] = hasResults
    ? [
        ...completions.map((text): Option => ({ kind: "completion", text, href: localize(searchPageHref(text)) })),
        ...categories.map((category): Option => ({ kind: "category", text: category.name, href: localize(`/c/${category.slug}`) })),
        ...hits.map((hit): Option => ({ kind: "product", href: localize(productPath(hit.productCode, hit.sku ?? undefined)) })),
        { kind: "all", href: resultsHref },
      ]
    : [];
  const current = activeState.data === data && activeState.index < options.length ? activeState.index : -1;
  const completionStart = 0;
  const categoryStart = completions.length;
  const productStart = categoryStart + categories.length;
  const allIndex = options.length - 1;

  const choose = (option: Option) => {
    if (option.kind === "completion") onQueryChange(option.text);
    setActive(-1);
    onClose();
  };
  const go = (option: Option) => {
    choose(option);
    router.push(option.href);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // An IME (Cyrillic/Kazakh layouts, Android keyboards) owns Enter and the arrows while it composes.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive(moveActive(current, options.length, event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (current >= 0) go(options[current]);
      else if (trimmed) go({ kind: "all", href: resultsHref });
    }
  };

  const optionProps = (index: number) => ({
    id: optionId(index),
    role: "option",
    "aria-selected": index === current,
    tabIndex: -1,
    prefetch: false,
    href: options[index].href,
    onClick: () => choose(options[index]),
    onPointerMove: () => {
      if (index !== current) setActive(index);
    },
  });

  return (
    <div className={styles.panel}>
      <label htmlFor={INPUT_ID} className={styles.label}>{t("Header.searchHeading")}</label>
      <div className={styles.box}>
        <GhSearchIcon />
        <input
          id={INPUT_ID}
          ref={inputRef}
          value={query}
          role="combobox"
          aria-expanded={expanded}
          aria-controls={expanded ? LISTBOX_ID : undefined}
          aria-autocomplete="list"
          aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          onChange={(event) => {
            setActive(-1);
            onQueryChange(event.target.value);
          }}
          onKeyDown={onKeyDown}
          placeholder={t("Header.searchPlaceholder")}
          autoComplete="off"
          enterKeyHint="search"
        />
        <button type="button" onClick={() => { onQueryChange(""); onClose(); }} aria-label={t("Header.closeSearch")}>×</button>
      </div>

      {expanded && (
        <div id={LISTBOX_ID} role="listbox" aria-label={t("Header.searchHeading")} aria-busy={loading} className={styles.dropdown}>
          <div className={styles.columns}>
            {(completions.length > 0 || categories.length > 0) && (
              <div className={styles.side}>
                {completions.length > 0 && (
                  <div role="group" aria-label={t("Header.suggestions")} className={styles.group}>
                    <span className={styles.heading} aria-hidden="true">{t("Header.suggestions")}</span>
                    {completions.map((text, i) => (
                      <Link key={`c-${text}`} {...optionProps(completionStart + i)} className={styles.suggestion}>
                        {splitHighlight(text, query).map((part, p) => (part.match ? <strong key={p}>{part.text}</strong> : <span key={p}>{part.text}</span>))}
                      </Link>
                    ))}
                  </div>
                )}
                {categories.length > 0 && (
                  <div role="group" aria-label={t("Header.categories")} className={styles.group}>
                    <span className={styles.heading} aria-hidden="true">{t("Header.categories")}</span>
                    <div className={styles.chips}>
                      {categories.map((category, i) => (
                        <Link key={`k-${category.slug}`} {...optionProps(categoryStart + i)} className={styles.chip}>
                          {category.name}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            {hits.length > 0 && (
              <div role="group" aria-label={t("Header.products")} className={`${styles.group} ${styles.products}`}>
                <span className={styles.heading} aria-hidden="true">{t("Header.products")}</span>
                {hits.map((hit, i) => (
                  <Link key={`p-${hit.productCode}-${hit.sku ?? ""}`} {...optionProps(productStart + i)} className={styles.product}>
                    <span className={styles.thumb}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {hit.image ? <img src={hit.image} alt="" width={56} height={56} loading="lazy" decoding="async" /> : null}
                    </span>
                    <span className={styles.productText}>
                      <span className={styles.productName}>{hit.name}</span>
                      <span className={styles.price}>
                        {/* 0037: a 0 price is only ever the hidden price of a request-only model. */}
                        <span className={styles.amount}>{hit.amountMinor === 0 ? t("ProductCard.priceOnRequest") : formatKzt({ minor: hit.amountMinor }, locale)}</span>
                        {hit.compareAtMinor !== null && hit.compareAtMinor > hit.amountMinor && (
                          <s className={styles.compareAt}>{formatKzt({ minor: hit.compareAtMinor }, locale)}</s>
                        )}
                      </span>
                      {!hit.available && <span className={styles.stock}>{t("Header.outOfStock")}</span>}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className={styles.footer}>
            <Link {...optionProps(allIndex)} className={styles.seeAll}>
              {t("Header.seeAll", { query: trimmed })}
            </Link>
          </div>
        </div>
      )}

      {trimmed && data && !hasResults && !loading && (
        <div className={styles.empty}>
          <p>{t("Header.noResults")}</p>
          <Link href={resultsHref} onClick={onClose} className={styles.seeAll}>
            {t("Header.seeAll", { query: trimmed })}
          </Link>
        </div>
      )}
    </div>
  );
}
