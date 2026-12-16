import "server-only";
import type { PoolClient } from "pg";

// Task 3.1 (owner decision 2026-11-19): the "Demo checkout" store setting. It is
// store_settings.payment_mode='demo', on by default and on every environment (production included)
// until launch. DEMO_CHECKOUT_DISABLED=1 forces it off whatever the setting says. While demo is on,
// checkout offers only the simulated demo method and refuses the real-money manual method; while it
// is off, checkout offers only manual. The two are never offered together.
// beta5 merge (D03a): while demo purchases are enabled (the sandbox adapter is registered), the
// "Demo checkout" method is sandbox instead of demo: the order is captured at once and paid (Demo).

type Queryable = Pick<PoolClient, "query">;
type Env = Readonly<Record<string, string | undefined>>;

export type CheckoutPaymentMethod = "demo" | "manual" | "sandbox" | "freedompay";
/**
 * FreedomPay card payments: "live" = real money for every shopper (FREEDOMPAY_PUBLIC=1), "staff" = signed-in staff only
 * (test mode, or real money before FREEDOMPAY_PUBLIC=1), null = not configured.
 */
export type CardPayments = "live" | "staff" | null;

/** True when DEMO_CHECKOUT_DISABLED=1 forces demo checkout off. */
export function demoCheckoutForcedOff(env: Env = process.env): boolean {
  return env.DEMO_CHECKOUT_DISABLED === "1";
}

/** Whether checkout runs in demo mode: the store setting is 'demo' and the environment does not force it off. */
export async function demoCheckoutEnabled(db: Queryable, env: Env = process.env): Promise<boolean> {
  if (demoCheckoutForcedOff(env)) return false;
  const row = (await db.query<{ payment_mode: string }>("SELECT payment_mode FROM store_settings WHERE id=1")).rows[0];
  return row?.payment_mode === "demo";
}

/**
 * The payment methods checkout offers now: while demo checkout is on, sandbox when demo purchases are
 * enabled (`sandbox` true: the adapter is registered) and demo otherwise; while it is off, only manual, or only
 * FreedomPay card payment once it is configured for live money (owner 2026-12-15: it replaces the manual method,
 * the two are never offered together). A staff-only FreedomPay adapter (test mode, or real money before FREEDOMPAY_PUBLIC=1) is offered to signed-in staff only,
 * whatever the demo setting says, so the store can be tried before it goes live; shoppers keep their usual method.
 */
export async function availablePaymentMethods(db: Queryable, env: Env = process.env, sandbox = false, card: CardPayments = null, staff = false): Promise<CheckoutPaymentMethod[]> {
  if (card === "staff" && staff) return ["freedompay"];
  if (!(await demoCheckoutEnabled(db, env))) return [card === "live" ? "freedompay" : "manual"];
  return sandbox ? ["sandbox"] : ["demo"];
}

/** How the registered adapters take card payments: the FreedomPay adapter's environment, if one is registered. */
export function cardPayments(providers: ReadonlyMap<string, { environment: string; staffOnly?: boolean }> | undefined): CardPayments {
  const adapter = providers?.get("freedompay");
  return !adapter ? null : adapter.environment === "live" && adapter.staffOnly !== true ? "live" : "staff";
}
