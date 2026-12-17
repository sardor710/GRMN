// Browser-safe wire contracts. Runtime validation belongs to the owning service.
import type { VariantContent } from "../lib/catalog/variant-content";
export type Locale = "kk" | "ru" | "en";
export type DisplayCurrency = "KZT" | "USD";

export interface Money {
  amountMinor: string;
  currency: "KZT";
}

export interface ExchangeRateSnapshotDTO {
  id: string;
  version: number;
  kztPerUsd: string;
  updatedAt: string;
}

export interface UsdEquivalentDTO {
  amountMinor: string;
  currency: "USD";
  exchangeRate: ExchangeRateSnapshotDTO;
}

export interface PriceDTO {
  selling: Money;
  compareAt: Money | null;
  usdEquivalent: UsdEquivalentDTO | null;
  /** 0034: the automatic campaign that lowered `selling` (then `compareAt` is at least the base price). */
  campaign?: PriceCampaignDTO;
}

/** 0034: an active automatic discount campaign on a price (the same one the checkout applies). */
export interface PriceCampaignDTO {
  /** Shown uppercase; a campaign without a code is named by its name. */
  code: string;
  name: string;
  kind: "percentage" | "fixed";
  /** Percentage in basis points (750 = 7.5 %); null for a fixed amount. */
  percentBps: number | null;
  /** Saving per unit in KZT minor units (base − selling). */
  savingMinor: string;
}

/** 0037: "preorder" = sellable at zero stock (full payment), "preorder_full" = the pre-order limit is reached,
 * "request" = request-only model (Request button, no price, no cart). */
export type Availability = "available" | "out_of_stock" | "unavailable" | "preorder" | "preorder_full" | "request";

export interface MediaDTO {
  url: string;
  alt: string;
  width: number | null;
  height: number | null;
}

export interface ProductCardDTO {
  id: string;
  publicKey: string;
  /** Public URL key: /p/{productCode} and /p/{productCode}/{sku} (owner 2026-11-23, migration 0029). */
  productCode: string;
  name: string;
  description: string;
  image: MediaDTO | null;
  badge: string | null;
  price: PriceDTO;
  availability: Availability;
  family?: string;
  activities?: string[];
  level?: "Entry" | "Advanced" | "Premium" | "Youth" | null;
  caseSize?: "Small" | "Medium" | "Large" | null;
  /** Category page under a size filter: SKU of the version the card shows (its photo and price); absent = the default offer. */
  variantSku?: string;
  priceSuffix?: string;
  noIndex?: boolean;
  canonicalUrl?: string | null;
  updatedAt?: string;
  /** Task C-d: the card's colour dots (swatch photo or hex per colour on sale); absent when the data has none. */
  colors?: { label: string; image?: string; hex?: string }[];
}

export interface VariantDTO {
  id: string;
  sku: string;
  /** GTIN/EAN/UPC when the variant has one (structured data and the Merchant feed, owner 2026-11-23). */
  barcode?: string;
  name: string;
  /** 0041 (owner 2026-12-09): the model's own name, the product page heading while this variant is selected. */
  modelName?: string;
  options: Readonly<Record<string, string>>;
  price: PriceDTO;
  availability: Availability;
  /** 0038: expected pre-order shipment date (YYYY-MM-DD) while pre-order is on and an ETA is set. */
  preorderEta?: string;
  gallery?: MediaDTO[];
}

/** Task 2.1: a product-page variant carries its effective (inherited or own), localized content. */
export interface ProductDetailVariantDTO extends VariantDTO {
  content: Required<VariantContent>;
  /** Task 2.4: the variant owns its overview (even an empty one, which then shows nothing on the page). */
  ownsOverview: boolean;
  /** Owner 2026-11-23: option names and values in the page language and option order (variant page SEO). */
  optionValues?: import("../lib/catalog/variant-labels.ts").VariantOptionValue[];
  /** Owner 2026-11-23: the variant's own SEO title/description for this language (admin override); absent = generated. */
  seo?: { title?: string; description?: string };
}

