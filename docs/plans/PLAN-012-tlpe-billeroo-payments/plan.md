# PLAN-012 · TLPE online payments and Billeroo posting

> **Status:** In progress · **Created:** 2026-12-02 · **Owner:** bryanken00 · **Checklist:** [checklist.md](checklist.md)
> **Related:** PLAN-003 (court booking, Xendit), PLAN-007 (booking orders), PLAN-008 phase C (each company's own Xendit), PLAN-009 phases C/E (Open Play and tournament fees), CR-033 (built-in test checkout), CR-046 (online-only payment)

> Numbering: PLAN-011 is taken on the `standalone` branch (the Windows installer), which is never
> merged into `main`, so this plan skips to 012 to keep the two apart.

## Goal

A company can take its players' online payments through **TLPE** (AltPayNet's payment gateway),
not only through Xendit. Every payment TLPE confirms is then **posted to Billeroo** (AltPayNet's
fulfillment ledger), so AltPayNet can reconcile and settle it. Players pick a payment method (GCash,
Maya, card, …) on our page and pay on TLPE's page. Bookings, orders, Open Play spots and tournament
entries all work the same way they do with Xendit today.

## Context

Today every online payment goes through Xendit:

- [`lib/payments/xendit.js`](../../../back/server/src/lib/payments/xendit.js) is the client:
  `createInvoice`, `getInvoice`, `expireInvoice`, `refund`, `getRefund`, `getBalance`. Each call
  takes the company's account. [`lib/payments/sandbox.js`](../../../back/server/src/lib/payments/sandbox.js)
  stands in for it when the server has no real keys (CR-033).
- [`utils/companyPayments.js`](../../../back/server/src/utils/companyPayments.js) works out which
  account a venue, company or webhook key uses (`paymentAccountForVenue`, `…ForCompany`,
  `…ForWebhookKey`, `venuePaysOnline`). The default company falls back to `XENDIT_SECRET_KEY`.
- [`utils/bookingPayments.js`](../../../back/server/src/utils/bookingPayments.js) handles booking
  and order payments:
  - `openCheckout` / `openOrderCheckout` / `resumeCheckout` open the checkout.
  - `settleInvoice` reads the invoice back and settles it. It routes `booking-`, `order-`, `play-`
    and `team-` references. A payment that comes too late is refunded ("Paid online but not kept").
  - Refunds: `sendRefunds` and `handleRefundEvent`.
  - `runPaymentFollowUps` closes the checkout and sends refunds after a cancel.
- [`utils/playPayments.js`](../../../back/server/src/utils/playPayments.js) and
  [`utils/tournamentPayments.js`](../../../back/server/src/utils/tournamentPayments.js) are the
  same for Open Play and tournament fees.
- Each of these writes `payments` rows with `provider = 'xendit'`. `sendRefunds` only picks up
  `provider = 'xendit'` rows.
- [`controllers/v1/webhooks/xendit.controller.js`](../../../back/server/src/controllers/v1/webhooks/xendit.controller.js)
  receives Xendit's events at `/api/v1/webhooks/xendit/:webhookKey`.
- [`controllers/v1/admin/company-payments.controller.js`](../../../back/server/src/controllers/v1/admin/company-payments.controller.js)
  and the Payments page ([`OnlinePaymentCard`](../../../front/src/pages/Admin/DynaCam/Payments/components/OnlinePaymentCard.jsx),
  [`OnlinePaymentFormDrawer`](../../../front/src/pages/Admin/DynaCam/Payments/components/OnlinePaymentFormDrawer.jsx))
  connect a company's Xendit. The keys are stored encrypted, write-only, and checked with
  `getBalance` before saving.

AltPayNet has onboarded us. They gave us:

- TLPE v2 **test** credentials: an Authorization token and a Secret key.
- A **dynamic Easy Payment Link**.
- A **Billeroo** Fulfillment Authorization token.

There is no TLPE or Billeroo code in the repo yet. An earlier TLPE attempt on a throwaway branch was
discarded on 2026-12-02; this plan starts again from `main`.

### What TLPE and Billeroo are (from developers.tlpe.io / developers.billeroo.com)

**TLPE checkout API.** Test host `https://test-api.tlpe.io`, live host `https://api.tlpe.io`.

- **Authentication:** every call sends `Authorization: <integrator token>`. AltPayNet must
  whitelist the server's IP.
