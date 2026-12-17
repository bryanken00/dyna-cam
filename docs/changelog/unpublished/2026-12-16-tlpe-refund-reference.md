---
type: fixed
impact: patch
audience: internal
ref: BUG-056
---

TLPE payments (not released yet): a refund made through TLPE now keeps TLPE's reference for that
refund on the payment, so it can be matched to TLPE's records.

## Dev notes

- `back/`: `lib/payments/tlpe.js` `refund()` reads the refund's ID from TLPE's `data.transaction_id`
  (new `refundIdOf()`) into `payments.providerRefundRef`; before, it was always `NULL`. No migration.
  Refunds made before this fix keep `NULL`; their IDs are only at TLPE.
- `back/tests`: the fake TLPE answers `/refund` as TLPE does; new tests for full, partial and refused
  TLPE refunds.