export interface ProductDetailDTO extends ProductCardDTO {
  variants: ProductDetailVariantDTO[];
  gallery: MediaDTO[];
  specs: { label: string; value: string }[];
  features: { title: string; body: string; image: MediaDTO | null }[];
  inTheBox: string[];
  compatibleProductKeys: string[];
  relatedProductKeys?: string[];
  selectedVariantId?: string;
  seo?: { title: string; description: string; canonicalUrl: string | null; noIndex: boolean; image: string | null };
  /** Owner 2026-11-23: SEO title/description the admin stored for this language (no fallback); absent = generated. */
  seoOverride?: { title?: string; description?: string };
  /** Option key → display name (e.g. "case-size" → "Case Size"); variant `options` stay keyed by key. */
  optionNames?: Record<string, string>;
  /** Task 24: languages with a translated name and description (en always); others are noindex. */
  translatedLocales?: Locale[];
  /** 0037 (owner 2026-12-04): delivery line — a fixed fee per unit, or free from the store minimum order. */
  delivery?: { mode: "free" | "fixed"; feeMinor: string | null; freeFromMinor: string | null };
  // M4 additive fields (types in ./catalog-browse.ts).
  /** The product's default variant (may be out of stock; selectedVariantId prefers an in-stock one). */
  defaultVariantId?: string;
  /** Option definitions in display order; VariantDTO.options maps option key → value label. */
  options?: import("./catalog-browse.ts").ProductOptionDTO[];
  /** Primary category path, root first. */
  breadcrumb?: import("./catalog-browse.ts").CategoryCrumbDTO[];
  /** Accessories linked through product_compatibility, each with the device variants it fits. */
  compatibleAccessories?: import("./catalog-browse.ts").CompatibleAccessoryDTO[];
  /** Devices this accessory fits (accessory pages). */
  compatibleDevices?: import("./catalog-browse.ts").CompatibleDeviceDTO[];
  // M5.6 additive fields.
  /** Sanitized overview HTML (garmin.com import or the admin editor); absent when the product has none. */
  overviewHtml?: string;
  /** Grouped specifications (garmin.com-style tables); `specs` stays the flat list. */
  specGroups?: { title: string; items: { label: string; value: string }[] }[];
  /** In-the-box items with their local photo; present only when at least one item has a photo. */
  inTheBoxItems?: { label: string; image: string | null }[];
}

export interface ProductQuery {
  market: string;
  locale: Locale;
  displayCurrency: DisplayCurrency;
  search?: string;
  category?: string;
  activities?: readonly string[];
  activitiesAll?: readonly string[];
  levels?: readonly ("Entry" | "Advanced" | "Premium" | "Youth")[];
  caseSizes?: readonly ("Small" | "Medium" | "Large")[];
  level?: "Entry" | "Advanced" | "Premium" | "Youth";
  caseSize?: "Small" | "Medium" | "Large";
  sort?: "name_asc" | "name_desc" | "price_asc" | "price_desc" | "newest";
}

export interface DeliveryAddress {
  recipientName: string;
  phone: string;
  countryCode: string;
  city: string;
  line1: string;
  line2?: string;
  region?: string;
  postalCode?: string;
}

/** How a saved-address map pin was obtained (migration 0013 `geo_precision`). */
export type GeoPrecision = "exact" | "street" | "locality" | "manual";

export interface SavedAddressDTO extends DeliveryAddress {
  id: string;
  label: string;
  isPrimary: boolean;
  version: number;
  /** Optional map pin (WGS84, 6 decimals); both coordinates or neither. */
  lat?: number;
  lng?: number;
  geoPrecision?: GeoPrecision;
}

export type DeliveryAddressSelection =
  | { kind: "saved"; addressId: string; version: number }
  | { kind: "inline"; address: DeliveryAddress }
  /** 0033 (owner 2026-11-26): pick up at the store (Settings ▸ Store pickup); no shipping charge. */
  | { kind: "pickup"; contact: { recipientName: string; phone: string } };