- `GET /options` returns the payment methods `[{ code, value, image }]`.
- `POST /checkout` takes `{ payload: <JWT> }`, signed HS256 with the **Secret**.
  - Standard claims: `exp` (+180 s), `path: "/checkout"`, `method: "POST"`, `jti`.
  - `data.customer`: name, billing address, email and mobile.
  - `data.payment`: `description`, `amount`, `currency: "PHP"`, `option`, and
    `merchant_reference_id` (alphanumeric, 1–45 characters).
  - `data.route`: `callback_url` and `notify_user`.
  - `data.time_offset`: `"+08:00"`.
  - It returns `transaction_id` and `payment_url`.
- `POST /sync { transaction_id }` returns the status:
  - `OK.00.00`: paid
  - `OK.00.10`: pending
  - `OK.01.00`: waiting
  - `ER.00.00`: failed
  - It does **not** return the reference or the amount.
- `POST /refund { transaction_id, reason[, amount] }` (full or partial):
  - `OK.02.00` / `OK.04.00`: done
  - `OK.02.10` / `OK.03.00` / `OK.04.10` / `OK.05.00`: pending
  - `ER.20.xx`: refused
  - There is no refund webhook.
- **Notifications** are `{ payload: <JWT> }` signed with the Secret:
  - `iss: "TLPE"`, `aud: "TLPE Notification"`, and `data.transaction_id`.
  - AltPayNet registers the URL when they board us. Retries are not documented.
- A checkout has **no expiry and no cancel**.

**TLPE Easy Payment Link (dynamic).** `POST …/transaction/pay?token=Bearer …` with customer,
payment and route returns a hosted `link`. TLPE's own page may let the player choose the method.
The docs only show the result coming back as the callback redirect, with no notification.

**Billeroo Fulfillment — Post Transaction.** `POST https://fs-api.billeroo.com/transaction/post`.

- `Authorization: <integrator token>`, with no Bearer and no signing.
- Body: `{ payment: { merchantReference, gatewayReference, sku, billAmount, serviceFee,
  paymentDate, postingDate, option }, customParameters }`.
  - `gatewayReference` is required.
  - Dates are `YYYY-MM-DD HH:MM:SS`.
- 200 returns `{ reference, statusCode: "OK.00.05", statusDescription: "Payment Posted" }`.
- 400, 401 and 422 are errors; a 422 carries `messages`.
- Not documented: a test host, idempotency, and the field tables (shown only as images).

**Why there are two tokens:** they are two services. TLPE moves the money; it needs the token plus
the Secret to sign checkouts and verify notifications. Billeroo records each payment that TLPE
confirmed; it needs only its own token. Separate keys keep each one's access narrow.

## Approach

Two phases on one branch. Phase 1 builds TLPE behind a provider switch, without changing any
Xendit behaviour. Phase 2 adds the Billeroo post after each confirmed TLPE payment. Then both are
tested together against AltPayNet's test hosts.

### 1. Provider switch (`lib/payments/index.js`)

- **New `lib/payments/index.js`.** It dispatches on `account.provider` (`"xendit"` | `"tlpe"`) and
  offers one shape to the payment utils:
  - `createInvoice({ externalId, amount, returnUrl, email, description, method, customer }, account)`
    → `{ id, externalId, status, paid, amount, currency, url, expiresAt }`
  - `getInvoice`, `expireInvoice`, `refund`, `getRefund`
  - `paymentMethods(account)`, `testConnection(account)`, `providerLabel(account)`
  - Xendit's functions keep their current behaviour behind it.
- **New `lib/payments/errors.js`.** It holds `PaymentError` (`transient`, `status`, `code`).
  `XenditError` and the new `TlpeError` extend it, so callers check `err instanceof PaymentError`.
