# FreedomPay card payments — owner checklist

Status: built, tested against a local stub, **not yet run against the real FreedomPay service** and **not deployed**.
Branch `freedompay-live`. Source: docs.freedompay.kz (Merchant API, payment-page redirect, so no PCI certificate is needed).

## What the shopper sees
1. Cart → pays by card → the order is placed (stock held 30 minutes) and the browser goes to FreedomPay's own page.
2. After paying, FreedomPay sends the shopper to `/cart?order=<id>` and, separately, calls the store (`/api/payments/webhooks/freedompay`).
   The order becomes paid only when that signed call (or the status check below) says so, never because the shopper came back.
3. If the call is lost, the worker's reconciliation asks FreedomPay (`get_status3.php`) and applies the answer.

## What you must supply
| Item | Where to find it | Env variable |
|---|---|---|
| Merchant ID | my.freedompay.kz → Settings → Merchants | `FREEDOMPAY_MERCHANT_ID` |
| Payment secret key | my.freedompay.kz → Developers ("for receiving payments") | `FREEDOMPAY_SECRET_KEY` |

Ask your FreedomPay manager to: use **one-step** payment (auto clearing), allow **refunds**, enable **test mode**, and leave the
Result URL empty (the store sends its own with every payment).

## Go-live steps (in this order)
1. Deploy this branch (migration `0048_freedompay` rewrites three money-table constraints: rehearse it on a restored dump first).
2. Put id, key and `FREEDOMPAY_TEST_MODE=1` in `production.env`, restart. Nothing changes for shoppers: test mode is signed-in staff only.
3. As staff, pay a test order with FreedomPay's test card from FreedomPay's docs (the owner used expiry 12/26; check the card list in your account). Check: paid in admin, stock consumed, a refund works.
4. Clear `FREEDOMPAY_TEST_MODE`, restart, and turn the admin "Demo checkout" setting **off**. Card payment then replaces manual payment.
5. Make one small real payment and refund it.

## Rules built in
- Money is exact tiyn math; a callback is accepted only with a valid signature, the right amount, and the right mode
  (a test-card payment can never pay a live order).
- A short or mismatched payment is recorded, flagged, and a refund is requested; the order is never marked paid.
- Replayed callbacks change nothing. The store never answers `pg_status=rejected` (that would make FreedomPay refund).
- The secret key is only read from the environment and never logged.

## Known gaps
- Unverified against the real service. The first real test-mode payment is the actual proof.
- Status answers carrying nested XML (refund lists) may fail signature verification and read as "unknown"; reconciliation retries.
- Russian and Kazakh checkout wording (`Checkout.card.*`) is my own: have a native speaker check it.
- The legal/payment pages still describe checkout as before; review the wording before switching to live.

## 2026-12-16: real payments for staff only (owner: "enable freedompay for online payments so we could check real payments, but only for staff")
- `FREEDOMPAY_TEST_MODE` cleared: the adapter is `live` (real money, no `pg_testing_mode`).
- New `FREEDOMPAY_PUBLIC` (fail-closed): without exactly `1`, a live adapter is staff-only. Staff are offered card payment;
  shoppers and guests keep their usual method (public demo purchases), and forcing the card method gets 403 `PAYMENT_STAFF_ONLY`.
- D03a exception: a staff-only live adapter does not disable demo purchases (registry, gate and checkout all skip it),
  because shoppers can never reach it. Staff card orders are `payment_mode='live'` and count as live revenue.
- Public go-live later: set `FREEDOMPAY_PUBLIC=1` and turn the admin "Demo checkout" off (demo purchases then switch off).
