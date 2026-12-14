"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { ResolvedFooterBottom, ResolvedFooterColumn } from "@/lib/footer/schema";

// Plan M2: the footer configured in Admin ▸ Footer, resolved on the server for the current language
// (src/server/cms/footer.ts). A null part means "not configured": the footer shows the built-in one.
export type ConfiguredFooter = { columns: ResolvedFooterColumn[] | null } & ResolvedFooterBottom;
const BUILTIN: ConfiguredFooter = { columns: null, legal: null, copyright: null, showPayments: true };
const FooterContext = createContext<ConfiguredFooter>(BUILTIN);

export function FooterProvider({ footer, children }: { footer: ConfiguredFooter; children: ReactNode }) {
  return <FooterContext.Provider value={footer}>{children}</FooterContext.Provider>;
}

export const useConfiguredFooter = (): ConfiguredFooter => useContext(FooterContext);
