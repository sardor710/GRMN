"use client";

// Owner 2026-12-06 (plan docs/plans/2026-12-06-preorder-eta-clients-categories-xl.md, M5): one client's details,
// every order and every purchased model with its serial numbers (to trace a serial back to a customer).
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Cake, Mail, Phone, UserRound } from "lucide-react";
import { AdminModal } from "@/components/admin/AdminModal";
import { formatKzt } from "@/lib/money";
import { useAdminFormat } from "@/lib/admin/format";
import { useStatusLabel } from "@/components/admin/ui";
import { cn } from "@/lib/utils";

interface ClientHistory {
  client: { id: string; name: string; phone: string | null; email: string | null; birthDate: string | null; gender: string | null; createdAt: string };
  orders: { id: string; number: string; placedAt: string; status: string; paymentStatus: string; fulfillmentStatus: string; total: { amountMinor: string }; itemCount: number }[];
  models: { orderId: string; orderNumber: string; orderedAt: string; productName: string; sku: string | null; variantName: string | null; quantity: number; serials: string[]; supply: string }[];
  /** 0040: devices the client added to My devices by hand (read-only here). */
  manualDevices?: { id: string; name: string; serial: string; purchasedOn: string | null; addedAt: string }[];
}

/** A stored calendar date (YYYY-MM-DD) as DD.MM.YYYY, the same in every admin language (no time zone shift). */
const birthday = (iso: string | null) => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "—";

