import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/components/legal/LegalPage";

export function generateMetadata({ params }: PageProps<"/[lang]/privacy">): Promise<Metadata> {
  return legalMetadata("privacy", params);
}

export default function PrivacyPage({ params }: PageProps<"/[lang]/privacy">) {
  return <LegalPage slug="privacy" params={params} />;
}
