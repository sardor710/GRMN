"use client";

// Owner 2026-12-06 (plan docs/plans/2026-12-06-preorder-eta-clients-categories-xl.md, M3): pre-order (tick, ETA,
// limit) and request-only per variant, shown inside the Variants table rows. Saved at once through
// /api/admin/products/selling (outside the product's versioned Save). Rows are matched to the editor's variants by
// SKU (case-insensitive): the product save itself matches variants by SKU, editor ids are not database ids.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

export interface VariantSellingDTO {
  id: string; sku: string; name: string | null; status: string;
  preorderEnabled: boolean; preorderLimit: number | null; requestOnly: boolean; preorderEta: string | null; preorderOutstanding: number;
}
export interface VariantSellingChange { preorderEnabled?: boolean; preorderLimit?: number | null; preorderEta?: string | null; requestOnly?: boolean }
export interface VariantSellingApi {
  /** Lower-cased SKU → stored selling row. */
  bySku: ReadonlyMap<string, VariantSellingDTO>;
  loaded: boolean;
  saving: boolean;
  error: string | null;
  /** Saves for the given database variant ids; resolves false (with `error` set) when refused. */
  setVariants: (variantIds: string[], change: VariantSellingChange) => Promise<boolean>;
}

/** `refresh` changes after a product save so newly created variants appear. */
export function useVariantSelling(productKey: string | undefined, refresh?: unknown): VariantSellingApi {
  const t = useTranslations("products");
  const [rows, setRows] = useState<VariantSellingDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  const key = productKey?.trim() || undefined;

  useEffect(() => {
    if (!key) return;
    let live = true;
    fetch(`/api/admin/products/selling?productId=${encodeURIComponent(key)}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json().catch(() => null) as { variants?: VariantSellingDTO[]; error?: { message?: string } } | null;
        if (!live) return;
        if (response.ok && body?.variants) setRows(body.variants);
        else setError(body?.error?.message ?? t("selling.loadFailed"));
      })
      .catch(() => { if (live) setError(t("selling.loadFailed")); });
    return () => { live = false; };
  }, [key, refresh, t]);

  const setVariants = useCallback((variantIds: string[], change: VariantSellingChange): Promise<boolean> => {
    if (!key || !variantIds.length) return Promise.resolve(false);
    const send = async () => {
      pending.current += 1; setSaving(true); setError(null);
      try {
        const response = await fetch("/api/admin/products/selling", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "variants", productId: key, variantIds, ...change }) });
        const body = await response.json().catch(() => null) as { variants?: VariantSellingDTO[]; error?: { message?: string } } | null;
        if (response.ok && body?.variants) { setRows(body.variants); return true; }
        setError(body?.error?.message ?? t("selling.couldNotSave"));
        return false;
      } catch { setError(t("selling.couldNotSave")); return false; }
      finally { pending.current -= 1; if (pending.current === 0) setSaving(false); }
    };
    // One after another, so a limit typed and then a tick land in that order.
    const run = queue.current.then(send, send);
    queue.current = run;
    return run;
  }, [key, t]);

  const bySku = useMemo(() => new Map((rows ?? []).map(row => [row.sku.trim().toLowerCase(), row])), [rows]);
  return { bySku, loaded: rows !== null, saving, error, setVariants };
}
