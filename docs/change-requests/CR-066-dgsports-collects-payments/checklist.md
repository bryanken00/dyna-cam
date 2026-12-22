# CR-066 · DGSports collects every online payment — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered (1–3 by bryanken00, 4–5 defaults), recorded in request.md
- [x] Plan written through `plan-doc` (size L), linked both ways: [PLAN-015](../../plans/PLAN-015-company-payouts/plan.md) phase A
- [x] Load `backend-conventions` and `frontend-conventions`

## Build — API

- [x] Migration `064_platform_payment_account.sql`:
  - `payments.paidTo` and `payment_checkouts.paidTo` `ENUM('Platform','Company')`
  - every existing row is `'Company'`: built as `NOT NULL DEFAULT 'Company'` rather than NULL plus
    a backfill, so a row written by the previous release after a rollback (which pays into the
    company's own account) is labelled correctly too
  - additive: the previous release ignores both columns
- [x] `utils/platformPayments.js` (or inside `utils/companyPayments.js`): the platform account
      from `platform_settings` (`paymentProvider`, encrypted Xendit / TLPE / Billeroo keys, modes,
      TLPE billing, webhook keys, Billeroo SKU / fee). It falls back to `XENDIT_SECRET_KEY` /
      `BILLEROO_TOKEN` per Open question 5.
- [x] `utils/companyPayments.js`:
  - `paymentAccountForVenue`, `venuePaysOnline` and `venuePaymentMethods` return the platform
    account (`platformPaymentAccount`); Billeroo: `platformBillerooAccount`, and
    `billerooAccountForCheckout` picks by the checkout's `paidTo`. No per-company switch (every
    Active company).
  - the old per-company lookup is kept only for `paidTo = 'Company'` money, through
    `accountForPaidTo(db, paidTo, venueId)` (the name the checklist gave, `legacyCompanyAccount()`,
    became this one call)
- [x] Every checkout records `paidTo = 'Platform'`, and so does every payment row made from it:
      `utils/paymentCheckouts.js`, `bookingPayments.js`, `playPayments.js`, `tournamentPayments.js`
- [x] `sendRefunds`, `handleRefundEvent`, `resumeCheckout` (and the Open Play / tournament Pay),
      closing a checkout, and the minute job's TLPE re-check use the account the payment / checkout
      was made into (`paidTo`, through `accountForCheckout`)
