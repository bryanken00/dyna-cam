# BUG-054 · TLPE payment results don't reach the booking page

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-09 · **Reported by:** bryanken00
> **Fix checklist:** [fix.md](fix.md)

## Summary

With TLPE (PLAN-012), the booking page doesn't follow what happened on TLPE's payment page. A
declined payment leaves the player on "Checking your payment…" and then a plain "Pay again" with no
word that it failed. With `TLPE_SIGN_ALL=true`, even a successful payment never confirms the
booking. When a checkout can't be opened, the log doesn't say why, and the player is told to "pay
at the desk", which no longer exists.

Four issues, one area (the TLPE client and the booking page's payment state):

1. A failed TLPE payment isn't shown as failed.
2. `TLPE_SIGN_ALL=true` breaks the status check and refunds.
3. TLPE's reply isn't logged when opening a checkout fails.
4. The checkout error tells players to pay at the desk.
5. We call TLPE's status check more than needed and hit its rate limit (429).

## Where

- **Page / screen / endpoint:** player app booking page (`/booking/:manageToken`) ·
  `GET /api/v1/public/bookings/:manageToken` · `POST /api/v1/public/bookings/:manageToken/pay` ·
  the minute job's TLPE re-check (`pollTlpeCheckouts`) · TLPE refunds
- **Account / role:** a player booking at a venue whose company pays through TLPE (Dink House Inc.,
  test mode)
- **Environment:** local (API on the LAN, TLPE test host `test-api.tlpe.io`)

## Steps to reproduce

**1. Failed payment**

1. Book a court at a TLPE venue, pick Visa, and pay.
2. On TLPE's page, the card is declined ("transaction declined (limit exceeded)").
3. TLPE sends the player back to the booking page.

**2. `TLPE_SIGN_ALL=true`**

1. Set `TLPE_SIGN_ALL=true` in `back/.env` and restart the API.
2. Pay a booking successfully on TLPE (booking `TUR3SV`, VISA, 2026-12-09).
3. Come back to the booking page and wait.

**3 and 4. Checkout can't open**

1. Pick GCash (or InstaPay QR) at the Dink House test merchant and tap Book / Pay.

## Expected

1. Right after returning, the page says the payment didn't go through, and why (TLPE's reason, e.g.
   "transaction declined (limit exceeded)"), with the methods and Pay again.
2. The booking is confirmed within a minute of paying.
3. The error log shows what TLPE answered (status and body).
4. The message offers what the player can do now: try again later or pick another method.

## Actual

1. "Checking your payment…" with a spinner for a minute, then "Pay now to confirm" / "Pay again"
   with no failure message. The booking still points at the dead checkout.
2. The booking stays `Pending` / `Unpaid` until its hold runs out, then `Expired`. TLPE answered
   every status check with 422 `ER.02.30` "transaction_id is required, notify_user is required".
   The minute job only logged a warning ("TLPE: could not poll a checkout").
3. The log has only `code: ER.01.00, error: Internal error encountered` (GCash: HTTP 500) or
   `ER.03.00 Request failed to process` (InstaPay QR), not TLPE's reply.
4. "Online payment isn't working right now — try again in a minute, or pay at the desk".

## Root cause

Confirmed on 2026-12-09 against TLPE's test host.

