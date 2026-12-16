import "server-only";
import { createDemoProvider } from "./demo.ts";
import { createFreedomPayProvider, freedomPayConfigFromEnv } from "./freedompay.ts";
import { createManualProvider } from "./manual-provider.ts";
import { createSandboxProvider, demoPurchasesGate } from "./sandbox.ts";
import { createPaymentProviders, type PaymentProvider, type PaymentProviders } from "./provider.ts";

// Task 14B, O07, D03a. The providers this application registers:
// - demo: simulated; checkout offers it while the "Demo checkout" setting is on (Task 3.1) and demo purchases are not enabled;
// - manual: real money that staff confirm by hand (Task 21C), offered while "Demo checkout" is off. It takes no webhooks;
// - sandbox: the auto-capture adapter for demo purchases, only when they are enabled (D03a: DEMO_PURCHASES=1;
//   refused with NODE_ENV=production unless DEMO_PURCHASES_ALLOW_PRODUCTION=1, and refused next to a live
//   provider). While registered it replaces demo as the "Demo checkout" method.
// FreedomPay (owner 2026-12-15) is the one real online provider; with no FreedomPay credentials every webhook path
// answers 404. Kaspi Pay and a second provider stay in the deferred backlog.

/** The adapters for an environment. Exported for tests; the application uses paymentProviders(). */
export function configuredPaymentProviders(env: Readonly<Record<string, string | undefined>>): PaymentProvider[] {
  const list: PaymentProvider[] = [createDemoProvider(), createManualProvider()];
  // Owner 2026-12-15: FreedomPay card payments, registered only when FREEDOMPAY_MERCHANT_ID and FREEDOMPAY_SECRET_KEY are
  // both set (see deploy/env.example). Without them the registry is exactly what it was, and its webhook path answers 404.
  const freedomPay = freedomPayConfigFromEnv(env);
  if (freedomPay) list.push(createFreedomPayProvider(freedomPay));
  // The manual adapter is environment 'live' but takes no automated money, so it does not block demo purchases.
  // Owner 2026-12-16: neither does a staff-only adapter (FreedomPay real payments for staff): shoppers never reach it.
  const gate = demoPurchasesGate(env, list.filter(provider => provider.name !== "manual" && provider.staffOnly !== true));
  // Under the production override only signed-in staff may demo-buy (M9.3): real stock and coupons are consumed.
  // beta5 (owner 2026-11-22: "let customers make demo purchases too"): DEMO_PURCHASES_PUBLIC=1 opens them to every
  // shopper; checkout then applies the daily demo-order cap (DEMO_ORDER_LIMIT per customer and connection, staff exempt).
  if (gate.enabled) list.push(createSandboxProvider({ staffOnly: gate.production && env.DEMO_PURCHASES_PUBLIC !== "1" }));
  else if (gate.reason !== "disabled")
    console.warn(`[payments] DEMO_PURCHASES=1 is ignored: ${gate.reason === "production" ? "NODE_ENV=production without DEMO_PURCHASES_ALLOW_PRODUCTION=1" : "a live payment provider is configured"}`);
  return list;
}

let providers: PaymentProviders | undefined;
export function paymentProviders(): PaymentProviders {
  return providers ??= createPaymentProviders(configuredPaymentProviders(process.env));
}
