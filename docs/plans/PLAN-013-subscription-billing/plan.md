# PLAN-013 · Subscription billing for companies

> **Status:** Draft · **Created:** 2026-12-03 · **Owner:** bryanken00 · **Checklist:** [checklist.md](checklist.md)
> **Related:** [PLAN-011](../PLAN-011-system-review-fixes/plan.md) (Backlog #1) · [PLAN-008](../PLAN-008-multi-company-saas/plan.md) (companies, back office, each company's own Xendit) · [PLAN-009](../PLAN-009-player-app-pickleball/plan.md) (the convenience-fee question) · [CR-055](../../change-requests/CR-055-monitoring-and-job-safety/request.md) (job runner) · [CR-056](../../change-requests/CR-056-account-security-hardening/request.md) (what a suspended company's boxes do)

## Goal

DGSports bills each client company for using the platform. Super admins set up plans in the
back office and put each company on one. The platform sends a monthly invoice that the company
pays online into **DGSports' own** Xendit account. Reminders go out when it is late, and after a
grace period the company is suspended through the existing suspend flow. It is reactivated by
itself once it pays. The company's Owner sees their plan and invoices in Admin and pays from there.

## Context

- **Today the platform earns nothing from companies.** PLAN-008 onboarded companies with no plan
  or limits, and its Out of scope says so ("Subscription billing, plans or limits per company";
  "DGSports taking a fee from each payment (xenPlatform)").
- **Players' money goes into each company's own Xendit account** (PLAN-008 phase C). The keys are
  encrypted on `companies` (`xenditSecretKeyEnc`, `xenditCallbackTokenEnc`, `xenditMode`,
  `xenditWebhookKey`, see [044_companies.sql](../../../back/database/migrations/044_companies.sql)).
  [`utils/companyPayments.js`](../../../back/server/src/utils/companyPayments.js) resolves
  venue → company → account. The default company falls back to `XENDIT_SECRET_KEY` /
  `XENDIT_CALLBACK_TOKEN` in `back/.env`. DGSports has no account of its own in the code.
- **The Xendit client already does what billing needs.**
  [`lib/payments/xendit.js`](../../../back/server/src/lib/payments/xendit.js) takes the account on
  every call (`createInvoice`, `getInvoice`, `expireInvoice`, `checkCallbackToken`). It knows the
  built-in sandbox (`PAYMENT_SANDBOX`) and a fake server for tests (`XENDIT_API_URL`).
- **Webhooks are believed only after a read-back.**
  [`controllers/v1/webhooks/xendit.controller.js`](../../../back/server/src/controllers/v1/webhooks/xendit.controller.js)
  checks the company's `x-callback-token`, then `settleInvoice()` reads the invoice back with that
  company's key before changing anything. If Xendit can't be reached it answers 503 so Xendit
  retries.
- **Suspension exists:** back office → company → Suspend / Reactivate
  ([`controllers/v1/backoffice/companies.controller.js`](../../../back/server/src/controllers/v1/backoffice/companies.controller.js),
  `COMPANY_SUSPEND` / `COMPANY_REACTIVATE` audits). When a company is suspended:
  - its staff can't sign in, and their refresh tokens are revoked;
  - `requireAuth` answers 403 `COMPANY_SUSPENDED`;
  - its venues drop out of `/book` and take no online bookings;
  - CR-056: its boxes finish the game in progress, upload it, then take nothing new
    (`deviceAuth.middleware.js` `refuseIfSuspended`), and booking check-in refuses.
  - `companies.status` has no reason column, so a billing suspension can't be told apart from a
    manual one.
- **Jobs:** CR-055's [`utils/jobRunner.js`](../../../back/server/src/utils/jobRunner.js)
  (`scheduleJob`) runs each job once at a time across processes (MySQL `GET_LOCK`). It records
  each run in `job_runs` and alerts on failure. Every new job uses it.
- **Back-office audit:** `utils/platformAudit.js` (`companyAudit`) writes every back-office action
  to `platform_audit_trail` and mirrors company actions into the company's `audit_trail` as
  "DGSports".
- **The convenience fee is still open** in PLAN-009 ("Sports360 adds one on top of the venue's
  rate. Do we add a DGSports fee to player payments?").
- **Latest migration: `061_account_security.sql`.** CR-061 / CR-062 are being written alongside
  this plan and may take the next numbers. This plan's migrations take whatever numbers are free
  when it is built.

## Approach

### Words

- **Plan:** a price list that super admins keep in the back office: a base fee, plus a price per
  unit (venue, court or box), for a month or a year.
- **Subscription:** one company's live plan and where it is in its billing life (trial, active,
  past due, suspended, comped, cancelled).
- **Billing invoice:** what DGSports bills a company for one period. It is called a *billing
  statement* on screen, because it isn't a BIR invoice (see Open questions). Don't confuse it with
  the Xendit invoices players pay; those stay as they are.
- **Billing account:** DGSports' own Xendit account, set in `back/.env` and never stored on a
  company.

### Collecting the money: plain Xendit invoices, not Xendit Recurring

| | **Plain invoices** (`/v2/invoices`, as for bookings) — recommended | **Xendit Recurring** (plans + linked payment method) |
| --- | --- | --- |
| Amount | We work out each period's amount (units, proration, credits) and send it | A fixed amount per cycle; per-unit changes mean updating the plan or adding cycle items through the API |
| Payment methods | Every method on the hosted page: GCash, Maya, cards, bank transfer / virtual account, OTC | Only methods that can be tokenised: cards, direct debit, linked e-wallets. Bank transfer, which companies often prefer, isn't one |
| Code | Reuses `createInvoice` / `getInvoice` / `expireInvoice` and the read-back webhook pattern as they are | New customer, payment-method and plan objects, a different webhook family, and a stored payment method to manage |
| Failure handling | Our job owns reminders, grace and suspension | Xendit retries the charge, and we still need our own grace and suspension |
| Owner effort | Pays a link each month (from email or Admin) | Nothing, once a method is linked |

**Recommendation: plain invoices.** They fit per-unit prices and proration, take bank transfers,
and reuse code that is already tested. Auto-pay through Xendit Recurring can follow as its own CR
once there are paying companies asking for it (Out of scope). So in Admin, "payment method" means
"you pay each statement by link; any method Xendit offers". No card is stored.

### DGSports' own Xendit account

- New env vars `BILLING_XENDIT_SECRET_KEY` and `BILLING_XENDIT_CALLBACK_TOKEN` hold a **separate**
  Xendit account. It must not be the one in `XENDIT_SECRET_KEY`, which is the default company's
  player-payment fallback. A `billingAccount()` in `utils/billingPayments.js` returns
  `{ secretKey, callbackToken }` in the same shape `xendit.js` already takes. Billing is on only
  when both are set and `BILLING_ENABLED=true`.
- Why a separate account: Xendit sends an account's invoice webhooks to the one URL set in that
  account's dashboard, and billing money mustn't mix with a venue's takings. (To check in test
  mode: whether one account can send different invoices to different callback URLs. We don't rely
  on it.)