export interface QuickCheckoutContact {
  name: string;
  phone: string;
  email?: string;
}

export interface CompleteProfileCommand {
  name: string;
  email: string;
  phone: string;
  /** ISO date (YYYY-MM-DD); null clears it, omitted keeps the stored value. */
  birthDate?: string | null;
  /** 0033: optional gender; null clears it, omitted keeps the stored value. */
  gender?: CustomerGender | null;
  expectedVersion: number;
}
export type CustomerGender = "male" | "female" | "unspecified";

export interface CustomerProfileDTO {
  /** Null until the signed-in user first saves a customer profile (version 0). */
  id: string | null;
  name: string;
  email: string | null;
  /** False for a customer-typed contact email; an unverified email grants no ownership. */
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
  /** Optional birthday as an ISO date (YYYY-MM-DD). */
  birthDate: string | null;
  /** 0033 (owner 2026-11-26): optional; null = not given. */
  gender: CustomerGender | null;
  profileState: "provisional" | "complete";
  version: number;
}

/** POST /api/cart/lines adds `quantity` to a line; identify it by variant or by product (its default variant). */
export interface CartAddCommand {
  variantId?: string;
  productKey?: string;
  quantity: number;
  expectedCartVersion: number;
}

/** PUT /api/cart/lines/{variantId} sets the quantity; 0 removes the line. */
export interface CartLineCommand {
  quantity: number;
  expectedCartVersion: number;
}

/** One-time import of the browser-stored cart: ids and quantities only, never names or prices. */
export interface CartImportCommand {
  items: { id: string; quantity: number }[];
}

export interface CartLineDTO {
  variantId: string;
  productKey: string;
  /** Public URL key of the product page (empty when the product is gone); the line links to /p/{code}/{sku}. */
  productCode: string;
  sku: string;
  name: string;
  variantName: string;
  image: string | null;
  quantity: number;
  /** Null when the variant is no longer sold; such a line is excluded from the subtotal. */
  unitPrice: Money | null;
  /** The price the shopper last saw, when it differs from the current one. */
  previousUnitPrice: Money | null;
  lineTotal: Money | null;
  availability: Availability;
  /** 0038: on a pre-order line, the expected shipment date (YYYY-MM-DD) or null when none is set. */
  preorderEta?: string | null;
}

export type CartNoticeCode = "price_changed" | "quantity_adjusted" | "item_unavailable";

export interface CartDTO {
  /** Null until the first line is added. */
  id: string | null;
  version: number;
  owner: "guest" | "account";
  lines: CartLineDTO[];
  /** Sum of the available lines only. Display value; the checkout quote is authoritative. */
  subtotal: Money;
  expiresAt: string | null;
  /** True when a signed-in shopper still holds a guest cart that can be merged. */
  pendingMerge: boolean;
  notices: { code: CartNoticeCode; variantId: string }[];
  /** The checkout methods offered now: ["demo"] while demo checkout is on, otherwise ["manual"]. */
  /** The methods checkout offers now: ["sandbox"] while demo purchases are enabled (D03a), else ["demo"] or ["manual"] (Task 3.1). */
  paymentMethods: PaymentMethodCode[];
}

export interface QuoteCommand {
  cartVersion: number;
  delivery: DeliveryAddressSelection;
  displayCurrency: DisplayCurrency;
  couponCode?: string;
  /** Payment is always in KZT; any other value is rejected. */
  paymentCurrency?: "KZT";
}

export interface QuoteLineDTO {
  variantId: string;
  quantity: number;
  /** The active catalog price before admin markdowns. */
  baseUnitPrice: Money;
  /** The selling unit price after admin markdowns. */
  unitPrice: Money;
  /** This line's share of the coupon discount. */
  discount: Money;
  /** Exclusive tax added to this line. */
  tax: Money;
  /** Tax already included in the price (inclusive tax policy); informational. */
  includedTax: Money;
  total: Money;
  /** 0034: the automatic campaign that lowered this line's unit price (code shown uppercase). */
  campaign?: { code: string; name: string };
}