/** Mount with key={clientId} so each client starts fresh. */
export function ClientDetailPanel({ clientId, onClose }: { clientId: string | null; onClose: () => void }) {
  const [data, setData] = useState<ClientHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"orders" | "models">("orders");
  const t = useTranslations("clients.history");
  const commonStatus = useStatusLabel();
  /** Order and payment codes the shared status list lacks (pending_payment, unpaid, …) are translated here. */
  const statusLabel = (code: string) => t.has(`status.${code}`) ? t(`status.${code}`) : commonStatus(code);
  const fmt = useAdminFormat();
  const loadFailed = t("loadFailed");

  useEffect(() => {
    if (!clientId) return;
    let live = true;
    fetch(`/api/admin/clients/history?id=${encodeURIComponent(clientId)}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json().catch(() => null) as (ClientHistory & { error?: { message?: string } }) | null;
        if (!live) return;
        if (!response.ok || !body?.client) setError(body?.error?.message ?? loadFailed);
        else setData(body);
      })
      .catch(() => { if (live) setError(loadFailed); });
    return () => { live = false; };
  }, [clientId, loadFailed]);

  const units = data?.models.reduce((sum, model) => sum + model.quantity, 0) ?? 0;
  return (
    <AdminModal isOpen={clientId !== null} onClose={onClose} title={data?.client.name || t("client")} subtitle={t("subtitle")} maxWidth="4xl">
      {error && <p role="alert" className="border border-garmin-error p-3 text-sm text-garmin-error">{error}</p>}
      {!data && !error && <p className="py-10 text-center text-sm text-muted-foreground">{t("loading")}</p>}
      {data && (
        <div className="space-y-5">
          <dl data-client-details className="grid gap-x-6 gap-y-3 border border-border p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex items-center gap-2"><Phone className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><dt className="sr-only">{t("phone")}</dt><dd className="tabular-nums">{data.client.phone ?? "—"}</dd></div>
            <div className="flex min-w-0 items-center gap-2"><Mail className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /><dt className="sr-only">{t("email")}</dt><dd className="truncate">{data.client.email ?? "—"}</dd></div>
            <div className="flex items-center gap-2"><Cake className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><dt className="text-muted-foreground">{t("birthday")}</dt><dd data-birthday className="tabular-nums">{birthday(data.client.birthDate)}</dd></div>
            <div className="flex items-center gap-2"><UserRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><dt className="text-muted-foreground">{t("gender")}</dt><dd>{data.client.gender ? (t.has(`genders.${data.client.gender}`) ? t(`genders.${data.client.gender}`) : data.client.gender) : "—"}</dd></div>
            <div className="flex items-center gap-2"><dt className="text-muted-foreground">{t("since")}</dt><dd className="tabular-nums">{fmt.date(data.client.createdAt)}</dd></div>
            <div className="flex items-center gap-2"><dt className="text-muted-foreground">{t("orders")}</dt><dd className="tabular-nums">{fmt.number(data.orders.length)} · {t("units", { count: units })}</dd></div>
          </dl>

          <div role="tablist" aria-label={t("tabsLabel")} className="flex border-b border-[#d9d9d9]">
            {([["orders", t("tabs.orders", { count: data.orders.length })], ["models", t("tabs.models", { count: data.models.length })]] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={cn("-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold", tab === id ? "border-black text-black" : "border-transparent text-neutral-600 hover:text-black")}>{label}</button>
            ))}
          </div>

          {tab === "orders" ? (
            data.orders.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{t("noOrders")}</p> : (
              <div className="overflow-x-auto border border-border">
                <table className="w-full text-left text-sm">
                  <thead><tr className="bg-muted text-xs font-bold uppercase text-black [&>th]:px-3 [&>th]:py-2"><th>{t("columns.order")}</th><th>{t("columns.date")}</th><th>{t("columns.status")}</th><th>{t("columns.payment")}</th><th className="text-right">{t("columns.items")}</th><th className="text-right">{t("columns.total")}</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {data.orders.map(order => (
                      <tr key={order.id} className="[&>td]:px-3 [&>td]:py-2">
                        <td><Link href={`/admin/orders?order=${order.id}`} className="font-medium tabular-nums underline hover:no-underline">{order.number}</Link></td>
                        <td className="tabular-nums">{fmt.date(order.placedAt)}</td>
                        <td>{statusLabel(order.fulfillmentStatus === "unfulfilled" ? order.status : order.fulfillmentStatus)}</td>
                        <td>{statusLabel(order.paymentStatus)}</td>
                        <td className="text-right tabular-nums">{order.itemCount}</td>
                        <td className="text-right font-semibold tabular-nums">{formatKzt({ minor: order.total.amountMinor }, fmt.locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (<>
            {data.models.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{t("noModels")}</p> : (
              <div className="overflow-x-auto border border-border">
                <table className="w-full text-left text-sm">
                  <thead><tr className="bg-muted text-xs font-bold uppercase text-black [&>th]:px-3 [&>th]:py-2"><th>{t("columns.model")}</th><th>SKU</th><th>{t("columns.serials")}</th><th className="text-right">{t("columns.qty")}</th><th>{t("columns.order")}</th><th>{t("columns.date")}</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {data.models.map((model, index) => (
                      <tr key={`${model.orderId}:${index}`} className="align-top [&>td]:px-3 [&>td]:py-2">
                        <td><span className="font-medium">{model.productName}</span>{model.variantName && <span className="block text-xs text-muted-foreground">{model.variantName}</span>}{model.supply === "preorder" && <span className="block text-xs text-[#9a3412]">{t("preorder")}</span>}</td>
                        <td className="tabular-nums text-xs">{model.sku ?? "—"}</td>
                        <td data-serials className="font-mono text-xs">{model.serials.length ? model.serials.join(", ") : <span className="font-sans text-muted-foreground">{t("notPacked")}</span>}</td>
                        <td className="text-right tabular-nums">{model.quantity}</td>
                        <td><Link href={`/admin/orders?order=${model.orderId}`} className="tabular-nums underline hover:no-underline">{model.orderNumber}</Link></td>
                        <td className="tabular-nums">{fmt.date(model.orderedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {/* 0040 (owner 2026-12-06): devices the client added in My devices ("Added by you"); not bought here, no warranty claim. */}
            {(data.manualDevices?.length ?? 0) > 0 && (
              <div className="mt-6" data-manual-devices>
                <h3 className="mb-2 text-sm font-bold text-black">{t("manual.title", { count: data.manualDevices?.length ?? 0 })}</h3>
                <div className="overflow-x-auto border border-border">
                  <table className="w-full text-left text-sm">
                    <thead><tr className="bg-muted text-xs font-bold uppercase text-black [&>th]:px-3 [&>th]:py-2"><th>{t("manual.device")}</th><th>{t("manual.serial")}</th><th>{t("manual.bought")}</th><th>{t("manual.added")}</th></tr></thead>
                    <tbody className="divide-y divide-border">
                      {data.manualDevices?.map(device => (
                        <tr key={device.id} className="align-top [&>td]:px-3 [&>td]:py-2">
                          <td className="font-medium">{device.name}</td>
                          <td className="font-mono text-xs">{device.serial}</td>
                          <td className="tabular-nums">{device.purchasedOn ? birthday(device.purchasedOn) : "—"}</td>
                          <td className="tabular-nums">{fmt.date(device.addedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>)}
        </div>
      )}
    </AdminModal>
  );
}
