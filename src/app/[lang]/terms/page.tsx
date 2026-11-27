import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/components/legal/LegalPage";

export function generateMetadata({ params }: PageProps<"/[lang]/terms">): Promise<Metadata> {
  return legalMetadata("terms", params);
}

export default function TermsPage({ params }: PageProps<"/[lang]/terms">) {
  return <LegalPage slug="terms" params={params} />;
}
