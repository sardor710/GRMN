"use client";

import { useCallback } from "react";
import { useLocale, useTranslations } from "next-intl";
import { apiErrorText } from "@/lib/api-error";

/** `(error, fallback?) => text`: a server error in the page language (see src/lib/api-error.ts). */
export function useApiErrorText() {
  const t = useTranslations("ApiErrors");
  const locale = useLocale();
  return useCallback((error: unknown, fallback?: string): string => apiErrorText(error, locale, (key, values) => t(key, values), fallback ?? t("requestFailed")), [t, locale]);
}