- [x] Added: a signed "failed" notice (taken without a read-back) only closes a checkout of the
      account that sent it (`recordFailedCheckout`'s `paidTo`)
- [x] Added: key rotation (`utils/crypto/reencrypt.js`) re-encrypts the `payment…Enc` rows of
      `platform_settings` and leaves its plain settings alone
- [x] Webhooks:
  - `/webhooks/xendit` and a platform TLPE URL settle with the platform account, with no
    company check
  - `/webhooks/xendit/:webhookKey` and `/webhooks/tlpe/:webhookKey` keep settling only
    `'Company'` checkouts of that company, through `WRONG_COMPANY` as today
- [x] `controllers/v1/backoffice/payments.controller.js` at `/api/v1/backoffice/payments`:
  - GET / PUT / DELETE, `POST billeroo/retry`, `DELETE billeroo`, moved from
    `admin/company-payments.controller.js`
  - keys write-only and tested with the provider before saving
  - each change written through `utils/platformAudit.js`, with the keys left out
    (`PAYMENT_ACCOUNT_CONNECT`, `PAYMENT_ACCOUNT_DISCONNECT`, `BILLEROO_RETRY`, `BILLEROO_DISCONNECT`)
- [x] Validator moved to `validators/backoffice-payments.validator.js`
- [x] `admin/company-payments.controller.js`, its route in `routes/v1/admin/index.js` and its
      validator removed
- [x] Added: `GET /api/v1/admin/online-payment` (`payments` read) → `{ on, provider, runBy }`, for
      Admin → Payments' read-only line
- [x] `utils/billerooPosts.js` posts with the platform token. Each post keeps its `companyId`.
      The summary and Post again cover every post (only the back office sees them).
- [x] Booking-readiness messages (CR-060) no longer tell staff to connect Xendit (the text is in
      `BookingRulesSection.jsx`; the API only sends the `onlinePayment` check)
- [x] `back/.env.example`: the `XENDIT_*` / `BILLEROO_TOKEN` comments say they're DGSports'
      platform account

## Build — Client

- [x] `front/src/pages/Backoffice/Settings`: an Online payment section using the moved
      `OnlinePaymentCard` and `OnlinePaymentFormDrawer`. The copy is for super admins (the
      notification URL is the one to send AltPayNet).
- [x] `front/src/services/api|requests/backoffice/payments.js`, with React Query keys under the
      back office
- [x] `front/src/pages/Admin/DynaCam/Payments`: the card, drawer, hooks and
      `services/*/admin/companyPayments.js` removed, replaced by a read-only "Online payment is run
      by DGSports · On / Off" line
- [x] `BookingRulesSection.jsx`: the readiness text says "Online payment isn't on yet … Ask DGSports
      to turn it on" (its "Open Payments" link and the `canOpenPayments` prop are gone)

## Tests

- [x] `tests/tlpe-payments.test.js` and `company-xendit.test.js` (now `platform-payments.test.js`)
      moved to the platform account
- [x] New: a super admin connects and disconnects. A company token gets 401/403 on
      `/backoffice/payments`. `/admin/company-payments` is gone (404).
- [x] New: two companies' venues both pay into the platform account. Each payment shows only in
      its own company's Admin → Payments.
- [x] New: a `paidTo = 'Company'` payment refunds through that company's saved keys, or shows
      Refund failed when they're gone. A late webhook on a company URL still settles its old checkout.
- [x] New: Billeroo posts use the platform token and keep each company's `companyId`
      (`tlpe-payments.test.js`: posted with DGSports' token, no `BILLEROO_TOKEN` set)
- [x] New: key rotation moves DGSports' payment keys and leaves plain settings alone
      (`secret-rotation.test.js`)
- [x] New: disconnecting stops new checkouts. Paid bookings are unchanged.

## Docs

- [x] `CLAUDE.md` online payment paragraph rewritten (one DGSports account, set in the back office;
      payouts outside the system)
- [x] PLAN-012 revision line: TLPE is set up in the back office. AltPayNet registers one
      notification URL.
- [x] PLAN-013 revision line: `XENDIT_SECRET_KEY` is now DGSports' collection account, so billing
      must still use a separate one

## Acceptance

The API tests cover each of these (`platform-payments.test.js`, `tlpe-payments.test.js`). All
tried in the running app on the dev server and reported passed by bryanken00, 2026-12-22.

- [x] Company staff, the Owner included, see no way to set up online payment anywhere in Admin
- [x] A super admin connects Xendit, or TLPE with Billeroo, in Back office → Settings. A wrong key
      is refused, and a saved key is never shown again.
- [x] Once connected, a player books and pays online at a venue of any company, and that venue
      shows on Discover
- [x] The payment lands in DGSports' account and shows only in that company's Admin → Payments
- [x] A cancelled booking, Open Play spot or tournament entry is refunded from DGSports' account
- [x] A payment made before the switch into a company's own account still refunds, or shows
      Refund failed with a reason
- [x] Disconnecting stops new online payments everywhere. Paid bookings stay paid.
- [x] Back office → Activity shows who changed the online payment setup, and when

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (lint: only the 12 warnings `main` has; 811 tests)
- [x] `cd front && npm run lint && npm run build` passes (only the 9 warnings `main` has)
- [x] `cd web-app && npm run lint && npm run build` passes (no change expected; it reads
      `paymentMethods` as before)
- [x] Migration 064 applied, or noted as pending for deploy, and the platform account connected
      right after the deploy (applied to the dev database 2026-12-22; pending: `npm run db:migrate`
      on each other server, then connect DGSports' account in Back office → Settings)
- [x] Changelog entry added (`ref: CR-066`, impact `major`):
      `docs/changelog/unpublished/2026-12-22-dgsports-collects-payments.md`
- [x] Requester shown the result and signed off (bryanken00, 2026-12-22)
- [x] `request.md` status set to `Done`