- **New `lib/payments/tlpe.js`.** It uses Node's built-in `fetch` and signs its own HS256 JWT with
  `crypto.createHmac`, so it adds no new dependency. Its functions:
  - `listOptions` / `paymentMethods`: `GET /options`, cached per account for a few minutes.
  - `createInvoice`: `POST /checkout` with a signed payload.
    - `merchant_reference_id` is our external ID made alphanumeric: `tlpeReference()`, for
      example `ORDERK7QM2P` plus a short suffix, because a resumed checkout needs a fresh, unique
      reference.
    - `customer` comes from the signed-in player (name split by `splitName()`, email, phone).
    - The billing address comes from the company's saved TLPE billing details.
    - `expiresAt` is null, because TLPE checkouts never expire.
  - `getInvoice`: `POST /sync`, mapped onto the shared shape.
    - `/sync` doesn't return the reference or the amount, so `externalId` and `amount` come from
      our own `payment_checkouts` row (below).
  - `refund`: full or partial. A partial refund sends `amount`. Pending codes map to `PENDING`;
    `ER.20.xx` maps to a non-transient `TlpeError`.
  - `expireInvoice`: a no-op that returns `{ expired: false, unsupported: true }`.
  - `verifyNotification(payload, account)`: checks the HS256 signature, `iss`, `aud` and `exp`.
  - Whether `/sync` and `/refund` must also be signed is unclear in TLPE's docs.
    `TLPE_SIGN_ALL=true` signs them too, so the answer is a setting, not a code change.
- **Hosts and test mode.** `TLPE_API_URL` overrides the host; tests point it at a fake server. The
  company's saved mode (`test` | `live`) picks `test-api.tlpe.io` or `api.tlpe.io`.
- **Sandbox (CR-033).** The sandbox stands in for Xendit only. A company connected to TLPE uses
  TLPE's own test host in test mode (the tests use a fake TLPE server).

### 2. Data model — migration `059_tlpe_billeroo.sql`

- **`companies`** gets these columns:
  - `paymentProvider ENUM('xendit','tlpe') NOT NULL DEFAULT 'xendit'`
  - `tlpeAuthorizationEnc` and `tlpeSecretEnc` (`TEXT NULL`, from `encryptSecret`)
  - `tlpeMode ENUM('test','live') NULL`
  - `tlpeBilling JSON NULL`: the billing address sent as the customer's (line1, line2, city,
    province, zip, country `PH`). Players don't type one.
  - `tlpeWebhookKey VARCHAR(64) NULL UNIQUE`
  - `billerooTokenEnc TEXT NULL`, `billerooSku VARCHAR(100) NULL`, `billerooServiceFee DECIMAL(10,2) NULL`
    (see Open questions)
- **New `payment_checkouts` table.** It is our own record of each checkout we open:
  - Columns: `paymentCheckoutId`, `provider`, `checkoutId` (the TLPE `transaction_id`),
    `companyId`, `venueId`, `externalId` (`booking-…` / `order-…` / `play-…` / `team-…`), `amount`,
    `method`, `status`, `dateCreated`, `dateUpdated`.
  - `UNIQUE(provider, checkoutId)`.
  - TLPE's `/sync` can't tell us which booking or amount a transaction belongs to, so
    `settleInvoice` reads it from here. Xendit checkouts can be recorded here too, which is harmless
    and useful for one admin view.
- **New `billeroo_posts` table.** It holds one row per confirmed TLPE transaction:
  - Columns: `billerooPostId`, `paymentCheckoutId` (UNIQUE), `companyId`, `merchantReference`,
    `gatewayReference`, `billAmount`, `serviceFee`, `option`, `paymentDate`.
  - Status: `status ENUM('Queued','Sending','Posted','Failed')`, `billerooReference`, `attempts`,
    `nextAttemptAt`, `lastError`, `postedAt`, `dateCreated`, `dateUpdated`.
  - The UNIQUE key on `paymentCheckoutId` means a webhook that arrives twice, or a webhook plus a
    return redirect, can't queue a second post.
- **`payments.provider`** already exists (`VARCHAR(30)`). TLPE rows say `'tlpe'`, and `providerRef`
  is the `transaction_id`.

### 3. Accounts, checkouts and settling

- **`companyPayments.js`.** `accountOf(company)` returns the account for the company's
  `paymentProvider`:
  - TLPE: `{ provider: "tlpe", authorization, secret, mode, billing, webhookKey, billeroo, source }`
  - Xendit: as today, plus `provider: "xendit"`.
  - `paymentAccountForWebhookKey` also looks up `tlpeWebhookKey`.
  - New `venuePaymentMethods(db, venueId)` and `paymentMethodProblem(account, method)`.
