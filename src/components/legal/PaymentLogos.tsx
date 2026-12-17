/* eslint-disable @next/next/no-img-element -- tiny local SVG marks; next/image adds nothing here */
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// Official VISA and Mastercard marks, served from /images/payments (no hot-linking). Each sits on a white tile
// so it stays visible on the black footer.
export function PaymentLogos({ className, size = "md" }: { className?: string; size?: "sm" | "md" }) {
  const t = useTranslations("Footer");
  const tile = size === "sm" ? "h-[30px] w-[48px] px-[6px]" : "h-[44px] w-[72px] px-[10px]";
  return (
    <ul className={cn("m-0 flex list-none items-center gap-2 p-0", className)} aria-label={t("paymentMethods")}>
      <li className={cn("flex items-center justify-center rounded-[4px] border border-neutral-200 bg-white", tile)}>
        <img src="/images/payments/visa.svg" alt="VISA" className="block h-auto w-full" width={1000} height={325} />
      </li>
      <li className={cn("flex items-center justify-center rounded-[4px] border border-neutral-200 bg-white", tile)}>
        <img src="/images/payments/mastercard.svg" alt="Mastercard" className="block h-[78%] w-auto" width={999} height={776} />
      </li>
    </ul>
  );
}
