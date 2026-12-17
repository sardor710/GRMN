"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { adminErrorText, type AdminErrorTranslate } from "./client-error";

/** `errorText(error, fallback)`: the admin-language text of a failure (see client-error.ts). */
export function useAdminErrorText() {
  const t = useTranslations("common.clientErrors");
  return useCallback((error: unknown, fallback = "") => adminErrorText(error, t as AdminErrorTranslate, fallback), [t]);
}