1. **Failure dropped.**
   - TLPE has one `callback_url` for every outcome
     ([tlpe.js:234](../../../back/server/src/lib/payments/tlpe.js#L234)), so the player always
     comes back with `?checkout=done`. Xendit has a separate failure address, `?checkout=failed`
     (BUG-021).
   - The page then shows "Checking…" for 60 seconds
     ([hooks.jsx:243](../../../web-app/src/pages/Public/Booking/hooks.jsx#L243)), and
     `paymentFailed` only looks at `?checkout=failed`
     ([hooks.jsx:248](../../../web-app/src/pages/Public/Booking/hooks.jsx#L248)).
   - The API does read the checkout back: `syncCheckout` →
     [booking.controller.js:599](../../../back/server/src/controllers/v1/public/booking.controller.js#L599)
     → `settleInvoice`. But `settleInvoice` returns `NOT_PAID` for anything unpaid
     ([bookingPayments.js:411](../../../back/server/src/utils/bookingPayments.js#L411)), and
     TLPE's `FAILED` (`ER.00.00`, `statusOf()` in `tlpe.js`) is dropped there.
   - So `bookings.checkoutId` keeps the dead checkout and `checkoutOpen` stays true.
2. **Signed status check refused.**
   - `TLPE_SIGN_ALL=true` sends `/sync` and `/refund` as `{ payload: <JWT> }`
     ([tlpe.js:58](../../../back/server/src/lib/payments/tlpe.js#L58),
     [tlpe.js:122](../../../back/server/src/lib/payments/tlpe.js#L122)).
   - TLPE's docs name only checkout, direct payment, card registration and schedule as signed.
     `/sync` and `/refund` are plain JSON (their Postman collections too).
   - Tested on `/sync` for transaction `261209054606AFZ6732`:

     | Request | TLPE's answer |
     | --- | --- |
     | Signed only | 422 |
     | Plain JSON | `OK.00.00` |
     | Plain fields plus a payload | `OK.00.00` |

   - Refunds use the same switch, so they fail the same way.
3. **Reply not logged.** `openCheckout` logs `err.message` and `err.code` but not `err.reply`
   ([bookingPayments.js:168](../../../back/server/src/utils/bookingPayments.js#L168)), and
   `TlpeError` keeps TLPE's reply only in `reply`.
4. **Old wording.** The message at
   [bookingPayments.js:175](../../../back/server/src/utils/bookingPayments.js#L175) predates
   CR-046, which removed paying at the counter.

**TLPE gives more than we read.**

- `GET /report/{transaction_id}` returns the outcome and its reason. For booking `7Q2EXZ`'s
  declined Visa: `result.status_code: "ER.00.00"`, `result.message: "transaction declined (limit
  exceeded)"`, and `payment.amount: "2.00"` plus `merchant_reference_id`. `/sync` has only the code.
- `/sync` is rate-limited: it answered 429 `ER.02.30` "exceeded request limit" on 2026-12-09 after a
  morning of tests.
- Our own reads add up. `pollTlpeCheckouts` re-reads, every minute, every TLPE checkout of the last
  two hours that has no payment, failed ones included. Each open booking page reads its checkout
  every 15 seconds.
- While TLPE answers 429, a paid booking can't be confirmed.

Not ours: the GCash (`ER.01.00`) and InstaPay QR (`ER.03.00` "Error encountered in integration
request") failures and the Visa "limit exceeded" decline happen at TLPE for any payload. They are
for AltPayNet (PLAN-012 revisions, 2026-12-09).

## Resolution

Fixed on branch `bug/054-tlpe-payment-fixes` (2026-12-09).

1. **Failed payments are recorded and shown.**
   - A checkout TLPE says failed is recorded with TLPE's reason (`recordFailedCheckout()`;
     migration 062 adds `payment_checkouts.failedAt` / `failureReason`). The reason comes from
     `GET /report/:id`, read once.
   - The booking(s), Open Play spot or tournament team waiting on it let it go.
   - The booking page returns `paymentFailure: { reason, at }` and shows "The payment didn't go
     through" with the reason.
   - Open Play and tournament pages get 409 `PAYMENT_FAILED` with the reason when they check on
     the way back.
   - A verified "failed" notification is taken as it says, with no `/sync`. A paid one is still
     read back.
2. **Plain JSON.** `TLPE_SIGN_ALL` is gone: `/sync`, `/report` and `/refund` are plain JSON.
3. **Fewer status checks.** The minute job no longer re-reads checkouts known to have failed.
4. **Logs and wording.** Checkout errors log the provider's reply (`reply`), and the message no
   longer mentions the desk.

Tested with the fake TLPE, now strict like the real one (`tests/tlpe-payments.test.js`,
`tests/tlpe-client.test.js`), and on TLPE's test host with booking `7Q2EXZ`.
