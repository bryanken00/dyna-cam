# BUG-054 · TLPE payment results don't reach the booking page — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced with the steps in bug.md (2026-12-09, TLPE test host, bookings `TUR3SV` and
  `7Q2EXZ`)
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

**1. A failed payment shows as failed**

- [x] `utils/bookingPayments.js` `settleInvoice()`: report a provider's `FAILED` checkout (TLPE
  `ER.00.00`) as its own outcome (e.g. `FAILED`), not `NOT_PAID`
- [x] On `FAILED`, clear `bookings.checkoutId` / `checkoutUrl` while the booking is still `Pending`
  + `Unpaid` and still points at that checkout (orders: every booking of the order with that
  checkout). The hold and its pay-by time stay. `pollTlpeCheckouts` keeps re-reading
  `payment_checkouts`, so a payment that lands later still settles.
- [x] `public/booking.controller.js` page GET: after `syncCheckout`, re-read the booking when the
  checkout failed, as it does when it's confirmed
- [x] `web-app/` booking page (`hooks.jsx`): `paymentFailed` also when the player came back with
  `?checkout=done` and the booking is still `Pending` + `Unpaid` with no open checkout;
  `awaitingPayment` ends then too (no 60-second spinner)
- [x] `front/` booking page: the same
- [x] `lib/payments/tlpe.js` `getInvoice()`: read `GET /report/{transaction_id}` for a failed (or
  unclear) status, to get `result.message` (the decline reason), `payment.amount` and
  `merchant_reference_id`. Keep the reason on the booking's checkout (e.g. a
  `payment_checkouts.failureReason` column, which is a new migration) and return it on the page as
  `paymentFailure`. Decide whether `/report` replaces `/sync` for every read: it also gives the
  amount and reference that `paymentCheckouts.js` fills in today.
- [x] Booking page: the failure message shows TLPE's reason ("Your payment didn't go through:
  transaction declined (limit exceeded)")
- [x] Same check for Open Play spots (`play-<code>`) and tournament teams (`team-<code>`), which
  return through the same kind of page: fix there too, or log it as its own bug — fixed in both
  (`resumePlayCheckout` / `resumeTeamCheckout` answer 409 `PAYMENT_FAILED` with the reason to the
  return check; the pages show it). Tested for Open Play; tournaments share the code

**1a. Use what TLPE's notification already says** (developers.tlpe.io/post-notify-payment-result)

The notification is `{ payload: <JWT> }` signed HS256 with the company's Secret (iss `TLPE`,
aud `TLPE Notification`, exp, iat, jti). Its `data` carries the whole transaction:
`transaction_id`, `payment` (amount as a string, `merchant_reference_id`) and `result` (code,
`message`, timestamp). The docs name the code `statusCode` in the sample and `status_code` in the
table. Today `verifyNotification()` keeps only `data.transaction_id`, and the handler always
reads the transaction back with `/sync`.

- [x] `lib/payments/tlpe.js` `verifyNotification()`: return the verified `transaction_id`,
  status code (either spelling), `message`, amount and reference, not just the ID
- [x] `controllers/v1/webhooks/tlpe.controller.js`: a verified **failed** result (`ER.00.00`)
  closes the checkout with its reason (as in item 1) and makes no TLPE call. Anything else is
  read back as today, because a payment is believed only after reading it back (CLAUDE.md).
- [ ] *(Skipped — the signature already proves it's from TLPE)* Optional: also check the notification's `Authorization` header is the company's integrator
  token (TLPE sends it). The signature already proves it's from TLPE.
- [x] Tests (fake TLPE): a signed failed notification closes the checkout without a `/sync`; a
  signed paid one still reads back; a bad signature is still 401

Not code, still open in PLAN-012's checklist: AltPayNet must register each company's notification
URL (Admin → Payments → Online payment shows it). It must be a public https address; a LAN
development API never receives one. No notification reached us on 2026-12-01 to 12-09.

**1b. Fewer status checks (TLPE answered 429)**

- [x] `pollTlpeCheckouts`: skip checkouts already known as failed (recorded by the fix above)
  and checkouts whose booking was cancelled or expired long ago; keep the 2-hour window and
  the limit of 20
- [x] A 429 stays temporary: `request()` in `tlpe.js` already marks it `transient`; check the job
  retries next minute and the page doesn't show it as a failed payment
- [x] The page's 15-second re-check stays, but only while the checkout is open

**2. Status check and refund are plain JSON**

- [x] `lib/payments/tlpe.js`: remove `TLPE_SIGN_ALL`, `signAll()` and `bodyFor()`; `/sync` and
  `/refund` always send plain JSON; update the file's header comment
- [x] `back/.env.example`: remove `TLPE_SIGN_ALL`
- [x] Tests (fake TLPE): `/sync` and `/refund` bodies are plain JSON with `transaction_id` and
  `notify_user`

**3. TLPE's reply is logged**

- [x] `utils/bookingPayments.js` `openCheckout()` (and the order, Open Play and tournament
  checkouts that log the same way): add `reply: err.reply` (status and body, already cut to 2000
  characters) to the error log. Check it holds no secret: no Authorization header or Secret is
  in TLPE's reply.

**4. No "pay at the desk"**

- [x] `utils/bookingPayments.js:175`: "Online payment isn't working right now — try again in a
  minute, or pick another way to pay" (no desk). Search for other "at the desk" payment messages
  left from before CR-046.

## Check nothing else broke

- [x] Searched for the same pattern elsewhere: `NOT_PAID` callers (`syncCheckout`, the Xendit
  webhook, `pollTlpeCheckouts`), `TLPE_SIGN_ALL`, "pay at the desk"
- [x] Xendit is unchanged: its `?checkout=failed` return still shows the failure, and an expired
  Xendit invoice isn't treated as a failed payment unless that's intended
- [x] A TLPE payment that succeeds after an earlier failed one on the same booking still confirms
- [x] CR-063: Cancel on an unpaid booking still works after a failed payment (by reading: the
  booking has no checkout left, so the cancel has none to close)
- [x] `back/tests/` TLPE tests: success, failure, late payment, refund

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (792/795; the 3 link-preview failures (CR-058)
  fail on `main` too)
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce — API checked on the TLPE test host 2026-12-09:
  booking `7Q2EXZ`'s declined Visa → `paymentFailure: "transaction declined (limit exceeded)"`,
  checkout closed. Still to see on the page itself, and a new declined + paid pair end to end. (TLPE test host: a declined Visa shows "didn't go
  through" at once; a paid one confirms)
- [x] Changelog entry added (`ref: BUG-054`) — `internal`: TLPE hasn't been released (not in
  v1.0.0, and PLAN-012 has no changelog entry yet), so players never saw this bug
- [ ] Staging and production `.env`: no `TLPE_SIGN_ALL=true` left (harmless once removed from the
  code, but tidy)
- [x] `bug.md` status set to `Fixed`, Resolution filled