/** The priced, immutable quote (pricing service). The checkout API returns it as a CheckoutQuoteDTO. */
export interface PricedQuoteDTO {
  id: string;
  cartId: string;
  cartVersion: number;
  payableCurrency: "KZT";
  /** "USD" only when a USD equivalent is shown; amounts are always KZT. */
  displayCurrency: DisplayCurrency;
  lines: QuoteLineDTO[];
  subtotal: Money;
  discount: Money;
  shipping: Money;
  tax: Money;
  includedTax: Money;
  total: Money;
  coupon: { code: string; discount: Money } | null;
  /** 0034: automatic campaign savings per campaign code (already inside the unit prices; shown as discount lines). */
  campaigns: { code: string; name: string; amount: Money }[];
  usdEquivalent: UsdEquivalentDTO | null;
  expiresAt: string;
  policyVersions: { pricing: string; tax: string; shipping: string; promotion: string | null; markdowns: string[]; exchangeRate: string | null };
}

/** POST /api/cart/quote: the quote plus the payment method this server's checkout accepts for it (the first of the cart's paymentMethods). */
export interface CheckoutQuoteDTO extends PricedQuoteDTO {
  paymentMethod: PaymentMethodCode;
}

/**
 * "sandbox" is the D03a demo purchase: accepted only while the server enables demo purchases, and then it is
 * the only method offered. Otherwise the "Demo checkout" setting (Task 3.1) offers "demo" while on and
 * "manual" (O07, staff confirm the payment by hand) while off.
 */
export type PaymentMethodCode = "demo" | "manual" | "kaspi" | "secondary" | "sandbox" | "freedompay";

/**
 * POST /api/cart/checkout with an `Idempotency-Key` header (16–128 printable ASCII). The contact
 * name and phone and the delivery address come from the quote's delivery snapshot (D06); only an
 * optional email is added here. Checkout accepts only the method offered now: "sandbox" while demo purchases
 * are enabled (D03a), else "demo" or "manual" by the "Demo checkout" setting (Task 3.1, O07);
 * "kaspi"/"secondary" stay 409 until a real provider exists (D03).
 */
export interface CheckoutCommand {
  quoteId: string;
  cartVersion: number;
  paymentMethod: PaymentMethodCode;
  contactEmail?: string;
}

export type OrderStatus = "pending_payment" | "confirmed" | "cancel_requested" | "cancelled" | "closed";
export type PaymentStatus = "unpaid" | "pending" | "authorized" | "paid" | "partially_refunded" | "refunded" | "failed";
export type FulfillmentStatus = "unfulfilled" | "processing" | "partially_shipped" | "shipped" | "delivered" | "exception";

export interface CheckoutResultDTO {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  paymentMode: "demo" | "live" | "sandbox";
  paymentState: "pending" | "redirect_required" | "retry_required" | "simulated" | "captured";
  paymentRedirectUrl: string | null;
  /** Payable amount in KZT. */
  total: Money;
  /** Guest checkouts only: the order-status capability. Only its hash is stored; a retried key returns it again. */
  statusToken: string | null;
  /** True when this key already placed the order and the original result is returned. */
  replayed: boolean;
}

/** POST /api/cart/checkout/status `{ orderId, statusToken? }`: the polling contract after checkout. */
export interface CheckoutStatusDTO {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  paymentMode: "demo" | "live" | "sandbox";
  total: Money;
  placedAt: string | null;
  /** How the order is paid: the provider of its latest payment attempt. */
  paymentMethod: PaymentMethodCode | null;
  /** O07: the staff-edited payment instructions, while a manual-payment order awaits payment. */
  paymentInstructions: string | null;
  /** When the stock hold ends while the order awaits payment; after that the order expires. */
  payBy: string | null;
  /** Owner 2026-12-15: the provider's payment page while a card order can still be paid there, else null. */
  paymentRedirectUrl: string | null;
}

