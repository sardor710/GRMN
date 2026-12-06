"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { describeTarget, loadDiscountTargets, type DiscountTargets, type TargetValue } from "./targets-client";

/** The scope of a discount in a list row, with category, product and SKU names once the picker data is loaded. */
export function TargetSummary({ value }: { value: TargetValue }) {
  const t = useTranslations("discounts.summary");
  const [targets, setTargets] = useState<DiscountTargets | null>(null);
  useEffect(() => {
    if (value.scope === "all") return;
    let live = true;
    loadDiscountTargets().then(data => { if (live) setTargets(data); }, () => {});
    return () => { live = false; };
  }, [value.scope]);
  const text = describeTarget(value, targets, t);
  return <span className="line-clamp-2 text-xs text-black" title={text}>{text}</span>;
}
