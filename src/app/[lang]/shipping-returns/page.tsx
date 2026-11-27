import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/components/legal/LegalPage";

export function generateMetadata({ params }: PageProps<"/[lang]/shipping-returns">): Promise<Metadata> {
  return legalMetadata("shipping-returns", params);
}

export default function ShippingReturnsPage({ params }: PageProps<"/[lang]/shipping-returns">) {
  return <LegalPage slug="shipping-returns" params={params} />;
}
