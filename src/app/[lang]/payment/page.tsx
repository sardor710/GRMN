import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/components/legal/LegalPage";

export function generateMetadata({ params }: PageProps<"/[lang]/payment">): Promise<Metadata> {
  return legalMetadata("payment", params);
}

export default function PaymentPage({ params }: PageProps<"/[lang]/payment">) {
  return <LegalPage slug="payment" params={params} />;
}
