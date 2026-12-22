# PLAN-012 · TLPE online payments and Billeroo posting — Checklist

> Tick items as they land. Plan: [plan.md](plan.md)

## Before going live (AltPayNet)

- [ ] Answers from AltPayNet on Open questions 1–5 (checkout API vs EPL, Billeroo timing / SKU /
      fee / token scope / idempotency). Questions 6–12 can be answered during testing.
      2026-12-16: the UAT sheet sends AltPayNet our side of Q1 (checkout API; EPL, reversal and
      chargeback marked out of scope) and shows Billeroo has a test host
      (`test-fs-api.billeroo.com`, part of Q4); their answers are still to come.
- [x] Server's public IP sent to AltPayNet and whitelisted — every UAT call to `test-api.tlpe.io`
      on 2026-12-16 got HTTP 200 (TLPE answers 401 to an IP it hasn't whitelisted).
- [ ] Each company's TLPE notification URL (shown in Admin → Payments) registered with AltPayNet —
      UAT postbacks TC_PN_14 / TC_PN_15 were **blocked** on this: waiting for AltPayNet to confirm
      `https://office.dynamicglobalsoft.com:1349/api/v1/webhooks/tlpe/<company key>`, then a
      `POST /api/v1/webhooks/tlpe/…` for transactions `261216013713TZH7935` (paid) and
      `261216013817DWV2263` (failed) to be seen in the API server's log.

## AltPayNet UAT — 2026-12-16 (API level)

Run through `lib/payments/tlpe.js` and `lib/payments/billeroo.js` against AltPayNet's test hosts,
not through the app. Results sheet, Postman collection and execution logs:
[docs/uat/altpaynet/](../../uat/altpaynet/).

- [x] TC_PO_01 payment options (`GET /options`)
- [x] TC_CP_02–05 checkouts (`/checkout`) — paid, pending, processing and rejected
- [x] TC_ST_06–09 sync (`/sync`) of each status
- [x] TC_R_10 / TC_R_11 full and partial refund (`/refund`) — found BUG-056 (refund ID not saved),
      fixed
- [x] TC_TDR_22 / TC_TDR_23 transaction report, found and unknown
- [x] TC_FS_24 Billeroo post (`/transaction/post`, `OK.00.05`)
- [ ] TC_PN_14 / TC_PN_15 postback notifications — blocked, see the notification URL item above
- Not run, out of scope: TC_TR_12–13 reversal, TC_EPL_16–19 Easy Payment Link, TC_CB_20–21
  chargeback.
- [ ] UAT results sheet sent to AltPayNet and their sign-off received

## Phase 1 — TLPE

### Backend

- [x] Migration `059_tlpe_billeroo.sql`:
  - `companies.paymentProvider`, `tlpeAuthorizationEnc`, `tlpeSecretEnc`, `tlpeMode`,
    `tlpeBilling`, `tlpeWebhookKey`, `billerooTokenEnc`, `billerooSku`, `billerooServiceFee`
  - new tables `payment_checkouts` and `billeroo_posts`
- [x] `lib/payments/errors.js`: `PaymentError`. `XenditError` extends it, with no change to
      Xendit behaviour.
- [x] `lib/payments/tlpe.js`:
  - `paymentMethods` (cached)
  - `createInvoice` (signed `/checkout`)
  - `getInvoice` (`/sync`) and `statusOf`
  - `refund` (full / partial)
  - `verifyNotification`, `signPayload`, `tlpeReference`, `splitName`, `testConnection`
  - `TLPE_API_URL` and `TLPE_SIGN_ALL` settings
- [x] `lib/payments/index.js`: dispatch on `account.provider` (expiry unsupported for TLPE), plus
      `paymentMethods`, `testConnection` and `providerLabel`.
- [x] `utils/companyPayments.js`:
  - `accountOf` returns the TLPE account shape
  - new `tlpeAccountForWebhookKey`, `venuePaymentMethods`, `paymentMethodProblem` and
    `billerooAccountForCompany`
- [x] `utils/paymentCheckouts.js`: `openProviderCheckout` (records every checkout in
      `payment_checkouts`) and `readCheckout` (fills TLPE's missing reference / amount / link).
- [x] `utils/bookingPayments.js`:
  - uses `lib/payments/index.js`
  - `provider` from the checkout on the payment inserts
  - `settleInvoice` reads through `readCheckout`, then queues the Billeroo post
  - `sendRefunds` drops the `provider = 'xendit'` filter, refunds through the payment's own
    provider (partial when one booking of an order), and refuses one for a provider no longer
    connected
  - `resumeCheckout` reopens a TLPE checkout only for the same method
  - `pollTlpeCheckouts` for the minute job
- [x] `utils/playPayments.js` and `utils/tournamentPayments.js`: the same switch to the provider
      layer, the method and the customer.
- [x] Pay endpoints take `paymentMethod`. A TLPE company with a missing or unknown method gets 400
      `PAYMENT_METHOD`, and an unknown one is refused before any court is held. The endpoints are:
  - public booking (create) and booking pay
  - player Open Play join and pay
  - player tournament register and pay
- [x] Public booking page, booking page, Open Play session and tournament replies include
      `paymentMethods`.
- [x] `controllers/v1/webhooks/tlpe.controller.js` at `/api/v1/webhooks/tlpe/:webhookKey`:
  - verify the JWT with that company's Secret (401 on failure)
  - `/sync`, then `settleInvoice`
  - 200 once verified; 503 when TLPE can't be reached
- [x] `jobs/bookingMaintenance.js`: open TLPE checkouts of the last two hours read back with `/sync`.
- [x] `admin/bookings.controller.js` messages no longer name Xendit.
- [x] `company-payments.controller.js` + validator:
  - `GET` returns the provider, TLPE view (methods, notification URL, billing) and Billeroo status
  - `PUT` saves Xendit or TLPE (TLPE checked with `/options` first, secrets encrypted)
  - `DELETE` disconnects the current provider
- [x] `auditTrail.middleware.js` `SENSITIVE_FIELDS` gains `authorization` and `billerooToken`
      (`secret` was already there).
- [x] `back/.env.example` documents `TLPE_API_URL`, `TLPE_SIGN_ALL`, `BILLEROO_API_URL` and
      `BILLEROO_TOKEN`.

### Tests

- [x] `tests/helpers/fakeTlpe.js`: `/options`, `/checkout` (checks the JWT), `/sync`, `/refund`, and
      signed notifications.
- [x] `tests/tlpe-client.test.js`: signing / verify, status mapping, `tlpeReference`, `splitName`.
- [x] `tests/tlpe-payments.test.js` covers:
  - connecting (wrong token refused; secrets never returned, stored encrypted, not audited)
  - the methods on the booking page; a missing or unknown method → 400 with no court held
  - the signed checkout for the picked method, with the player as the customer
  - a forged notification → 401; not paid → nothing; paid → Confirmed; again → recorded once
  - another company's notification URL can't settle it
  - the minute job settles a paid checkout nobody was notified about
  - Pay reopens the checkout for the same method, a new one for another
  - an order's booking cancelled → partial refund
  - Open Play spot and tournament entry paid through TLPE (entry refunded in full)
  - disconnecting stops online booking
- [x] Existing Xendit tests pass (one message assertion and the minute job's result shape updated).

### Frontend

- [x] `front/src/pages/Admin/DynaCam/Payments`:
  - `OnlinePaymentFormDrawer` gets a provider choice and TLPE fields (token, secret, mode, billing
    address), with a zod schema per provider that mirrors the validator
  - `OnlinePaymentCard` shows the provider, mode, methods and the TLPE notification URL
- [x] `web-app/src/components/PaymentMethodPicker.jsx`: shown only when `paymentMethods` is not
      empty.
- [x] Picker wired into these web-app pages, sending `paymentMethod`:
  - `pages/Public/Book`
  - `pages/Public/Booking`
  - `pages/Public/OpenPlaySession`
  - `pages/Public/Event`
- [x] Legacy `front/src/pages/Public/{Book,Booking}`: the same picker.

## Phase 2 — Billeroo

### Backend

- [x] `lib/payments/billeroo.js`:
  - `postTransaction` sends `POST /transaction/post`; 200 + `OK.00.05` returns the reference
  - 400/401/422 → non-transient `BillerooError`
  - network / 5xx → transient
- [x] Every recorded TLPE payment queues one `billeroo_posts` row (`UNIQUE(gatewayReference)` keeps
      it at one post) and sends it once; a failure never changes the settle's result. Applies to
      booking, order, play and team settles.
- [x] `utils/billerooPosts.js` `runBillerooPosts()` in the minute job:
  - queues paid TLPE transactions with no post (last 7 days)
  - sends due `Queued` rows; backoff 1/5/15/60 min then hourly, up to 24 tries
  - 4xx stops retrying (`Failed`)
  - stale `Sending` rows go back to `Queued`
  - no token yet: waits, not counted as a try
- [x] `company-payments.controller.js`:
  - Billeroo token / SKU / service fee saved with TLPE (token encrypted, write-only; blank keeps it)
  - `GET` returns Billeroo `connected` and posted / waiting / failed counts with the last error
  - `POST /billeroo/retry` and `DELETE /billeroo` behind `checkPermission("payments", null, "write")`
- [x] `BILLEROO_TOKEN` in `.env` stands in for the default company only.

### Tests

- [x] `tests/helpers/fakeBilleroo.js`: `/transaction/post`, switchable to 500 / 422.
- [x] `tests/tlpe-payments.test.js` (Billeroo) covers:
  - posted once with the right fields (references, amount, SKU, fee, method, date)
  - settled twice → posted once
  - 500 → queued for a retry; 422 → `Failed`; Retry from Admin → `Posted`
  - a Billeroo outage never touches the booking

### Frontend

- [x] `OnlinePaymentFormDrawer` gets an optional Billeroo section (token, SKU, service fee).
- [x] `OnlinePaymentCard` shows Billeroo's status, waiting / failed counts and **Post again**.

## Phase 3 — Together, on AltPayNet's test hosts (by hand)

Through the app, end to end. The UAT run above proved the TLPE and Billeroo calls themselves;
these check the app's flows around them.

- [ ] Admin: connect TLPE with the test Authorization token and Secret. The methods list loads.
- [ ] Book → pick a method → pay with a sandbox card:
  - the notification arrives
  - the booking is `Confirmed`
  - the Billeroo post is `Posted` with a reference
- [ ] Order of two bookings: one transaction, cancel one booking → partial refund done.
- [ ] Open Play spot and tournament entry paid through TLPE.
- [ ] Notification blocked (webhook URL wrong): the return page still confirms through `/sync`.
- [ ] Billeroo token wrong: the post is `Failed`, the booking is unaffected; fix the token → Post
      again → `Posted`.
- [ ] Xendit company: unchanged flow, no picker, no Billeroo post.

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (lint: only the warnings `main` already had;
      695 tests)
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] Migration 059 applied (pending: `npm run db:migrate` on each server at deploy)
- [ ] Tried in the browser: a TLPE company's player books, picks GCash/card, pays on TLPE's page,
      returns to a confirmed booking, and the payment shows as posted to Billeroo in Admin
- [ ] Changelog entry added in `docs/changelog/unpublished/` (`ref: PLAN-012`)
- [ ] `plan.md` status set to `Done`
