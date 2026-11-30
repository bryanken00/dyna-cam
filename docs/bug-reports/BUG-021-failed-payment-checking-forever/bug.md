# BUG-021 · A cancelled or failed payment shows "Checking your payment…" until the hold runs out

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

Xendit sends the player back to the same `?checkout=done` address whether they paid, failed or backed out, so after a failed or cancelled payment the booking page spins on "Checking your payment…" and hides "Pay … by …, or the court is released" until the hold expires.

## Where

- **Page / screen / endpoint:** player app and front → `/booking/:manageToken?checkout=done`
- **Account / role:** a player paying online
- **Environment:** all

## Steps to reproduce

1. Book a court, open checkout, cancel (or use the sandbox's Go back).

## Expected

The page says the payment didn't go through and shows Pay again with the deadline.

## Actual

"Checking your payment…" with a spinner until the hold expires; Copy link copies `?checkout=done` too.

## Root cause

[xendit.js:165-166](../../../back/server/src/lib/payments/xendit.js#L165) sets `failure_redirect_url` to the same
URL as success (also `utils/bookingPayments.js:150,230`). `awaitingPayment`
([hooks.jsx:197](../../../web-app/src/pages/Public/Booking/hooks.jsx#L197), `front/src/pages/Public/Booking/hooks.jsx:196`)
is just `?checkout=done` + Pending + `checkoutOpen`, and the query param is never removed.

## Resolution

Xendit's `failure_redirect_url` (and the test checkout's Go back) returns with `?checkout=failed`; both booking pages show "The payment didn't go through" with Pay again and the deadline, show "Checking your payment…" for a minute at most, drop the parameter from the address, and reset the Pay spinner when the page is restored from the back cache.