export interface OrderSummaryDTO {
  id: string;
  orderNumber: string;
  createdAt: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  /** Task 3.3: "demo" for a demo-checkout order (no money was charged), shown with a DEMO label. */
  paymentMode: "demo" | "live" | "sandbox" | "legacy_unknown";
  total: Money;
  itemsCount: number;
  /** Owner 2026-11-25: the customer's four-step tracker (Ordered → Packed → Shipped → Delivered), or stopped. */
  stage: OrderStage;
  /** 0033 (owner 2026-11-26): pickup orders show Ordered → Ready for pickup (packed) → Picked up (delivered). */
  fulfillmentMethod: "delivery" | "pickup";
  /** Owner 2026-12-15: the card payment page of an unpaid card order, so the customer can come back and pay. Null otherwise. */
  paymentRedirectUrl?: string | null;
}
export type OrderStage = "ordered" | "packed" | "shipped" | "delivered" | "cancelled";

export interface OrderItemDTO {
  id: string;
  productKey: string | null;
  sku: string | null;
  name: string;
  options: Readonly<Record<string, string>>;
  quantity: number;
  unitPrice: Money;
  discount: Money;
  tax: Money;
  total: Money;
  /** 0030: serial numbers of this item's packed units (cancelled packs excluded), for warranty claims. */
  serials: string[];
  /** 0033: the product page (/p/{productCode}[/{variantSku}]) while the product is sold; null = no link. */
  productCode: string | null;
  variantSku: string | null;
  /** 0033: the variant's (else the product's) picture. */
  image: string | null;
  /** 0038: present on a pre-order line; eta = the expected shipment date (YYYY-MM-DD) copied at checkout, or null. */
  preorder?: { eta: string | null };
}

/**
 * My devices (0033, owner 2026-11-26; 0040, owner 2026-12-06). "delivered": received (serial when one was recorded at
 * packing; warranty from delivery). "on_the_way": a confirmed order not delivered yet (no serial, no warranty).
 * "manual": added by the customer ("Added by you"; no order, no warranty claim; purchasedAt is the date they typed,
 * YYYY-MM-DD, or null).
 */
export interface DeviceDTO {
  id: string;
  status: "delivered" | "on_the_way" | "manual";
  serial: string | null;
  productName: string;
  variantName: string | null;
  productCode: string | null;
  sku: string | null;
  image: string | null;
  orderId: string | null;
  orderNumber: string | null;
  /** When the order was placed (ISO), or the purchase date the customer typed (YYYY-MM-DD) for a manual device. */
  purchasedAt: string | null;
  /** When it was delivered or picked up: the warranty starts here. */
  receivedAt: string | null;
  fulfillmentMethod: "delivery" | "pickup" | null;
  warrantyMonths: number | null;
  warrantyEndsAt: string | null;
}

/** 0033: the store copy kept on a pickup order (same shape as Settings ▸ Store pickup, without the switch). */
export interface PickupSnapshotDTO {
  name: { en: string; ru: string; kk: string };
  address: { en: string; ru: string; kk: string };
  hours: { en: string; ru: string; kk: string };
  phone: string;
  lat: number | null;
  lng: number | null;
}

