---
type: fixed
impact: patch
audience: internal
ref: BUG-054
---

TLPE payments (not released yet): a declined payment now shows on the booking, Open Play and
tournament pages straight away, with TLPE's reason. Status checks and refunds always reach TLPE in
the form it accepts.

## Dev notes

- `back/`: **run `npm run db:migrate`** before restarting the API — migration
  `062_payment_checkout_failures.sql` adds `payment_checkouts.failedAt` and `failureReason`.
  The new code queries them, and the previous release ignores them.
- `back/`: `TLPE_SIGN_ALL` is removed (`/sync`, `/report` and `/refund` are plain JSON). Delete it
  from any server `.env`; a leftover value is ignored.
- `back/`: the booking page returns `paymentFailure: { reason, at }`. The Open Play / tournament
  Pay answers 409 `PAYMENT_FAILED` when the checkout failed and no method was sent. Checkout
  errors log the provider's `reply`.
- `web-app/`, `front/`: the booking page shows the failure and its reason. `web-app/`: the Open
  Play and tournament pages show the return check's error.
