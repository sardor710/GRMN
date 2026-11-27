import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/components/legal/LegalPage";

export function generateMetadata({ params }: PageProps<"/[lang]/offer">): Promise<Metadata> {
  return legalMetadata("offer", params);
}

export default function OfferPage({ params }: PageProps<"/[lang]/offer">) {
  return <LegalPage slug="offer" params={params} />;
}
