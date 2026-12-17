# BUG-056 · TLPE refund ID is never saved

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-16 · **Reported by:** AltPayNet UAT run (Claude, for DGSI)
> **Fix checklist:** [fix.md](fix.md)

## Summary

When DGSports refunds a TLPE payment, TLPE does the refund but the system saves no refund
reference. The refund can't be matched to TLPE's records, so staff have to look it up at TLPE by
the payment's transaction ID instead.

## Where

- **Endpoint:** every refund of a TLPE payment: the player cancels a booking
  (`POST /api/v1/public/bookings/:manageToken/cancel`), staff cancel or refund in Admin, an Open
  Play spot or tournament entry is refunded. All of them go through `sendRefunds()` in
  `utils/bookingPayments.js`.
- **Account / role:** any company connected to TLPE (PLAN-012).
- **Environment:** TLPE test host (`https://test-api.tlpe.io`). Seen in the AltPayNet UAT run on
  2026-12-16 (TC_R_10, TC_R_11).

## Steps to reproduce

1. Pay a TLPE checkout (for example a booking paid with the Visa test card).
2. Refund it, in full or in part (cancel the booking).
3. Look at the payment row: `payments.providerRefundRef`.

## Expected

`providerRefundRef` holds TLPE's ID for the refund. In the UAT run that ID was `261216014016CCV9877`
(full refund) and `261216014017ATV7242` (partial refund).

## Actual

`providerRefundRef` is `NULL` for every TLPE refund. TLPE's reply to the full refund of
`261216013849JPE4115`:

```json
{ "path": "/refund", "data": { "transaction_id": "261216014016CCV9877",
  "status_description": "Full refund successful", "status_code": "OK.02.00" },
  "message": "Request processed successfully", "status": 200 }
```

`refund()` returned `{ id: null, status: "SUCCEEDED" }`.

## Root cause

[`lib/payments/tlpe.js` `refund()`](../../../back/server/src/lib/payments/tlpe.js) takes the refund's
ID from `body.refund_id || body.reference || body.refund_reference`. TLPE has none of those fields:
it returns the refund as a transaction of its own, `data.transaction_id`, a new ID that differs
from the payment's. So `id` is always `null`, and
[`sendRefunds()`](../../../back/server/src/utils/bookingPayments.js) writes that `null` into
`payments.providerRefundRef`.

The tests didn't catch it because the fake TLPE server
([`tests/helpers/fakeTlpe.js`](../../../back/tests/helpers/fakeTlpe.js)) answers `/refund` with
`data.refund_id`, a shape the real TLPE doesn't use, and no test checked `providerRefundRef`.

## Resolution

`refund()` now reads the refund's ID through a new `refundIdOf()`, which takes TLPE's
`data.transaction_id` (keeping the old names as fallbacks) and ignores an ID that only repeats the
payment's. The fake TLPE now answers `/refund` the way TLPE does, and the tests check that full and
partial refunds store the ID in `payments.providerRefundRef` and that a refused refund stores none.
Refunds made before this fix keep `NULL`: their refund IDs are only at TLPE.
