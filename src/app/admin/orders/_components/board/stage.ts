// Owner 2026-11-25 (plan docs/plans/2026-11-25-order-board-serials-xl.md, T4.1): rules of the admin order board.
// The server decides what is allowed; these only decide what the screen offers.
import type { AdminOrderSummaryDTO } from "../../../../../contracts/commerce.ts";

export type BoardStage = AdminOrderSummaryDTO["stage"];
export type NextAction = "pack" | "ship" | "deliver" | "pick_up";
export type BoardPeriod = "all" | "today" | "week" | "7d" | "30d" | "month" | "custom";

// English labels stay for callers outside the admin provider and the unit tests; the screens translate by code
// (orders.stage.<stageKey>, orders.stageHint.<stage>, orders.action.<actionKey>, orders.period.<value>).
export const BOARD_COLUMNS: readonly { stage: BoardStage; label: string; hint: string }[] = [
  { stage: "preorder", label: "Pre-orders", hint: "Pre-orders and requests: paid, waiting for stock (Allocate stock)" }, // i18n-ignore
  { stage: "new", label: "New", hint: "Placed, waiting to be packed" }, // i18n-ignore
  { stage: "packed", label: "Packed", hint: "Serials recorded, ready to ship" }, // i18n-ignore
  { stage: "shipped", label: "Shipped", hint: "On the way to the customer" }, // i18n-ignore
  { stage: "delivered", label: "Delivered", hint: "Moves to the archive tomorrow" }, // i18n-ignore
];

export const PERIOD_OPTIONS: readonly { value: BoardPeriod; label: string }[] = [
  { value: "all", label: "All time" }, { value: "today", label: "Today" }, { value: "week", label: "This week" }, // i18n-ignore
  { value: "7d", label: "Last 7 days" }, { value: "30d", label: "Last 30 days" }, { value: "month", label: "This month" }, // i18n-ignore
  { value: "custom", label: "Custom range" }, // i18n-ignore
];

const ACTION_BY_STAGE: Partial<Record<BoardStage, NextAction>> = { new: "pack", packed: "ship", shipped: "deliver" };
const NEXT_STAGE: Partial<Record<BoardStage, BoardStage>> = { new: "packed", packed: "shipped", shipped: "delivered" };
// 0033 (owner 2026-11-26): pickup orders go New → Ready for pickup (the Packed column) → Picked up (Delivered column).
const PICKUP_ACTION: Partial<Record<BoardStage, NextAction>> = { new: "pack", packed: "pick_up" };
const PICKUP_NEXT: Partial<Record<BoardStage, BoardStage>> = { new: "packed", packed: "delivered" };
export const ACTION_LABEL: Record<NextAction, string> = { pack: "Pack", ship: "Ship", deliver: "Mark delivered", pick_up: "Mark picked up" };

type CardOrder = Pick<AdminOrderSummaryDTO, "stage" | "paymentPill" | "archived" | "legacy" | "status" | "fulfillmentStatus"> & Partial<Pick<AdminOrderSummaryDTO, "fulfillmentMethod">>;
const isPickup = (order: CardOrder) => order.fulfillmentMethod === "pickup";

export type StageKey = BoardStage | "readyForPickup" | "pickedUp";
export type ActionKey = NextAction | "readyForPickup";
/** Message key of a card's step button (pickup orders say "Ready for pickup" instead of "Pack"). */
export function actionKey(order: CardOrder, step: NextAction): ActionKey {
  return isPickup(order) && step === "pack" ? "readyForPickup" : step;
}
/** Message key of a card's stage: pickup orders use pickup words. */
export function stageKey(order: CardOrder): StageKey {
  if (isPickup(order)) return order.stage === "packed" ? "readyForPickup" : order.stage === "delivered" ? "pickedUp" : "new";
  return order.stage;
}

/** The button text for a card's step (pickup orders say "Ready for pickup" instead of "Pack"). */
export function actionLabel(order: CardOrder, step: NextAction): string {
  return isPickup(order) && step === "pack" ? "Ready for pickup" : ACTION_LABEL[step];
}
/** What the customer-facing stage is called on a card: pickup orders use pickup words. */
export function stageLabel(order: CardOrder): string {
  if (isPickup(order)) return order.stage === "packed" ? "Ready for pickup" : order.stage === "delivered" ? "Picked up" : "New";
  return BOARD_COLUMNS.find(column => column.stage === order.stage)?.label ?? order.stage;
}

/** The one step a card offers, or null (unpaid, archived, imported, exception, cancellation pending, part-shipped). */
export function nextAction(order: CardOrder): NextAction | null {
  if (order.archived || order.legacy || order.status !== "confirmed" || order.fulfillmentStatus === "exception") return null;
  if (order.stage === "new" && order.paymentPill !== "paid") return null;
  if (order.fulfillmentStatus === "partially_shipped") return null;
  return (isPickup(order) ? PICKUP_ACTION : ACTION_BY_STAGE)[order.stage] ?? null;
}

/** Cards move one column forward, and only when that step is open. */
export function canDrop(order: CardOrder, target: BoardStage): boolean {
  return (isPickup(order) ? PICKUP_NEXT : NEXT_STAGE)[order.stage] === target && nextAction(order) !== null;
}

export interface ListFilters { view: "active" | "archive"; period: BoardPeriod; from?: string; to?: string; q: string; mode: string }
/** Query string for GET /api/admin/orders (the board loads up to 200 orders per page). */
export function listQuery(filters: ListFilters, cursor?: string | null): string {
  const query = new URLSearchParams({ limit: "200" });
  if (filters.mode) query.set("paymentMode", filters.mode);
  if (filters.view === "archive") query.set("view", "archive");
  if (filters.period === "custom") {
    if (filters.from && filters.to) { query.set("period", "custom"); query.set("from", filters.from); query.set("to", filters.to); }
  } else if (filters.period !== "all") query.set("period", filters.period);
  if (filters.q.trim()) query.set("q", filters.q.trim());
  if (cursor) query.set("cursor", cursor);
  return query.toString();
}

export interface ShippedItem { serials: { id: string; serial: string }[]; units: number }
export interface ReturnLine { orderItemId: string; quantity: number; serialIds?: string[] }
/**
 * Lines for a new return (final review 2026-11-26): an item whose shipped units have serials returns the picked
 * serials; an item without serials (a band, or a device shipped before serials were recorded) returns the typed count.
 */
export function returnLines(shipped: ReadonlyMap<string, ShippedItem>, picked: Readonly<Record<string, boolean>>, counts: Readonly<Record<string, string>>): ReturnLine[] {
  return [...shipped.entries()].flatMap(([orderItemId, entry]): ReturnLine[] => {
    if (entry.serials.length) {
      const serialIds = entry.serials.filter(serial => picked[serial.id]).map(serial => serial.id);
      return serialIds.length ? [{ orderItemId, quantity: serialIds.length, serialIds }] : [];
    }
    const quantity = Number(counts[orderItemId] ?? 0);
    return Number.isInteger(quantity) && quantity > 0 && quantity <= entry.units ? [{ orderItemId, quantity }] : [];
  });
}