- `PAYMENT_SANDBOX` serves billing too in development (no keys). Tests use `XENDIT_API_URL`.
- The external ID of a billing invoice is `dgs-<invoiceNumber>`. It can't be mistaken for
  `booking-`, `order-`, `play-` or `team-`, and the billing webhook refuses any other prefix.

### Plans and prices (structure only, no prices here)

- A plan has: a name; a **unit** (`Venue`, `Court` or `Box`, picked per plan); a **base amount**;
  a **unit amount**; **included units** (units the base fee covers); an **interval** (`Month` or
  `Year`); the currency (`PHP`); **trial days**; and a status (`Active`, `Archived`, `Deleted`).
- A period's amount is `base + max(0, units − included) × unit amount`, then VAT (see Open
  questions).
- **Prices are fixed once a plan is in use.** To change a price, a super admin makes a new plan and
  moves companies onto it. An in-use plan can only be archived (no new subscribers). So an invoice
  never changes because someone edited a price.
- **Per-company deals:** a subscription may carry a `discountPercent` and a note, for a pilot or a
  contract. Comped companies have no invoices at all (below).
- **Units are counted from live data:**
  - Venue: the company's `Active` venues.
  - Court: `Active` courts of those venues.
  - Box: enrolled, not-revoked `devices` of those venues.

  The counting function is one pure-ish helper (`utils/billingUnits.js`) so the back office, Admin
  and the job agree.

### Billing cycle, proration and plan changes