- **Payment utils.** `bookingPayments.js`, `playPayments.js` and `tournamentPayments.js` call
  `lib/payments/index.js`, not `xendit.js`.
  - The four `provider = 'xendit'` inserts take `account.provider`.
  - `sendRefunds` stops filtering on `provider = 'xendit'`; it uses the payment's own provider and
    its venue's account.
  - Every checkout we open is written to `payment_checkouts` in the same transaction as the hold
    (`recordCheckout`).
- **Choosing a method.** The pay endpoints (booking, order, Open Play spot, tournament entry) take
  an optional `paymentMethod`. For a TLPE company it is required and must be one of
  `paymentMethods(account)`; otherwise the reply is 400 `PAYMENT_METHOD`.
  - The public booking replies, and the Open Play / tournament replies, gain
    `paymentMethods: [{ code, label, image }]` (empty for Xendit, which picks its own).
  - The body may be empty, so it is validated with `z.preprocess((b) => b ?? {}, …)`.
- **Webhook.** New `controllers/v1/webhooks/tlpe.controller.js` at `/api/v1/webhooks/tlpe/:webhookKey`:
  1. It finds the company by key.
  2. It runs `verifyNotification`; a bad signature is 401.
  3. It **reads the transaction back with `/sync`** and calls `settleInvoice` with that result.
     The notification body is never trusted, the same rule as Xendit.
  4. It always answers 200 once verified, so TLPE doesn't retry a settled transaction.
- **Return redirect.** `callback_url` is the existing return page. The page's "check payment" call
  (`settleInvoice(db, checkoutId)` in `public/booking.controller.js`) runs `/sync` as well. That
  covers a notification that is late or lost.
- **No expiry.** TLPE checkouts can't be expired:
  - `runPaymentFollowUps` and `resumeCheckout` skip `expireInvoice` for TLPE.
  - The hold still runs out on our side, the same as today.
  - A payment that arrives after the hold is gone goes down `settleInvoice`'s existing
    "Paid online but not kept → refunded" path, which now refunds through TLPE.
  - The minute job reads every TLPE checkout opened in the last two hours and not yet paid back
    with `/sync` (newest 20 a minute), and settles the paid ones.
- **Refunds.** `sendRefunds` sends TLPE refunds:
  - Full when the payment row is the whole transaction.
  - Partial (`amount`) for one booking out of an order.
  - A done or pending code means TLPE accepted it: the payment reads Refunded, the same as an
    accepted (PENDING) Xendit refund. TLPE has no refund webhook or refund-status call, so there's
    nothing to poll.
  - A refused code (`ER.20.xx`) shows **Refund failed**, the same as today.
  - If the company has since switched provider, the refund isn't sent: it shows **Refund failed**
    with "refund it there".
- **Wording.** "Xendit" in player and staff messages becomes the provider's label, for example
  `cancelMessage` in `admin/bookings.controller.js` ("refunded online through Xendit").

### 4. Billeroo posting (phase 2)

- **New `lib/payments/billeroo.js`.** `postTransaction(payment, account)` sends `POST /transaction/post`:
  - Host: `BILLEROO_API_URL`, default `https://fs-api.billeroo.com`.
  - 200 + `OK.00.05` → `{ reference }`.
  - 400/422 → non-transient `BillerooError` with `messages`.
  - 401 → non-transient (wrong token).
  - Network errors and 5xx → transient.