export interface OrderDetailDTO extends OrderSummaryDTO {
  version: number;
  contact: { name: string; phone: string | null; email: string | null };
  deliveryAddress: { kind: "structured"; address: DeliveryAddress } | { kind: "legacy_unstructured"; raw: string } | null;
  dataQuality: "complete" | "legacy_incomplete";
  items: OrderItemDTO[];
  /** 0033: the store a pickup order is collected from (null for delivery orders). */
  pickup: PickupSnapshotDTO | null;
  // Null only for legacy_incomplete history: missing values are never invented.
  subtotal: Money | null;
  discount: Money | null;
  shipping: Money | null;
  tax: Money | null;
  /**
   * 0034 (plan 2026-11-27 T5.3): the order's discounts per code (uppercase), summed from its discount adjustments.
   * A campaign saving is already inside the unit prices and `subtotal`; a promo code saving is `discount`. Empty for
   * orders without coded discounts.
   */
  discounts: OrderDiscountDTO[];
  events: { id: string; type: string; occurredAt: string; label: string }[];
  /** When each tracker step was reached; packed/shipped/delivered come from shipments that were not cancelled. */
  stageDates: { ordered: string; packed: string | null; shipped: string | null; delivered: string | null };
  /** Dispatched and delivered shipments (Task 16A). Carrier, tracking and staff notes are never included (D04). */
  shipments: OrderShipmentDTO[];
  originalUsdEquivalent: UsdEquivalentDTO | null;
}

export interface OrderDiscountDTO {
  code: string;
  /** "campaign" = automatic campaign (in the unit price); "code" = promo code. */
  kind: "campaign" | "code";
  amount: Money;
}

export interface OrderShipmentDTO {
  id: string;
  status: "dispatched" | "delivered";
  dispatchedAt: string;
  deliveredAt: string | null;
  items: { orderItemId: string; quantity: number }[];
}

export interface OrderTransitionCommand {
  orderId: string;
  expectedVersion: number;
  action: "start_processing" | "request_cancellation" | "cancel" | "close";
  reason: string;
}

export interface WishlistItemDTO {
  productKey: string;
  /** Public URL key of the product page: /p/{productCode}. */
  productCode: string;
  name: string;
  image: string | null;
  /** Lowest active KZT price; null when the product is archived or not sold. */
  price: Money | null;
  availability: Availability;
  archived: boolean;
  addedAt: string;
}

export type ApiErrorCode =
  | "INVALID_INPUT" | "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND"
  | "VERSION_CONFLICT" | "IDEMPOTENCY_CONFLICT" | "OUT_OF_STOCK" | "ADDRESS_LIMIT_REACHED"
  | "QUOTE_EXPIRED" | "QUOTE_CHANGED" | "RATE_UNAVAILABLE"
  | "METHOD_UNAVAILABLE" | "RATE_LIMITED" | "DEPENDENCY_UNAVAILABLE" | "INTERNAL_ERROR";

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    fieldErrors?: Readonly<Record<string, readonly string[]>>;
    requestId: string;
  };
}