- **Calendar months (or years), billed in advance.** Every company is billed on the 1st (Manila
  time). A trial that ends mid-month gets a first statement for the rest of that month, prorated
  by days.
- **Units added mid-period** are charged pro rata on the **next** statement as a `Proration` line
  (unit amount × days left ÷ days in period). The nightly unit count spots them and records a
  `UnitsChanged` event.
- **Units removed mid-period** take effect at the next period. There is no credit for the days
  left.
- **Plan changes** (super admins only, in the back office):
  - **Upgrade** (higher price per period): it applies now. The difference for the days left goes
    on the next statement as a `Proration` line.
  - **Downgrade**: it is scheduled for the next period (`nextPlanId`), so there are no credits.
  - A super admin can add a manual **Credit** or **Adjustment** line to the next statement, with a
    reason (audited).
- The proration maths lives in **`utils/billingMath.js`**, pure and unit-tested like
  `openPlayQueue.js` / `tournamentBrackets.js`. It takes a plan, unit counts, events and a period,
  and returns statement lines in centavos-safe decimals (the `money-two-decimals` rule).

### Trial, the subscription's life and dunning

```
Trialing ──trial ends──▶ Active ──statement unpaid past due──▶ PastDue ──grace ends──▶ Suspended
   │                       ▲                                     │                       │
   │                       └──────── paid ◀──────────────────────┴───────── paid ◀───────┘ (auto-reactivate)
   └── Comped (no statements) · Cancelled (end of period; super admin)
```

- **New company:** onboarding in the back office also creates its subscription on a plan the super
  admin picks, `Trialing` for the plan's trial days. No payment details are asked.
- **Statements:** each is issued on the period's first day, due on day *D* (`dueDays` on the
  subscription, default in Open questions). An email goes to the Owner and the billing contact
  with the amount and the Xendit pay link.
- **Reminders:** 3 days before due, on the due day, and 3 and 7 days after. Each is sent once,
  claimed on its own `…SentAt` column on the invoice, after commit, and never fails the job (as
  `bookingEmails.js` does).
