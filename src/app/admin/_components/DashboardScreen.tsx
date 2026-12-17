"use client";

import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";
import { readDashboardCollection } from "@/lib/dashboard-access";

import { useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { DashboardHeader } from "@/components/admin/DashboardHeader";
import { LowStockAlerts } from "@/components/admin/LowStockAlerts";
import { cn } from "@/lib/utils";
import type { Order, Client, CMSProduct } from "@/lib/cms/types";
import { createActionGuard, outcomeOf, type ActionOutcome } from "@/lib/admin/action-guard";
import { dayMonth } from "./locale-format";

// Legacy JSON mode dashboard. Task 5b.1: it shows only what the store file holds (paid order totals,
// counts, recent orders, low stock, recent clients) in the same Garmin styling as the PostgreSQL
// ReportsScreen. The invented charts, growth percentages, currency switcher and activity feed are gone.

interface DashboardData {
  totalRevenue: number;
  /** "KZT" only when every paid order is marked KZT; otherwise the total is a plain number. */
  revenueCurrency?: "KZT";
  totalClients: number;
  totalProducts: number;
  publishedProducts: number;
  activeDiscounts: number;
  publishedBlogs: number;
  totalOrders: number;
  pendingOrders: number;
  recentOrders: Order[];
  recentClients: Client[];
  products: CMSProduct[];
}

type OrderFilter = "all" | "processing" | "delivered";
const ORDER_FILTERS: OrderFilter[] = ["all", "processing", "delivered"];

function Tile({ title, value, foot }: { title: string; value: ReactNode; foot?: ReactNode }) {
  return (
    <div className="border border-garmin-control p-4">
      <p className="text-sm font-medium tracking-[0.64px] text-black">{title}</p>
      <div className="mt-2 text-2xl font-bold leading-[30px] tabular-nums text-black">{value}</div>
      {foot && <div className="mt-1 text-sm text-muted-foreground">{foot}</div>}
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="border border-garmin-control p-4">
      <div className="mb-4 flex items-end justify-between gap-3 border-b border-garmin-rule pb-3.5">
        <h2 className="font-sans text-sm font-medium tracking-[0.64px] text-black">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function AdminDashboardPage() {
  const t = useTranslations("dashboard");
  const errorText = useAdminErrorText();
  const fmt = useAdminFormat();
  const day = dayMonth(fmt.locale);
  const fulfillmentLabel = (code: string) => t.has(`fulfillment.${code}`) ? t(`fulfillment.${code}`) : code.replace(/_/g, " ");
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const loadDashboard = useCallback(async () => {
    try {
      setIsRefreshing(true);
      setUnavailable(null);
      const [ordersRes, clientsRes, productsRes, discountsRes, blogsRes] =
        await Promise.all([
          fetch("/api/admin/orders"),
          fetch("/api/admin/clients"),
          fetch("/api/admin/products"),
          fetch("/api/admin/discounts"),
          fetch("/api/admin/blogs"),
        ]);

      const [orders, clients, products, discounts, blogs] = await Promise.all([
        readDashboardCollection<Order>(ordersRes, "orders"),
        readDashboardCollection<Client>(clientsRes, "clients"),
        readDashboardCollection<CMSProduct>(productsRes, "products"),
        readDashboardCollection<{ status: string }>(discountsRes, "discounts"),
        readDashboardCollection<{ status: string }>(blogsRes, "blogs"),
      ]);

      const paid = orders.filter((o) => o.paymentStatus === "paid");
      const totalRev = paid.reduce((sum, o) => sum + o.total, 0);

      setData({
        totalRevenue: totalRev,
        revenueCurrency: paid.length > 0 && paid.every((o) => o.currency === "KZT") ? "KZT" : undefined,
        totalClients: clients.length,
        totalProducts: products.length,
        publishedProducts: products.filter((p: { status: string }) => p.status === "published").length,
        activeDiscounts: discounts.filter((d: { status: string }) => d.status === "active").length,
        publishedBlogs: blogs.filter((b: { status: string }) => b.status === "published").length,
        totalOrders: orders.length,
        pendingOrders: orders.filter((o) => o.fulfillmentStatus === "processing").length,
        recentOrders: orders,
        recentClients: clients,
        products,
      });
    } catch (err) {
      setData(null);
      setUnavailable(err instanceof Error && err.message ? errorText(err) : t("legacy.unavailableText"));
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, [t, errorText]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Quick restock action: one request per product at a time, and one idempotency key per user action
  // (kept for a retry after an unknown outcome, so a lost response can never restock twice).
  const [restockGuard] = useState(() => createActionGuard(() => `restock:${crypto.randomUUID()}`));
  const handleRestockProduct = async (productId: string, addedStock: number) => {
    if (!data) return;
    const target = data.products.find((p) => p.id === productId);
    if (!target) return;
    const action = restockGuard.begin(productId, String(addedStock));
    if (!action) return;
    let outcome: ActionOutcome = "unknown";
    try {
      // PostgreSQL: an audited inventory-ledger receipt (+N). The legacy JSON store (501 here) keeps
      // its whole-product save.
      let res = await fetch("/api/admin/catalog/restock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, quantity: addedStock, idempotencyKey: action.idempotencyKey }),
      });
      outcome = res.status === 501 ? "done" : outcomeOf(res.status);
      if (res.status === 501) {
        res = await fetch("/api/admin/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...Object.fromEntries(Object.entries(target).filter(([key]) => key !== "createdAt")),
            stock: target.stock + addedStock,
          }),
        });
      }

      if (res.ok) {
        setData((prev) => {
          if (!prev) return null;
          return {
            ...prev,
            products: prev.products.map((p) =>
              p.id === productId ? { ...p, stock: p.stock + addedStock } : p
            ),
          };
        });
        showToast(t("legacy.restocked", { name: target.name, count: addedStock }));
      } else {
        showToast(outcome === "unknown" ? t("legacy.restockUnknown", { count: addedStock }) : t("legacy.restockFailed"));
      }
    } catch (err) {
      console.error("Failed to restock:", err);
      showToast(t("legacy.restockUnknown", { count: addedStock }));
    } finally {
      restockGuard.settle(productId, outcome);
    }
  };

  const filteredOrders = useMemo(() => {
    if (!data) return [];
    return data.recentOrders.filter((ord) => {
      const matchSearch =
        ord.orderNumber.toLowerCase().includes(orderSearch.toLowerCase()) ||
        ord.clientName.toLowerCase().includes(orderSearch.toLowerCase()) ||
        ord.clientEmail.toLowerCase().includes(orderSearch.toLowerCase());

      if (!matchSearch) return false;

      if (orderFilter === "processing") return ord.fulfillmentStatus === "processing";
      if (orderFilter === "delivered") return ord.fulfillmentStatus === "delivered" || ord.fulfillmentStatus === "shipped";
      return true;
    });
  }, [data, orderSearch, orderFilter]);

  if (unavailable) return (
    <div role="alert" className="space-y-4 border border-garmin-control bg-white p-6">
      <h1 className="g-heading g-h2 text-black">{t("legacy.unavailable")}</h1>
      <p className="text-sm text-muted-foreground">{unavailable}</p>
      <button type="button" onClick={loadDashboard} disabled={isRefreshing} className="g-btn g-btn--secondary">{t("legacy.retry")}</button>
    </div>
  );

  const pending = loading || !data;

  return (
    <div className="space-y-6">
      {toastMessage && (
        <div role="status" className="fixed bottom-6 right-6 z-50 bg-black px-5 py-3 text-sm text-white">
          {toastMessage}
        </div>
      )}

      <DashboardHeader onRefresh={loadDashboard} isRefreshing={isRefreshing} />

      <section aria-label={t("totals")} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile title={t("tiles.revenue")} value={pending ? "…" : fmt.amount(data.totalRevenue, data.revenueCurrency)} foot={t("legacy.paidInStoreFile")} />
        <Tile title={t("tiles.orders")} value={pending ? "…" : fmt.number(data.totalOrders)} foot={pending ? null : t("legacy.processingCount", { count: fmt.number(data.pendingOrders) })} />
        <Tile title={t("legacy.clients")} value={pending ? "…" : fmt.number(data.totalClients)} />
        <Tile title={t("legacy.products")} value={pending ? "…" : fmt.number(data.publishedProducts)} foot={pending ? null : t("legacy.publishedOf", { total: fmt.number(data.totalProducts) })} />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card
            title={t("recent.title")}
            action={<Link href="/admin/orders" className="text-sm tracking-[0.64px] text-black underline hover:no-underline">{t("legacy.allOrders")}</Link>}
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div role="group" aria-label={t("legacy.fulfillmentFilter")} className="flex gap-2">
                {ORDER_FILTERS.map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    aria-pressed={orderFilter === tab}
                    onClick={() => setOrderFilter(tab)}
                    className={cn("g-btn g-btn--sm", orderFilter === tab ? "g-btn--black" : "g-btn--secondary")}
                  >
                    {t(`legacy.filter.${tab}`)}
                  </button>
                ))}
              </div>
              <input
                type="search"
                aria-label={t("legacy.searchOrders")}
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder={t("legacy.searchPlaceholder")}
                className="h-10 w-full border border-garmin-control bg-white px-3 text-sm text-black focus:border-black focus:outline-none sm:w-64"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-muted text-xs font-bold tracking-[-0.2px] text-black">
                    <th className="px-3 py-2">{t("recent.order")}</th>
                    <th className="px-3 py-2">{t("legacy.customer")}</th>
                    <th className="px-3 py-2 text-right">{t("recent.total")}</th>
                    <th className="px-3 py-2">{t("recent.fulfillment")}</th>
                    <th className="px-3 py-2">{t("byDay.date")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-garmin-rule">
                  {pending ? (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">{t("legacy.loadingOrders")}</td></tr>
                  ) : filteredOrders.length === 0 ? (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">{t("legacy.noOrders")}</td></tr>
                  ) : (
                    filteredOrders.slice(0, 5).map((ord) => (
                      <tr key={ord.id}>
                        <td className="px-3 py-3 font-bold tabular-nums">{ord.orderNumber}</td>
                        <td className="px-3 py-3">
                          <p>{ord.clientName}</p>
                          <p className="max-w-[180px] truncate text-muted-foreground">{ord.clientEmail}</p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums">{fmt.amount(ord.total, ord.currency)}</td>
                        <td className="px-3 py-3">{fulfillmentLabel(ord.fulfillmentStatus)}</td>
                        <td className="whitespace-nowrap px-3 py-3 tabular-nums text-muted-foreground">
                          {day(ord.createdAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <LowStockAlerts products={data?.products || []} onRestockProduct={handleRestockProduct} />

          <Card
            title={t("legacy.recentClients")}
            action={<Link href="/admin/clients" className="text-sm tracking-[0.64px] text-black underline hover:no-underline">{t("legacy.allClients")}</Link>}
          >
            {pending ? (
              <p className="text-sm text-muted-foreground">{t("legacy.loadingClients")}</p>
            ) : data.recentClients.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("legacy.noClients")}</p>
            ) : (
              <ul className="divide-y divide-garmin-rule text-sm">
                {data.recentClients.slice(0, 4).map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate">{c.name}</p>
                      <p className="text-muted-foreground">{c.country} · {t("legacy.orderCount", { count: c.ordersCount ?? 0 })}</p>
                    </div>
                    <span className="whitespace-nowrap font-bold tabular-nums">{fmt.amount(c.totalSpent, c.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
