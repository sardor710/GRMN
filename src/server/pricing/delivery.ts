/** One cart line as delivery sees it (plan 2026-12-04 F2). */
export interface DeliveryLine { mode: "free" | "fixed"; feeMinor: bigint | null; quantity: number }
export interface DeliveryOptions { pickup: boolean; goods: bigint; freeFrom: bigint | null; bandAmount: bigint }

/**
 * Owner rule 2026-12-04: when the cart holds fixed-fee products, delivery is the sum of their fees per unit and free
 * products ride along at no charge. A cart of only free products keeps the store rule (free from the minimum order,
 * otherwise the store's delivery fee). Pickup never pays delivery.
 */
export function deliveryCharge(lines: readonly DeliveryLine[], options: DeliveryOptions): bigint {
  if (options.pickup) return BigInt(0);
  const fixed = lines.filter(line => line.mode === "fixed" && line.feeMinor !== null);
  if (fixed.length) return fixed.reduce((sum, line) => sum + (line.feeMinor as bigint) * BigInt(line.quantity), BigInt(0));
  return options.freeFrom !== null && options.goods >= options.freeFrom ? BigInt(0) : options.bandAmount;
}
