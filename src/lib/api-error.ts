// Customer-visible server errors. The storefront API answers with a stable `code` and an English `message`.
// The browser must not show that English text in ru/kk, so it maps (code, message) to a `ApiErrors.*` message key.
// English keeps showing the server's own text (it can be more specific than the catalog's); an error nobody mapped
// falls back to the server text too, except the broad codes below, which get a localized generic line in ru/kk.

export interface ApiErrorKey { key: string; values?: Record<string, number> }

interface Rule { code: string; key: string; message?: string | RegExp; param?: string }

// Messages first (a code can mean several things), then the codes whose meaning never varies.
const MESSAGE_RULES: readonly Rule[] = [
  { code: "TOO_MANY_UNPAID_ORDERS", message: /^You already have (\d+) orders/, key: "tooManyUnpaidOrders", param: "count" },
  { code: "TOO_MANY_UNPAID_ORDERS", key: "tooManyUnpaidConnection" },
  { code: "TOO_MANY_DEMO_ORDERS", message: /(\d+)/, key: "tooManyDemoOrders", param: "limit" },
  { code: "CHECKOUT_CONFLICT", message: /already in progress/, key: "checkoutInProgress" },
  { code: "CHECKOUT_CONFLICT", key: "checkoutAlreadyDone" },
  { code: "POLICY_UNAVAILABLE", message: /delivery address/, key: "policyUnavailableAddress" },
  { code: "POLICY_UNAVAILABLE", key: "policyUnavailable" },
  { code: "INVALID_INPUT", message: "Enter your email to place the order.", key: "emailRequired" },
  { code: "INVALID_INPUT", message: "Invalid phone number", key: "invalidPhone" },
  { code: "INVALID_INPUT", message: "Invalid sign-up details", key: "invalidSignUp" },
  { code: "INVALID_INPUT", message: "Invalid profile details", key: "invalidProfile" },
  { code: "INVALID_INPUT", message: "Invalid or unknown fields", key: "invalidFields" },
  { code: "INVALID_INPUT", message: "Invalid authentication input", key: "invalidFields" },
  { code: "INVALID_INPUT", message: "Auth input is too large", key: "tooLarge" },
  { code: "INVALID_INPUT", message: "Input is too large", key: "tooLarge" },
  { code: "INVALID_INPUT", message: "We deliver only within Kazakhstan; the country must be KZ", key: "countryKz" },
  { code: "INVALID_INPUT", message: "Unknown region of Kazakhstan", key: "regionUnknown" },
  { code: "INVALID_INPUT", message: "Choose a region of Kazakhstan", key: "regionRequired" },
  { code: "INVALID_INPUT", message: "Send both map coordinates or neither", key: "pinIncomplete" },
  { code: "INVALID_INPUT", message: "The map pin must be inside Kazakhstan", key: "pinOutside" },
  { code: "INVALID_INPUT", message: "Unknown map precision", key: "pinPrecision" },
  { code: "INVALID_INPUT", message: "Birthday must be a date (YYYY-MM-DD)", key: "birthdayFormat" },
  { code: "INVALID_INPUT", message: "Birthday is not a real date", key: "birthdayInvalid" },
  { code: "INVALID_INPUT", message: "Birthday cannot be in the future", key: "birthdayFuture" },
  { code: "INVALID_INPUT", message: "Birthday must be 10 to 120 years ago", key: "birthdayRange" },
  { code: "UNAUTHENTICATED", message: /verification/, key: "verificationInvalid" },
  { code: "UNAUTHENTICATED", key: "signInRequired" },
  { code: "VERSION_CONFLICT", message: /phone number is linked/, key: "phoneTaken" },
  { code: "VERSION_CONFLICT", message: /already has an account/, key: "accountExists" },
  { code: "VERSION_CONFLICT", message: /Identity details already exist/, key: "accountExists" },
  { code: "VERSION_CONFLICT", key: "versionConflict" },
  { code: "DEPENDENCY_UNAVAILABLE", message: /Phone delivery/, key: "phoneDeliveryUnavailable" },
  { code: "DEPENDENCY_UNAVAILABLE", key: "serviceUnavailable" },
  { code: "ADDRESS_LIMIT_REACHED", message: /(\d+)/, key: "addressLimit", param: "max" },
  { code: "CART_LIMIT", message: /(\d+)/, key: "cartLimit", param: "max" },
  { code: "DEVICE_LIMIT", message: /(\d+)/, key: "deviceLimit", param: "max" },
];