// Task 16A staff fulfillment DTOs (served only under /api/admin/orders).
/** 0037: AWAITING_STOCK = pre-order/request lines not yet served from stock (Allocate stock first). */
export type FulfillmentBlock = "LEGACY_ORDER" | "ORDER_NOT_PAID" | "FULFILLMENT_EXCEPTION" | "ORDER_NOT_SHIPPABLE" | "AWAITING_STOCK";
export interface ShipmentDTO {
  id: string;
  status: "draft" | "ready" | "dispatched" | "delivered" | "cancelled";
  version: number;
  /** Staff-only; null for readers without orders:fulfill. */
  carrier: string | null;
  /** Staff-only; null for readers without orders:fulfill (review I4). */
  trackingReference: string | null;
  /** Staff-only; null for readers without orders:fulfill. */
  internalNotes: string | null;
  createdAt: string;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  /** 0030: serials per line (staff views; empty elsewhere). returned = on a return that was received. */
  items: { orderItemId: string; quantity: number; serials?: { id: string; serial: string; returned: boolean }[] }[];
}
export interface AdminOrderSummaryDTO {
  id: string;
  orderNumber: string;
  placedAt: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  paymentMode: "demo" | "live" | "sandbox" | "legacy_unknown";
  dataQuality: "complete" | "legacy_incomplete";
  total: Money;
  itemsCount: number;
  contactName: string;
  /** Owner 2026-11-25 board: column, next-day archive, payment pill, imported flag, first item names, last delivery. */
  /** 0037: "preorder" = paid, waiting for stock to serve its pre-order/request lines (before New). */
  stage: "preorder" | "new" | "packed" | "shipped" | "delivered";
  /** 0033 (owner 2026-11-26): pickup orders go New → Ready for pickup (packed) → Picked up (delivered). */
  fulfillmentMethod: "delivery" | "pickup";
  archived: boolean;
  paymentPill: "awaiting" | "paid" | "problem";
  legacy: boolean;
  itemNames: string[];
  deliveredAt: string | null;
}
export interface TimelineEventDTO {
  id: string;
  type: string;
  visibility: "internal" | "customer";
  source: string;
  occurredAt: string;
  actorUserId: string | null;
  shipmentId: string | null;
  /** Present only for readers with orders:fulfill. */
  internalNote?: string;
}
export interface AdminOrderDetailDTO extends AdminOrderSummaryDTO {
  version: number;
  legacy: boolean;
  fulfillable: { allowed: boolean; reason: FulfillmentBlock | null };
  contact: { name: string; phone: string | null; email: string | null };
  deliveryAddress: Record<string, string> | null;
  items: { id: string; name: string; sku: string | null; quantity: number; allocated: number; claimed: number; shipped: number; remaining: number;
    /** 0030: whether packing asks for a serial per unit, and what decided it. */
    serialRequired: boolean; serialSource: "product" | "category" | "legacy-category" | "default";
    /** 0038: how the line is supplied and, for a pre-order, the ETA copied at checkout (YYYY-MM-DD). */
    supply: "stock" | "preorder" | "request"; preorderEta: string | null }[];
  shipments: ShipmentDTO[];
  timeline: TimelineEventDTO[];
  /** Task 16B: refunds of this order (reserved, pending, unknown, succeeded, failed, cancelled). */
  refunds: RefundDTO[];
  /** Task 16B: returns of this order. */
  returns: ReturnDTO[];
  /** O07: how the order is paid and whether staff can confirm a manual payment now. */
  payment: {
    method: PaymentMethodCode | null;
    confirmable: boolean;
    confirmation: { method: string; reference: string; amountMinor: string; note: string | null; confirmedAt: string; actorUserId: string | null } | null;
  };
}
export interface ShipmentResultDTO {
  shipment: ShipmentDTO;
  order: { id: string; version: number; fulfillmentStatus: FulfillmentStatus };
  replayed: boolean;
}

// Task 16B after-sales DTOs (staff only, /api/admin/orders).
export interface RefundDTO {
  id: string;
  status: "reserved" | "pending" | "unknown" | "succeeded" | "failed" | "cancelled";
  amountMinor: string;
  reason: string | null;
  createdAt: string;
  items: { kind: "item" | "shipping" | "adjustment"; orderItemId: string | null; quantity: number | null; amountMinor: string }[];
  /** O07: a refund of a manual payment. Staff pay it out by hand and record the payout to complete it. */
  manual: boolean;
  /** O07: the payout reference staff recorded for a completed manual refund. */
  payoutReference: string | null;
}
export interface ReturnDTO {
  id: string;
  status: "requested" | "authorized" | "received" | "inspected" | "rejected" | "cancelled" | "closed";
  version: number;
  reason: string;
  createdAt: string;
  receivedAt: string | null;
  inspectedAt: string | null;
  items: { id: string; orderItemId: string; shipmentItemId: string; quantity: number; receivedQuantity: number; acceptedQuantity: number; restockedQuantity: number; decision: "undecided" | "restock" | "quarantine" | "dispose";
    /** 0030: serials of the units on this return line. */
    serials: string[] }[];
}
export interface CancelResultDTO {
  order: { id: string; version: number; status: OrderStatus; paymentStatus: PaymentStatus; fulfillmentStatus: FulfillmentStatus };
  /** The refund reserved for a captured order; null when nothing was captured. */
  refundId: string | null;
  replayed: boolean;
}