- **PastDue:** once the due day passes unpaid, Admin shows a banner to billing users ("Your
  DGSports statement is overdue — pay by <date> to avoid suspension"). The back office lists the
  company under Overdue.
- **Suspension:** when the grace days end with a statement still unpaid, the job runs the same
  suspend as the back-office button (moved into a shared `utils/companies.js`
  `suspendCompany(conn, { companyId, reason })`). It sets the new `companies.suspendReason =
  'Billing'`, revokes staff tokens and writes `COMPANY_SUSPEND` to both audit trails, with the
  actor as the system. Everything CR-056 says about suspended boxes then applies unchanged.
- **Paying while suspended:** the statement email's Xendit link is a public hosted page and works
  without signing in. The company's **Owner** may also sign in while suspended **for billing**.
  Then `requireAuth` lets them reach only `/auth/*` and `/admin/billing/*`, and every other route
  answers 403 `COMPANY_SUSPENDED` as today. The Admin client sends them to the Billing page.
- **Reactivation:** when the billing webhook (or the job's reconcile pass) settles the last
  overdue statement of a company with `suspendReason = 'Billing'`, it reactivates the company in
  the same transaction (`COMPANY_REACTIVATE`, actor system) and emails the Owner. A **manual**
  suspension (`suspendReason = 'Manual'`) is never lifted by a payment. A super admin's Reactivate
  still works for either reason. Reactivating a billing suspension that is still unpaid asks for a
  grace extension date.
- **Cancel:** a super admin cancels at the period's end. The company is then suspended with
  reason `Manual` and gets no more statements. Data is kept (soft delete rules).
- **Comped:** used for demo companies, DGSports' own test company and partners. No statements, no
  dunning. The super admin can still see what it would cost (an estimate).

### Data (new migrations; names only, no SQL here)

All tables get business IDs (UUID `varchar(50)`), `dateCreated` / `dateUpdated` in Manila time, and
`status` with `Deleted` soft delete, except the event log, which is append-only. All schema
changes are migrations; `schema.sql` stays frozen.

| Table / column | What it holds |
| --- | --- |
| `billing_plans` | `planId`, `name`, `unit` (`Venue`/`Court`/`Box`), `baseAmount`, `unitAmount`, `includedUnits`, `interval` (`Month`/`Year`), `currency`, `trialDays`, `status` (`Active`/`Archived`/`Deleted`) |
| `company_subscriptions` | `subscriptionId`, `companyId` (one live row per company), `planId`, `nextPlanId`, `status` (`Trialing`/`Active`/`PastDue`/`Suspended`/`Comped`/`Cancelled`/`Deleted`), `trialEndsAt`, `currentPeriodStart` / `End`, `billedUnits`, `discountPercent`, `dueDays`, `graceDays`, `graceUntil` (a super admin's extension), `billingEmail`, `cancelAt` |
| `billing_invoices` | `billingInvoiceId`, `invoiceNumber` (sequential, unique, e.g. `DGS-2027-000123`), `companyId`, `subscriptionId`, `periodStart` / `End` (unique with the subscription, so a re-run never issues twice), `subtotal`, `vatAmount`, `total`, `currency`, `status` (`Open`/`Paid`/`Void`/`Deleted`), `dueAt`, `paidAt`, `paidVia` (`Xendit`/`Manual`), `xenditInvoiceId`, `xenditUrl`, `xenditExpiresAt`, `reminderBeforeSentAt`, `reminderDueSentAt`, `reminderLate1SentAt`, `reminderLate2SentAt`, `issuedEmailSentAt`, `paidEmailSentAt` |
| `billing_invoice_lines` | `lineId`, `billingInvoiceId`, `kind` (`Base`/`Units`/`Proration`/`Credit`/`Adjustment`/`Usage`), `description`, `quantity`, `unitAmount`, `amount` |
| `billing_events` | `eventId`, `companyId`, `subscriptionId`, `billingInvoiceId` (nullable), `type` (`TrialStarted`, `PlanChanged`, `UnitsChanged`, `InvoiceIssued`, `ReminderSent`, `Paid`, `MarkedPaid`, `Voided`, `PastDue`, `Suspended`, `Reactivated`, `GraceExtended`, `Comped`, `Cancelled`), `data` (JSON), `actor` (`system` or a `platformAdminId`), `dateCreated`. Append-only: the subscription's history and proration's input |
| `companies.suspendReason` | `Manual` / `Billing` / NULL. Set by the shared suspend, cleared on reactivation |
| `companies.billingInvoiceSeq` *(or a one-row counter table)* | the next `invoiceNumber`, taken `FOR UPDATE` in the issuing transaction |
| `permissions` row `billing` (ADMIN) | Admin → Billing. Every Owner gets it through `scripts/_owner-permissions.js` on `db:setup`; an Owner can grant it to a finance user |

The backfill puts every existing company on a subscription: `Comped` or `Trialing` per the Open
question on existing companies. `npm run db:data` puts the 15 demo companies on `Comped`, except
one `Trialing` and one `PastDue`, so the screens have something to show.

### API

All new routes follow the backend conventions: Zod validators, `res.sendSuccess`, business IDs.
Unknown, `Deleted` or other-company records answer 404.

- **Back office** (`requirePlatformAdmin` + `requirePlatformPasswordChanged`; every write goes to
  `platform_audit_trail`, and the company-facing ones are mirrored to the company's audit trail as
  DGSports):
  - `GET|POST /api/v1/backoffice/billing/plans`, `GET|PATCH /plans/:planId` (a price can't change
    once the plan is in use; archive / restore / delete only if unused)
  - `GET /api/v1/backoffice/companies/:companyId/subscription`: plan, status, units now, the next
    statement's estimate, events
  - `PUT /…/subscription`: change plan (upgrade now / downgrade next period), discount, due and
    grace days, billing email; `POST /…/subscription/extend-trial | extend-grace | comp | cancel |
    resume`
  - `GET /api/v1/backoffice/billing/invoices` (filters: company, status, overdue, period),
    `GET /invoices/:billingInvoiceId`
  - `POST /invoices/:billingInvoiceId/void` (with a reason) · `/mark-paid` (bank deposit outside
    Xendit; reference and reason required) · `/resend` · `POST /companies/:companyId/billing/issue-now`
    (an off-cycle statement, e.g. a setup fee as an `Adjustment`)
  - `GET /api/v1/backoffice/billing/summary`: companies per status, this month's billed and paid
    totals, overdue total
  - Onboarding (`POST /backoffice/companies`) also takes `planId`, which makes the subscription in
    the same transaction
- **Admin** (`requireAuth`, `checkPermission("billing", null, "read" | "write")`, always the
  caller's `req.user.companyId`):
  - `GET /api/v1/admin/billing`: plan name and prices, status, trial end, units now, the next
    statement's estimate, billing email
  - `PATCH /api/v1/admin/billing/contact` (write): the billing email
  - `GET /api/v1/admin/billing/invoices` and `/:billingInvoiceId`, with lines and a printable
    statement
  - `POST /api/v1/admin/billing/invoices/:billingInvoiceId/pay` (write): returns the Xendit link.
    If the stored checkout expired, it makes a fresh Xendit invoice for the same statement and
    expires the old one; it never makes a second statement
- **Webhook:** `POST /api/v1/webhooks/xendit-billing`, a route family of its own with no login,
  apart from the per-company `/webhooks/xendit/:webhookKey`. It works like this:
  1. `x-callback-token` must equal `BILLING_XENDIT_CALLBACK_TOKEN` (constant time, via
     `checkCallbackToken(header, billingAccount())`); otherwise 401 and nothing changes.
  2. The invoice is **read back** with the billing account's key. Only Xendit's answer counts,
     never the body or the checkout redirect.
  3. The external ID must be `dgs-<invoiceNumber>` of an `Open` statement, and the amount must
     equal its `total`. Any other answer is `200 Ignored` and is logged.
  4. `settleBillingInvoice()` (`utils/billingPayments.js`) locks the subscription, then the
     statement, `FOR UPDATE`. It marks the statement `Paid` once, adds a `Paid` event, moves the
     subscription back to `Active` and reactivates a billing-suspended company. The emails go out
     after commit.
  5. If Xendit can't be reached it answers 503 so Xendit retries, as today.

### Job: `jobs/billingMaintenance.js`

Registered with `scheduleJob(db, { name: "billingMaintenance", intervalMs: 15 min })`, so it runs
once at a time across processes and shows in `/health` through `job_runs`. It does nothing unless
`BILLING_ENABLED=true`. Each step is idempotent and runs in its own transaction per company, so
one bad company doesn't stop the rest:

1. **Count units** (once per Manila day). Record `UnitsChanged` when a company's count goes above
   the period's `billedUnits`.
2. **End trials:** `Trialing` past `trialEndsAt` → `Active`, and issue the first (prorated)
   statement.
3. **Roll periods:** on the 1st, apply scheduled downgrades and issue the period's statement
   (base + units + last period's proration and credits). This is skipped for `Comped` and
   `Cancelled`, and a cancellation is applied when it falls due.
4. **Reminders:** the four claimed reminder emails.
5. **Past due:** `Active` with an `Open` statement past `dueAt` → `PastDue` (event and banner).
6. **Suspend:** `PastDue` past `dueAt + graceDays` (or `graceUntil`) → `suspendCompany(…,
   'Billing')`, a `Suspended` event and an email.
7. **Reconcile:** read back every `Open` statement that has a Xendit invoice, at most hourly per
   statement, so a missed webhook still settles it. Expired checkouts are left alone; the next
   Pay makes a new one.

### Back office screens (`front/src/pages/Backoffice/…`)

- **Plans** (new, in the back-office menu): list (name, unit, prices, interval, trial, companies
  on it, status), a Sheet form drawer to add one, and archive.
- **Company page → Subscription card:** plan, status badge, trial end or period, units now, the
  next estimate. Actions: Change plan, Extend trial, Extend grace, Comp, Cancel. It also shows the
  company's statements (Pay link status, Void, Mark paid, Resend) and an event timeline.
- **Billing** (new): every statement across companies, with Overdue / Open / Paid tabs and a
  summary strip (counts per subscription status, billed / paid this month, overdue total).
- **Onboard a company:** a plan picker (default: the plan marked default, see Open questions).
- **Companies list:** a subscription status column.

### Admin screens (`front/src/pages/Admin/…`, `billing` permission)

- **Billing** page (`/admin/billing`, sidebar under Setup, visible with `billing` read):
  - **Your plan:** name, what it charges for, units now ("6 courts, 4 included"), trial days
    left, or the next statement's date and estimate.
  - **How you pay:** "Each statement has a pay link: GCash, Maya, card or bank transfer through
    Xendit". The billing email can be edited with write.
  - **Statements:** number, period, total, status, due date, **Pay** (write), and View (a
    printable statement with DGSports' details, lines and VAT).
  - Plan changes say "Contact DGSports to change your plan". Owners don't change plans themselves
    in this plan.
- **Overdue banner** in the Admin layout for users with `billing` read, while `PastDue`.
- **Billing-suspended Owner:** after sign-in, sent to `/admin/billing` with a notice. Every other
  page is closed.

### Phases (each shippable on its own)

- **A · Plans and subscriptions (no money yet).** Migrations for plans, subscriptions, events and
  `suspendReason`. The back-office Plans page and the company Subscription card. Onboarding with a
  plan. The backfill and demo data, with `BILLING_ENABLED` off. Super admins can set up every
  company's plan and see estimates.
- **B · Statements and payment.** Migrations for statements and lines. DGSports' billing account,
  "Issue now" and statement emails, the billing webhook with read-back, Mark paid and Void. The
  Admin → Billing page with Pay, and the `billing` permission. Statements are issued by hand in
  the back office until phase C.
- **C · Renewal and dunning.** `jobs/billingMaintenance.js` covers trial end, period roll,
  reminders, past due, suspension with `suspendReason`, auto-reactivation and the reconcile pass.
  It adds the overdue banner and the billing-only sign-in for a suspended Owner. This is when
  `BILLING_ENABLED=true` goes live.
- **D · Proration and plan changes.** The nightly unit count, `Proration` / `Credit` /
  `Adjustment` lines, upgrade now and downgrade next period, and `utils/billingMath.js` with full
  unit tests. Until D, units are counted on the period's first day only, and plan changes take
  effect next period.

### Alternatives considered

- **Xendit Recurring / Subscriptions:** see the table above. It doesn't take bank transfers, the
  amounts are fixed while ours change with units, and there's more to build. It is kept for a
  later auto-pay CR.
- **Take DGSports' cut from player payments (xenPlatform split):** that would rebuild PLAN-008
  phase C. Companies would have to become Xendit sub-accounts, and it doesn't cover a company
  with few online bookings. A per-booking fee can instead go on the monthly statement as a
  `Usage` line later (see the convenience-fee question).
- **A separate billing service** (Stripe Billing, Chargebee): it does dunning and proration for
  us, but PHP methods like GCash and Maya, BIR rules and the read-back pattern fit Xendit, which
  is already integrated.
- **Store DGSports' keys in the back office** (encrypted, like a company's): it's more to build
  and a more valuable target. Env vars match SendGrid and Google, which are also DGSports-wide.
- **Billing on each company's anniversary instead of the 1st:** no first-month proration, but
  statements spread over the month, and accounting and month-end reports are harder. The
  calendar month is recommended, and this is an open question.
- **A new "Restricted" company status before suspension:** it is gentler, but it adds a second
  meaning of "partly working" across every route. The grace period plus reminders plus the
  existing suspend is simpler. See the open question on players' future bookings.

## Affected areas

| Area | Files / tables | Change |
| --- | --- | --- |
| Database | new migrations (next free numbers after 061) | `billing_plans`, `company_subscriptions`, `billing_invoices`, `billing_invoice_lines`, `billing_events`; `companies.suspendReason` and an invoice-number counter; the `billing` permission; backfill of a subscription per company |
| API: payments | `lib/payments/xendit.js` (no change to the calls), new `utils/billingPayments.js` | `billingAccount()` from `BILLING_XENDIT_*`; create / read / expire statement checkouts; `settleBillingInvoice()` |
| API: billing logic | new `utils/billingMath.js` (pure), `utils/billingUnits.js`, `utils/billing.js` | amounts, proration, unit counts, issuing statements, status moves, events |
| API: companies | `utils/companies.js`, `controllers/v1/backoffice/companies.controller.js` | shared `suspendCompany()` / `reactivateCompany()` with a reason; onboarding takes `planId`; the suspend button sets `Manual` |
| API: auth | `routes/route.js` `requireAuth`, `controllers/v1/auth/auth.controller.js`, `middlewares/passport.jwt.config.js` | a billing-suspended company's Owner may sign in and reach only `/auth/*` and `/admin/billing/*` |
| API: back office | new `controllers/v1/backoffice/billing.controller.js`, `validators/backoffice.validator.js` | plans, subscriptions, statements, summary |
| API: Admin | new `controllers/v1/admin/billing.controller.js`, `validators/billing.validator.js` | plan view, statements, Pay, billing email |
| API: webhook | new `controllers/v1/webhooks/xendit-billing.controller.js`, `routes/route.js` | DGSports-level webhook, token check and read-back |
| Jobs | new `jobs/billingMaintenance.js`, registered in `index.js` with `scheduleJob` | renewal, dunning, suspension, reconcile |
| Emails | `lib/mailer/templates.js`, new `utils/billingEmails.js` | statement issued, reminders, paid, suspended, reactivated: claimed once, after commit |
| Scripts | `seed-demo-data.js`, `_owner-permissions.js`, `.env.example`, `setup.sh` | demo subscriptions; `billing` for every Owner; `BILLING_ENABLED`, `BILLING_XENDIT_SECRET_KEY`, `BILLING_XENDIT_CALLBACK_TOKEN`, DGSports' statement details (name, address, TIN) |
| UI: back office | `front/src/pages/Backoffice/Plans`, `…/Billing`, `…/CompanyDetail`, `…/Companies`, services + queries | Plans, Billing, Subscription card, onboarding plan picker, status column |
| UI: Admin | `front/src/pages/Admin/…/Billing`, the Admin layout, `<Auth>` guard, sidebar | Billing page, overdue banner, billing-only mode while suspended |
| Permissions | `billing` (ADMIN, module only) | read: see plan and statements; write: Pay and billing email |
| Docs | root `CLAUDE.md`, backend `auth-context.md` | the billing route families, `suspendReason`, the billing account |
| App / edge / web-app | — | no change. Boxes already handle `COMPANY_SUSPENDED` (CR-056) |

## Out of scope

- Auto-pay with a saved card or direct debit (Xendit Recurring). That is a later CR.
- Owners changing their own plan or cancelling in Admin.
- Usage limits enforced by plan (e.g. "Starter: up to 4 courts"). Plans price units; they don't
  cap them.
- Issuing BIR-registered sales invoices or official receipts from the platform (see Open
  questions).
- A DGSports fee on player payments, collected at checkout or split through xenPlatform.
- Refunds of company statements through Xendit. A mistaken payment is credited on the next
  statement or refunded by hand.
- Multi-currency.

## Risks

- **A company gets suspended by mistake** (a missed webhook, a bank transfer not yet recorded):
  - the reconcile pass reads Open statements back from Xendit;
  - four reminders go out before suspension;
  - super admins see the Overdue list and can extend grace;
  - suspension runs only when billing is enabled;
  - a payment lifts a billing suspension automatically.
- **A forged "paid" webhook:** it is believed only after reading the invoice back with DGSports'
  key, with the external ID and amount matched. The callback token is compared in constant time.
- **Billing and player payments mixed up:** a separate account, env vars, webhook URL, external-ID
  prefix and tables. `utils/companyPayments.js` never returns the billing account, and the billing
  code never reads company keys. A test sends a company's booking invoice ID to the billing
  webhook and expects nothing to change.
- **A statement issued twice** (job overlap, a retry): the job runner's lock, a unique
  (`subscriptionId`, `periodStart`, `periodEnd`) key, and the counter taken `FOR UPDATE`.
- **Players hurt by a company's suspension:** players with paid future bookings can't check in
  (CR-056). The reminder emails say so. The back office's suspend confirmation shows the number of
  paid future bookings. See the open question.
- **The billing-only sign-in widens a suspended company's access:** it is limited to the Owner, to
  `suspendReason = 'Billing'`, and to `/auth/*` and `/admin/billing/*`. Tests prove every other
  Admin route still answers 403.
- **Wrong money from rounding:** `billingMath.js` works in two-decimal fixed point (the
  `money-two-decimals` test pattern), with unit tests for proration at month edges (28, 29, 30
  and 31 days, a trial ending on the 1st or the 31st).
- **Xendit invoice expiry:** checkouts are made with a long duration and re-made on Pay if
  expired. The statement itself never expires.
- **Tax and receipts done wrong:** amounts and VAT are stored per statement, so a later change of
  rate never rewrites history. The legal documents are confirmed with DGSports' accountant before
  phase B goes live.

## Open questions

Business decisions. Each has a recommended default, and none of them blocks phase A.

- [ ] **Price model: what is the unit?** *Recommended: per court* (base fee + per active court,
      some courts included). Courts track a venue's size and revenue, and boxes follow courts.
      The data model supports venue or box plans too, so a super admin can make one.
- [ ] **Prices:** not in this plan. *Recommended: start with 2–3 plans*, for example a small
      venue, a multi-venue company and a custom one with a discount. The super admins set the
      amounts in the back office.
- [ ] **Monthly only, or yearly too?** *Recommended: monthly at launch.* The data supports `Year`
      for a later prepaid discount.
- [ ] **Billing day:** calendar month on the 1st, or each company's anniversary? *Recommended: the
      1st*, with the first month prorated.
- [ ] **Currency, VAT and BIR documents:** *Recommended:*
      - PHP only;
      - prices shown **VAT-exclusive**, with 12% VAT as its own line if DGSports is VAT-registered
        (the rate is stored per statement);
      - the platform's document is a **billing statement**, and DGSports' accounting issues the
        BIR sales invoice / official receipt from its registered system;
      - DGSports' name, address and TIN come from env or back-office settings.

      Corporate clients that withhold 2% EWT (Form 2307) pay the full statement online in phase
      B, and a short payment is recorded with Mark paid plus a note. To confirm with the
      accountant.
- [ ] **Trial length:** *Recommended: 30 days*, no payment details asked, set per plan
      (`trialDays`) and extendable per company.
- [ ] **Due date and grace:** *Recommended: due 7 days after issue, 14 days' grace after the due
      date* (suspension on day 21). Reminders go out 3 days before due, on the due day, and 3 and
      7 days after.
- [ ] **Suspend automatically or by hand?** *Recommended: automatically* at grace end once
      `BILLING_ENABLED` is on, with super admins able to extend grace beforehand. A setting
      `BILLING_AUTO_SUSPEND=false` turns the step into an "Overdue: ready to suspend" list for the
      first months, if the owner prefers.
- [ ] **Players' paid future bookings when a company is suspended:** today they can't check in
      (CR-056). *Recommended: keep CR-056 as is* (one meaning of suspended). The reminders warn the
      Owner, and the suspend confirmation shows the count. The alternative is letting paid
      bookings still check in during a billing suspension, which would reopen CR-056's decision.
- [ ] **Who in a company sees Billing?** *Recommended: the `billing` permission*, held by the Owner
      and grantable to a finance user. Only the Owner may sign in while billing-suspended.
- [ ] **The convenience fee (PLAN-009):** *Recommended: no fee on player payments for now.* The
      subscription is DGSports' revenue. If a fee is wanted later, bill it to the company as a
      monthly `Usage` line (per online booking or a % of online takings, from `payments`) rather
      than adding it at checkout or splitting payments through xenPlatform. This closes PLAN-009's
      question as "not at checkout".
- [ ] **Existing companies:** *Recommended:*
      - the 15 demo companies from `npm run db:data`: `Comped`;
      - any real production company: `Trialing` from the day billing goes live, for the plan's
        trial days, with no back-billing;
      - DGSports' own test company: `Comped`.
- [ ] **Downgrades and removed units mid-period:** *Recommended: no credits*, effective next
      period. Upgrades and added units are prorated on the next statement.
- [ ] **One Xendit account for DGSports:** *Recommended: a new account*, separate from whichever
      account `XENDIT_SECRET_KEY` holds for the default company.

## Revisions

- 2026-12-03: Created (PLAN-011 Backlog #1).
- 2026-12-03: Renumbered from PLAN-012, which [TLPE online payments and Billeroo](../PLAN-012-tlpe-billeroo-payments/plan.md) (built 2026-12-02 on its own branch) already had. Companies can now take payments through TLPE as well as Xendit. Check whether subscription charges should also go through a company's chosen provider, or always through DGSports' own Xendit.
- 2026-12-22: [CR-066](../../change-requests/CR-066-dgsports-collects-payments/request.md): players' money no longer goes into each company's own account. It all goes into **DGSports' collection account** (Xendit or TLPE, set in Back office → Settings; `XENDIT_SECRET_KEY` now stands in for that account, not for the default company's). Subscription billing must still use a separate DGSports billing account (§ DGSports' own Xendit account). Since DGSports now holds companies' takings, consider netting the subscription fee off the monthly payout ([PLAN-015](../PLAN-015-company-payouts/plan.md) phase B) instead of invoicing it.