const CODE_KEYS: Readonly<Record<string, string>> = {
  QUOTE_STALE: "quoteStale", QUOTE_EXPIRED: "quoteExpired", CART_NOT_QUOTABLE: "cartNotQuotable", CART_EMPTY: "cartEmpty",
  OFFER_EXPIRED: "offerExpired", OFFER_USED: "offerUsed", COUPON_RESERVATION_ENDED: "couponReservationEnded",
  CHECKOUT_CLOSED: "checkoutClosed", IDEMPOTENCY_CONFLICT: "idempotencyConflict", SHIPPING_UNAVAILABLE: "shippingUnavailable",
  PAYMENT_UNAVAILABLE: "paymentUnavailable", PAYMENT_STAFF_ONLY: "paymentStaffOnly", PAYMENT_METHOD_UNAVAILABLE: "paymentMethodUnavailable",
  PICKUP_UNAVAILABLE: "pickupUnavailable", PREORDER_LIMIT: "preorderLimit", PREORDER_USE_BUTTON: "preorderUseButton", NOT_PREORDER: "notPreorder",
  PREORDER_SINGLE_PRODUCT: "preorderSingle", OUT_OF_STOCK: "outOfStock", REQUEST_ONLY: "requestOnly", NOT_REQUEST_ONLY: "notRequestOnly",
  CONTACT_REQUIRED: "contactRequired", UNSUPPORTED_CURRENCY: "currencyKzt", ADDRESS_NOT_DELIVERABLE: "addressNotDeliverable",
  RATE_LIMITED: "rateLimited", GEOCODER_UNAVAILABLE: "mapSearchUnavailable", GEOCODER_NOT_CONFIGURED: "mapSearchUnavailable",
  NETWORK: "network", REQUEST_FAILED: "requestFailed", INTERNAL_ERROR: "requestFailed", UNAVAILABLE: "cartUnavailable",
  NOT_FOUND: "notFound", FORBIDDEN: "forbidden", METHOD_NOT_ALLOWED: "requestFailed", CONFLICT: "versionConflict",
};

/** Codes that stay in English for en and get a localized generic line elsewhere when no message rule matched. */
const BROAD_CODES = new Set(["INVALID_INPUT"]);

export function errorParts(error: unknown): { code: string; message: string } {
  const source = typeof error === "object" && error !== null ? error as { code?: unknown; message?: unknown } : {};
  return { code: typeof source.code === "string" ? source.code : "", message: typeof source.message === "string" ? source.message : "" };
}

/** The `ApiErrors.*` key (and values) for a server error, or null when nothing is mapped for it. */
export function apiErrorKey(error: unknown): ApiErrorKey | null {
  const { code, message } = errorParts(error);
  if (!code) return null;
  for (const rule of MESSAGE_RULES) {
    if (rule.code !== code) continue;
    const match = typeof rule.message === "string" ? (message === rule.message ? [message] : null) : rule.message ? message.match(rule.message) : [message];
    if (!match) continue;
    if (!rule.param) return { key: rule.key };
    const count = Number(match[1] ?? message.match(/\d+/)?.[0]);
    return { key: rule.key, values: { [rule.param]: Number.isFinite(count) ? count : 0 } };
  }
  const key = CODE_KEYS[code];
  if (key) return { key };
  return BROAD_CODES.has(code) ? { key: "invalidFields" } : null;
}

export function isBroadUnmapped(error: unknown): boolean {
  const { code } = errorParts(error);
  return BROAD_CODES.has(code);
}

export type ApiErrorTranslate = (key: string, values?: Record<string, number>) => string;

/**
 * The text to show for a failed request. `fallback` is the localized line for "no usable server text".
 * English (or any unmapped, non-broad error) shows the server's own message.
 */
export function apiErrorText(error: unknown, locale: string, translate: ApiErrorTranslate, fallback: string): string {
  const { message } = errorParts(error);
  const mapped = apiErrorKey(error);
  if (locale === "en") return message || (mapped ? translate(mapped.key, mapped.values) : fallback);
  if (mapped) return translate(mapped.key, mapped.values);
  return message || fallback;
}
