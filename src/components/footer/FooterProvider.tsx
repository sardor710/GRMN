"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { ResolvedFooterColumn } from "@/lib/footer/schema";

// Plan M2: the footer columns configured in Admin ▸ Footer, resolved on the server for the current language
// (src/server/cms/footer.ts). null = no configuration (or no database): the footer shows the built-in columns.
const FooterContext = createContext<ResolvedFooterColumn[] | null>(null);

export function FooterProvider({ columns, children }: { columns: ResolvedFooterColumn[] | null; children: ReactNode }) {
  return <FooterContext.Provider value={columns}>{children}</FooterContext.Provider>;
}

export const useConfiguredFooter = (): ResolvedFooterColumn[] | null => useContext(FooterContext);
