import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/components/legal/LegalPage";

export function generateMetadata({ params }: PageProps<"/[lang]/about">): Promise<Metadata> {
  return legalMetadata("about", params);
}

export default function AboutPage({ params }: PageProps<"/[lang]/about">) {
  return <LegalPage slug="about" params={params} />;
}
