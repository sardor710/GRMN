import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/components/legal/LegalPage";

export function generateMetadata({ params }: PageProps<"/[lang]/contact">): Promise<Metadata> {
  return legalMetadata("contact", params);
}

export default function ContactPage({ params }: PageProps<"/[lang]/contact">) {
  return <LegalPage slug="contact" params={params} />;
}