- **Queue.** When `settleInvoice` records a **TLPE** payment (kept, or refunded because its booking
  couldn't keep it — the money did go through TLPE), it queues one `billeroo_posts` row `Queued`
  right after the settle (`utils/billerooPosts.js`). The minute job also queues any paid TLPE
  transaction of the last 7 days with no post, in case of a crash in between:
  - `merchantReference` = our booking / order / play / team code.
  - `gatewayReference` = the TLPE `transaction_id`.
  - `billAmount` = the transaction amount.
  - `serviceFee` and `sku` = the company's saved values, read when the post is sent.
  - `option` = the method code.
  - `paymentDate` = when TLPE confirmed it, in Manila time.
- **Sending.** After commit, the post is sent once right away, outside the request's result: a
  failure never changes the booking, the payment or the reply.
- **Retry.** The existing minute job (`jobs/bookingMaintenance.js`) runs `runBillerooPosts()`:
  - It claims `Queued` / `Failed` rows whose `nextAttemptAt` has passed (`UPDATE … SET status = 'Sending'`).
  - It posts each one.
  - Backoff: 1, 5, 15, 60 minutes, then hourly, up to 24 attempts. Then the row stays `Failed`,
    and Admin shows the failed count with **Post again**.
  - No Billeroo token yet: the post waits (checked hourly) and isn't counted as an attempt.
  - A non-transient 4xx stops retrying at once.
  - A row stuck in `Sending` for more than 10 minutes is put back to `Queued`.
- **Refunds and Billeroo.** Billeroo documents no reversal. Until AltPayNet says otherwise, a
  refund is not posted to Billeroo (see Open questions).
- **Xendit payments are never posted to Billeroo.** Billeroo needs a TLPE `gatewayReference`.

### 5. Admin — Payments → Online payment

- **API.** `company-payments.controller.js` `GET` returns:
  - `provider`
  - for TLPE: `mode`, `billing` (no secrets), `methods` (live from `/options`), the TLPE webhook
    URL to send AltPayNet, and a Billeroo block (`connected`, `sku`, `serviceFee`, counts of
    `Failed` / `Queued` posts).
- **Saving TLPE.** `PUT` takes `{ provider: "tlpe", authorization, secret, mode, billing,
  billerooToken?, billerooSku?, billerooServiceFee? }`:
  - It checks the token with `GET /options` before saving (`testConnection`).
  - The secrets are stored with `encryptSecret`, write-only, never returned.
  - These field names are added to `SENSITIVE_FIELDS` in `middlewares/auditTrail.middleware.js`.
- **Saving Xendit** is unchanged (`provider: "xendit"`). Switching provider is allowed while no
  checkout is open, using the same "open checkouts" warning the drawer already shows.
- **`DELETE`** disconnects the current provider.
- **New `POST /billeroo/retry`** puts every `Failed` post back to `Queued`, and **`DELETE /billeroo`**
  forgets the Billeroo token. Permission: `payments` write.
- **UI.**
  - `OnlinePaymentCard` shows the provider, mode, methods, the webhook URL and Billeroo's status.
  - `OnlinePaymentFormDrawer` gets a provider choice (Xendit / TLPE). TLPE fields:
    - Authorization token and Secret key (`PasswordInput`)
    - Test/Live
    - Billing address
    - an optional Billeroo section: token, SKU, service fee
  - The zod schema is split per provider and mirrors the validator.
- **Permission:** `payments`. Read to look, write to connect, disconnect or retry. No new permission row.

### 6. Player pages

- **New `PaymentMethodPicker`** in `web-app/src/components/`: a grid of the methods with their
  images.
  - It shows only when `paymentMethods` is not empty, so it never appears for Xendit companies.
  - The chosen code goes with the pay request.
- **Used on:**
  - web-app `pages/Public/Book` (checkout of an order)
  - `pages/Public/Booking` (pay / resume)
  - `pages/Public/OpenPlaySession` (paid spot)
  - `pages/Public/Event` (tournament entry)
  - The legacy `front/src/pages/Public/{Book,Booking}` get the same picker, or redirect to the
    player app where `VITE_PLAYER_APP_URL` is set.
- **Services.** `services/api/public/player.js` and `bookings.js` send `paymentMethod`.

### 7. Tests (`back/tests/`)

- **`helpers/fakeTlpe.js`.** A local HTTP server that implements `/options`, `/checkout` (it checks
  the JWT), `/sync`, `/refund`, and can send a signed notification.
- **`helpers/fakeBilleroo.js`.** Implements `/transaction/post` and can be told to answer 422, 401
  or 500.
- **`tlpe-client.test.js`.** Signing and verifying, status mapping, `tlpeReference`, `splitName`.
- **`tlpe-payments.test.js`.**
  - Booking, order, Open Play and team paid through TLPE.
  - Webhook with a bad signature → 401.
  - Webhook body ignored; `/sync` decides.
  - Paid after the hold expired → refunded.
  - Full and partial refund; pending refund polled to done.
  - Missing or unknown `paymentMethod` → 400.
  - Another company's webhook key → `WRONG_COMPANY`.
- **`billeroo-posts.test.js`.**
  - A post is queued once even when the payment is settled twice.
  - 200 → `Posted` with a reference.
  - 500 → retried later.
  - 422 → `Failed` with no retry.
  - A Billeroo outage never fails the settle.
  - Xendit payments are never posted.
- **Xendit tests keep passing unchanged.**

### Alternatives considered

- **TLPE Easy Payment Link instead of the checkout API.** It is simpler: one call, and TLPE's page
  picks the method. But no notification is documented for it, so we would rely only on the
  redirect and polling. A player who closes the tab before the redirect would be confirmed late or
  not at all. Kept as a fallback if AltPayNet confirms that EPL also sends notifications
  (Open question 1). The provider switch makes it a small swap inside `tlpe.js`.
- **Replace Xendit with TLPE outright.** No: companies already connected to Xendit keep working,
  and the default company still uses the server's Xendit keys. Each company picks one provider.
- **Billeroo as a separate change after TLPE is live.** No: AltPayNet expects each confirmed
  payment posted. Building the queue now, with the settle that feeds it, avoids a backfill of
  payments that went unposted.
- **Billeroo token in `.env` only.** It would be simpler if AltPayNet gives one token per
  integrator, not per merchant. The plan stores it per company and lets `BILLEROO_TOKEN` in `.env`
  stand in for the default company, the same as Xendit. Open question 4 decides.
- **A JWT library (`jsonwebtoken`, which the API already uses for staff tokens).** It is fine to
  reuse for HS256 if it handles TLPE's claims as-is. Hand-rolled HMAC is the fallback, and the
  choice is made when building `tlpe.js`.

## Affected areas

| Area | Files / tables | Change |
| --- | --- | --- |
| Database | `back/database/migrations/059_tlpe_billeroo.sql` | `companies` provider / TLPE / Billeroo columns; new `payment_checkouts`, `billeroo_posts` |
| Payment clients | `back/server/src/lib/payments/{index,errors,tlpe,billeroo}.js` (new), `xendit.js` | Provider dispatch; TLPE and Billeroo clients; `XenditError` extends `PaymentError` |
| Payment logic | `back/server/src/utils/{companyPayments,bookingPayments,playPayments,tournamentPayments}.js` | Provider-aware accounts, checkouts, settle, refunds; Billeroo queue on settle |
| Webhooks | `back/server/src/controllers/v1/webhooks/tlpe.controller.js` (new), routes index | `/api/v1/webhooks/tlpe/:webhookKey` |
| Public / player API | `controllers/v1/public/booking.controller.js`, `public/open-play.controller.js`, `public/tournaments.controller.js`, `player/open-play.controller.js`, `player/tournaments.controller.js` (+ validators) | `paymentMethods` in replies; `paymentMethod` on pay |
| Admin API | `controllers/v1/admin/company-payments.controller.js`, `validators/company-payments.validator.js`, `admin/bookings.controller.js`, `middlewares/auditTrail.middleware.js` | TLPE + Billeroo settings, retry, provider wording, secret fields masked |
| Jobs | `back/server/src/jobs/bookingMaintenance.js`, `utils/billerooPosts.js` (new), `utils/paymentCheckouts.js` (new) | Billeroo queue and retries; open TLPE checkouts polled with `/sync` |
| Env | `back/.env.example` | `TLPE_API_URL`, `TLPE_SIGN_ALL`, `BILLEROO_API_URL`, `BILLEROO_TOKEN` (default company only) |
| Admin UI | `front/src/pages/Admin/DynaCam/Payments/{hooks.jsx,components/OnlinePaymentCard.jsx,components/OnlinePaymentFormDrawer.jsx}`, `services/*/admin/companyPayments.js` | Provider choice, TLPE / Billeroo fields, Billeroo status + retry |
| Player UI | `web-app/src/components/PaymentMethodPicker.jsx` (new), `web-app/src/pages/Public/{Book,Booking,OpenPlaySession,Event}`, `front/src/pages/Public/{Book,Booking}`, `services/api/public/*` | Method picker; send `paymentMethod` |
| Tests | `back/tests/helpers/{fakeTlpe,fakeBilleroo}.js`, `back/tests/{tlpe-client,tlpe-payments,billeroo-posts}.test.js` | New |
| Permissions | `payments` | Unchanged; reused |

## Out of scope

- The mobile app (`app/`): it has no payment screens.
- Moving existing Xendit companies to TLPE, or any payment data migration.
- TLPE `/reversal` (same-day void). Refunds cover cancels.
- Posting refunds or reversals to Billeroo, until AltPayNet documents how.
- Showing Billeroo references to players.
- The `standalone` branch, which has no payments.

## Risks

- **IP whitelist.** TLPE refuses calls from an IP AltPayNet hasn't whitelisted, including
  developers' machines. Mitigation:
  - Test against the fake servers locally.
  - Send AltPayNet the server's public IP early.
  - `testConnection` reports a refusal as "not whitelisted?" rather than "wrong token".
- **Doc inconsistencies.** TLPE's docs disagree on signing `/sync` and `/refund`, and parts of
  Billeroo's field tables are only images. Mitigation:
  - `TLPE_SIGN_ALL` setting.
  - Billeroo fields kept in one mapping function.
  - Confirm both on AltPayNet's test host before going live.
- **Lost notifications.** Retries aren't documented. Mitigation: the return page and the minute
  job both `/sync` a pending checkout while its hold lasts.
- **Payment after the hold.** TLPE checkouts never expire, so a player can pay a dead checkout.
  Mitigation: the existing "paid but not kept" path refunds it automatically, and a resumed
  checkout always gets a new reference.
- **Refund support differs by method.** Some e-wallets may refuse partial refunds or need manual
  handling. Mitigation: a refused refund shows **Refund failed** with TLPE's message, so staff can
  handle it by hand.
- **Billeroo outage or wrong token.** Mitigation: queued posts, backoff, the failed count and
  **Post again** in Admin, and never blocking the booking.
- **`callback_url` must be https.** TLPE may refuse `http://` or LAN addresses. Local testing uses
  the fake server or a tunnel; staging and production already have https.
- **Credentials.** All three are secrets:
  - Never in git, chat, logs or the audit trail.
  - Stored encrypted and write-only, entered only in Admin.
  - Only `BILLEROO_TOKEN` may sit in the server's `.env`, for the default company.

## Open questions

These are for AltPayNet unless noted.

- [ ] 1. **Checkout API or Easy Payment Link?** Which should we use? Does EPL let the player choose
  the method on TLPE's page, and does it send a notification?
- [ ] 2. **Is Billeroo posting required for every TLPE payment, and when?** Right after `OK.00.00`,
  or after settlement? One post per transaction, or one per booking inside an order?
- [ ] 3. **What goes in `sku` and `serviceFee`?** Is it one SKU per merchant or per product
  (booking / Open Play / tournament)? Is the service fee ours, theirs, or 0?
- [ ] 4. **Is the Billeroo token per merchant (company) or one per integrator (DGSports)?** Is
  there a Billeroo **test** host?
- [ ] 5. **Is Billeroo idempotent?** What happens if the same `merchantReference` /
  `gatewayReference` is posted twice (needed for safe retries)?
- [ ] 6. **IP whitelisting:** which IPs, and how long does it take? How is the notification URL
  registered, and is it one URL per merchant?
- [ ] 7. **Billing address:** can the company's business address be sent as every player's
  billing address, or must it be the player's?
- [ ] 8. **Refunds:** which methods support full and partial refunds? Does a refund need to be
  posted or reversed in Billeroo?
- [ ] 9. **Notification retries:** how often and for how long? What reply does TLPE expect?
- [x] 10. **Signing:** must `/sync` and `/refund` be signed JWTs, or plain JSON? **Plain JSON** (2026-12-09: a signed `/sync` gets 422 `ER.02.30` "transaction_id is required"; plain answers the status). Keep `TLPE_SIGN_ALL=false`.
- [ ] 11. **Amount format:** a number with 2 decimals, or a string? What are the minimum and
  maximum amounts per method?
- [ ] 12. **Live credentials:** what does going live take (KYC, settlement account), and are they
  per company?
- [ ] 13. *(Ours)* **Who uses TLPE first?** Should TLPE be available to every company, or turned on
  per company from the back office?

## Revisions

- 2026-12-02: Created.
- 2026-12-02: Approved and built on branch `plan-012-tlpe-billeroo-payments` with the checkout API
  (the default until AltPayNet answers Open question 1). Changes from the first draft:
  - Billeroo posts every paid TLPE transaction, also one refunded because its booking couldn't keep
    it; `billAmount` is the whole transaction. `sku` / `serviceFee` are read when the post is sent.
  - The retry and the TLPE polling run in the existing minute job (`jobs/bookingMaintenance.js`),
    not a new `jobs/billerooPosts.js`. No staff alert email: Admin shows failed posts with
    **Post again**.
  - TLPE refunds aren't polled (TLPE has no refund status or webhook): accepted = Refunded, as for
    Xendit.
  - The CR-033 sandbox doesn't stand in for TLPE.
  - A TLPE checkout still "processing" (`OK.00.10`) makes Pay answer "still being processed".
  - The Billeroo token can also be removed alone (`DELETE /company-payments/billeroo`).
- 2026-12-02: First try with AltPayNet's test credentials: TLPE answered 401. TLPE's docs say a 401
  is "invalid authorization header, or IP not whitelisted" (403 = invalid token), so Admin's
  message now quotes TLPE's answer and names both causes (code `PAYMENT_CREDENTIALS_REFUSED`).
  The docs also say each option's `code` from `/options` is a randomly generated JWT: players now
  pick a stable key made from the method's name (`GCASH`, `CREDIT_DEBIT_CARD`) and each checkout
  fetches a fresh code from `/options`; Billeroo's `option` is that key. The raw token is sent as
  the `Authorization` header (no `Bearer`), as in TLPE's samples.
- 2026-12-09: First real TLPE test payments.
  - `/sync` must be plain JSON (Open question 10): with `TLPE_SIGN_ALL=true` every read was refused (422), so a paid VISA checkout stayed Pending until the setting was turned off; the minute job then confirmed it.
  - The test merchant's `/checkout` fails for GCash (500 `ER.01.00`) and InstaPay QR (`ER.03.00` "Error encountered in integration request") with any payload; Maya and VISA work. To raise with AltPayNet.
- 2026-12-03: Merged into `main` after PLAN-011 (branch `merge/plan-012-tlpe`).
  - **Conflicts:** six, each resolved by keeping both sides: PLAN-011's new imports and error codes, and BUG-048's `leaveTo` next to `paymentMethod` in the Book, Open Play and Event hooks.
  - **Fixed in the merge:**
    - CR-057's Pay-a-hold button (`web-app/src/hooks/usePayHold.js`) still called the pay API with a bare token. It now sends `{ manageToken }`.
    - When a TLPE hold's checkout has run out (the API answers `PAYMENT_METHOD`), the player goes to the booking's page to pick a method.
    - CR-054's key rotation (`utils/crypto/reencrypt.js`) now re-encrypts `tlpeAuthorizationEnc`, `tlpeSecretEnc` and `billerooTokenEnc` (test in `secret-rotation.test.js`).
  - **Checked, unchanged:** CR-060's readiness (`venuePaysOnline` counts a TLPE account) and BUG-042's one-unpaid-order rule (it reads booking holds, whatever the provider). Also BUG-046's log scrubbing (`/webhooks/tlpe/:token`), and the TLPE re-check and Billeroo posts, which now run inside CR-055's job runner.
  - **Migration:** `059_tlpe_billeroo.sql` keeps its name beside `main`'s `059_clear_old_game_codes.sql`. The runner tracks files by name and applies any it hasn't run. It touches `companies` and two new tables, none of which 060 or 061 change.
  - **Numbering:** the subscription-billing plan written the same day as PLAN-012 became PLAN-013.
- 2026-12-16: AltPayNet UAT run (sheet v1.4.4, results in `docs/uat/altpaynet/`): 16 of 16 run
  cases passed — options, checkout and sync for paid / pending / processing / rejected, full and
  partial refund, report, Billeroo post. The server IP is whitelisted (every call answered 200).
  Postbacks (TC_PN_14/15) are blocked until AltPayNet confirms the notification URL is registered;
  reversal, EPL and chargeback are out of scope. The run found BUG-056 (refund ID not saved),
  fixed. Checklist updated 2026-12-22.
- 2026-12-22: [CR-066](../../change-requests/CR-066-dgsports-collects-payments/request.md) (built on branch `cr/066-dgsports-collects-payments`): TLPE is now **DGSports' own** account, connected by a super admin in Back office → Settings → Online payment (`/api/v1/backoffice/payments`), not per company in Admin. AltPayNet registers **one** notification URL, DGSports' (`/webhooks/tlpe/<its key>`, shown there), not a company's (the UAT URL above was a company's: send AltPayNet the new one). Billeroo uses one token, SKU and service fee for the platform. A company's own TLPE keys from before stay only for refunds and late notifications of the money it took.
