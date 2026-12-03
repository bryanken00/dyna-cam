# PLAN-013 · Subscription billing for companies — Checklist

> Tick items as they land. Plan: [plan.md](plan.md)

## Before starting

- [ ] Open questions answered in plan.md (unit, billing day, VAT / BIR documents, trial, due and
      grace days, auto-suspend, existing companies, the convenience fee)
- [ ] DGSports' own Xendit account opened (test mode first), separate from the default company's
- [ ] Approved

## Phase A — Plans and subscriptions (no money yet)

### Database

- [ ] Migration (next free number): `billing_plans` (planId, name, unit, baseAmount, unitAmount,
      includedUnits, interval, currency, trialDays, status, dates)
- [ ] Same migration: `company_subscriptions` (subscriptionId, companyId, planId, nextPlanId,
      status, trialEndsAt, currentPeriodStart/End, billedUnits, discountPercent, dueDays,
      graceDays, graceUntil, billingEmail, cancelAt, dates); one live row per company (checked in
      code under a `FOR UPDATE` on the company)
- [ ] Same migration: `billing_events` (eventId, companyId, subscriptionId, billingInvoiceId NULL,
      type, data JSON, actor, dateCreated), append-only, indexed by (companyId, dateCreated)
- [ ] Same migration: `companies.suspendReason` ENUM('Manual','Billing') NULL; backfill `Manual`
      for companies already `Suspended`
- [ ] Same migration: backfill one subscription per existing company with the status the open
      question decided, on a seeded "Default" plan (no prices assumed: amounts 0 until a super
      admin sets them)

### API

- [ ] `utils/billingUnits.js`: `countUnits(db, companyId, unit)` → Active venues / Active courts of
      Active venues / enrolled, not-revoked devices
- [ ] `utils/billing.js`: `createSubscription(conn, …)`, `estimateNextStatement(db, companyId)`,
      `addBillingEvent(conn, …)`
- [ ] `utils/companies.js`: move the suspend / reactivate SQL into `suspendCompany(conn,
      { companyId, reason, actor })` / `reactivateCompany(…)`; the back-office buttons use them
      with `reason: 'Manual'`; `createCompany()` takes `planId` and creates the subscription in
      the same transaction
- [ ] `controllers/v1/backoffice/billing.controller.js`: plans CRUD (`GET|POST /billing/plans`,
      `GET|PATCH /billing/plans/:planId`; price fields refused once a subscription uses the plan;
      archive / restore; delete only if unused) behind `requirePlatformAdmin` +
      `requirePlatformPasswordChanged`; mounted in `routes/route.js`
- [ ] Company subscription routes: `GET|PUT /backoffice/companies/:companyId/subscription`,
      `POST …/extend-trial | comp | cancel | resume` (phase A: plan changes take effect next
      period); each writes a `billing_events` row and `companyAudit()`
- [ ] Validators in `validators/backoffice.validator.js` (amounts ≥ 0 with two decimals, unit and
      interval enums, trialDays 0–365, discountPercent 0–100)
- [ ] `scripts/seed-demo-data.js`: demo companies on `Comped`, one `Trialing`, one `PastDue`
      (after phase B); a couple of demo plans with placeholder amounts marked as demo
- [ ] Tests `backoffice-billing-plans.test.js`: create / edit / archive a plan; editing the price of
      an in-use plan → 409; Deleted plan → 404 and unchanged; staff and player tokens → 401
- [ ] Tests `backoffice-subscriptions.test.js`: onboarding with `planId` makes a `Trialing`
      subscription; extend trial, comp, cancel write events and audits; unknown or Deleted company
      → 404; unit counts ignore Deleted venues, courts and revoked boxes; the suspend button sets
      `suspendReason = 'Manual'`

### Frontend (back office)

- [ ] Services + React Query keys for plans and subscriptions (`services/api/backoffice/billing.js`,
      `requests/`)
- [ ] `front/src/pages/Backoffice/Plans`: list page (hooks.jsx + index.jsx) and Sheet form drawer;
      back-office menu entry
- [ ] `CompanyDetail`: Subscription card (plan, status, trial end / period, units now, estimate,
      actions, event timeline)
- [ ] Onboard form: plan picker; Companies list: subscription status column

## Phase B — Statements and payment

### Database

- [ ] Migration: `billing_invoices` (billingInvoiceId, invoiceNumber UNIQUE, companyId,
      subscriptionId, periodStart/End with UNIQUE (subscriptionId, periodStart, periodEnd),
      subtotal, vatAmount, total, currency, status, dueAt, paidAt, paidVia, xenditInvoiceId,
      xenditUrl, xenditExpiresAt, the reminder / email `…SentAt` claims, dates)
- [ ] Same migration: `billing_invoice_lines` (lineId, billingInvoiceId, kind, description,
      quantity, unitAmount, amount, dates)
- [ ] Same migration: the statement-number counter (column on `companies` or a one-row table, as
      decided while building)
- [ ] Same migration: `permissions` row `billing` (ADMIN, module only), granted `write` to every
      company's Owner role; `scripts/_owner-permissions.js` covers new companies

### API

- [ ] `.env.example` / `setup.sh`: `BILLING_ENABLED`, `BILLING_XENDIT_SECRET_KEY`,
      `BILLING_XENDIT_CALLBACK_TOKEN`, DGSports' statement details (name, address, TIN, VAT
      registered yes/no)
- [ ] `utils/billingPayments.js`: `billingAccount()`, `isBillingOn()`, `openCheckout(conn,
      statement)` (Xendit invoice `dgs-<invoiceNumber>`, long duration, return URL `/admin/billing`),
      `settleBillingInvoice(db, xenditInvoiceId)` (read back, prefix + amount check, lock
      subscription → statement `FOR UPDATE`, mark `Paid` once, `Paid` event)
- [ ] `utils/billing.js` `issueStatement(conn, subscription, period)`: lines (`Base`, `Units`,
      discount as `Credit`), VAT per the settings, counter `FOR UPDATE`, `InvoiceIssued` event
- [ ] `controllers/v1/webhooks/xendit-billing.controller.js` at `/api/v1/webhooks/xendit-billing`:
      token check → 401; read-back; 503 when Xendit can't be reached; `200 Ignored` for unknown IDs,
      other prefixes or a mismatched amount
- [ ] Back office: `GET /billing/invoices` (filters), `GET /billing/invoices/:billingInvoiceId`,
      `POST …/void | mark-paid | resend`, `POST /companies/:companyId/billing/issue-now`,
      `GET /billing/summary`; each write audited
- [ ] `controllers/v1/admin/billing.controller.js` behind `requireAuth` +
      `checkPermission("billing", null, "read"|"write")`: `GET /admin/billing`,
      `PATCH /admin/billing/contact`, `GET /admin/billing/invoices[/:billingInvoiceId]`,
      `POST /admin/billing/invoices/:billingInvoiceId/pay` (reuses a live checkout, re-makes an
      expired one, never a second statement); always `req.user.companyId`
- [ ] `utils/billingEmails.js` + templates: statement issued, payment received; claimed on their
      `…SentAt` column, sent after commit, never fail the request
- [ ] Tests `billing-webhook.test.js` (fake Xendit via `XENDIT_API_URL`): wrong or missing token →
      401 and nothing changes; body says paid but read-back says PENDING → stays Open; wrong amount
      or prefix → Ignored; a company's `booking-…` invoice ID → Ignored and no booking or statement
      changes; Xendit down → 503; the same event twice → paid once
- [ ] Tests `admin-billing.test.js`: company B's staff can't list, read or pay company A's
      statements (404); a Deleted statement → 404 and unchanged; without `billing` permission →
      403; Pay on an expired checkout makes one new Xendit invoice and expires the old one
- [ ] Tests `backoffice-billing-invoices.test.js`: issue-now numbers statements in sequence; a
      second issue for the same period → 409; void and mark-paid need a reason and are audited;
      VAT line only when VAT-registered

### Frontend

- [ ] Back office `front/src/pages/Backoffice/Billing`: statements list with Overdue / Open / Paid
      tabs, summary strip; statement detail with Void / Mark paid / Resend
- [ ] CompanyDetail: the company's statements under the Subscription card; Issue now
- [ ] Admin `/admin/billing` page (`<ProtectedRoute module="billing">`, sidebar entry): Your plan,
      How you pay, billing email, Statements with Pay and a printable statement view
- [ ] Admin returns from Xendit to `/admin/billing?checkout=done|failed` and shows "Checking your
      payment…" until the statement is Paid (read from the API, never the redirect)

## Phase C — Renewal and dunning

### API

- [ ] `jobs/billingMaintenance.js` with `scheduleJob(db, { name: "billingMaintenance", intervalMs:
      15 min })`, registered in `index.js`; no-op unless `isBillingOn()`; one transaction per
      company per step
- [ ] Step: end trials → `Active` + first statement (prorated to the month's end)
- [ ] Step: roll periods on the 1st (Manila) → apply `nextPlanId`, apply `cancelAt`, issue the
      period's statement (skip `Comped` / `Cancelled`)
- [ ] Step: reminders (3 days before due, due day, +3, +7), each claimed once
- [ ] Step: `Active` with an overdue `Open` statement → `PastDue` + event
- [ ] Step: past grace (`dueAt + graceDays` or `graceUntil`) → `suspendCompany(…, 'Billing')`,
      `Suspended` event, email; honour `BILLING_AUTO_SUSPEND=false` (list only)
- [ ] Step: reconcile Open statements with a Xendit invoice (at most hourly each) through
      `settleBillingInvoice()`
- [ ] `settleBillingInvoice()`: when no overdue statement is left and `suspendReason = 'Billing'`,
      `reactivateCompany()` in the same transaction + `Reactivated` event + email; never lifts a
      `Manual` suspension
- [ ] Back office: `POST …/subscription/extend-grace`; Reactivate on an unpaid billing suspension
      asks for a grace date
- [ ] Auth: a billing-suspended company's **Owner** signs in; `requireAuth` lets them reach only
      `/auth/*` and `/admin/billing/*` (403 `COMPANY_SUSPENDED` with `billingOnly: true` elsewhere);
      other staff still refused at sign-in
- [ ] `utils/billingEmails.js`: reminders, suspended, reactivated
- [ ] Tests `billing-maintenance.test.js` (clock moved per step): trial end issues one prorated
      statement; running the job twice issues nothing more; reminders sent once each; overdue →
      PastDue → Suspended on the right day; Comped never billed; two job runs at once → one
      statement (lock)
- [ ] Tests `billing-suspension.test.js`: billing suspension blocks staff sign-in and boxes as
      CR-056; the Owner reaches `/admin/billing/*` and gets 403 on every other Admin route; paying
      reactivates and restores staff sign-in; a Manual suspension stays after payment

### Frontend

- [ ] Admin layout: overdue banner for `billing` readers while `PastDue`
- [ ] Admin `<Auth>` guard: `billingOnly` → keep the Owner on `/admin/billing` with a notice
- [ ] Back office: Extend grace action; Overdue tab marks "suspends on <date>"; the suspend
      confirmation shows the company's paid future bookings count

## Phase D — Proration and plan changes

### API

- [ ] `utils/billingMath.js` (pure): `periodLines({ plan, units, discountPercent, events, period,
      vat })` → lines + totals in two-decimal fixed point; proration by Manila days
- [ ] Unit tests `billing-math.test.js`: months of 28 / 29 / 30 / 31 days; trial ending on the 1st,
      the 15th and the 31st; units added on the last day; upgrade mid-period; discount + VAT
      rounding; included units never negative
- [ ] Job step: nightly unit count → `UnitsChanged` when above `billedUnits`; next statement gets a
      `Proration` line
- [ ] Back office plan change: upgrade now (proration line next statement), downgrade sets
      `nextPlanId`; manual `Credit` / `Adjustment` lines with a reason (audited)
- [ ] `issueStatement()` uses `billingMath.js` for every statement (phases B–C lines produce the
      same totals; covered by a test)
- [ ] Tests: upgrade, downgrade and credit flows end to end in `backoffice-subscriptions.test.js`

### Frontend

- [ ] Back office Change plan dialog shows "now, prorated" vs "from <next period>"; Add credit /
      adjustment form
- [ ] Admin Billing: estimate shows pending proration lines

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] Migrations applied, or noted as pending for deploy
- [ ] Root `CLAUDE.md` and backend `auth-context.md`: the billing route families, `suspendReason`,
      DGSports' billing account, the billing-only Owner sign-in
- [ ] Xendit test mode: a statement paid with GCash and with bank transfer settles through the
      billing webhook; a stopped webhook is caught by the reconcile pass
- [ ] Tried in the browser: onboard a company on a plan → trial ends → statement → Owner pays in
      Admin → overdue → suspended → pays → reactivated
- [ ] PLAN-009's convenience-fee question closed with the decision made here
- [ ] Changelog entry added in `docs/changelog/unpublished/` (`ref: PLAN-013`), one per shipped phase
- [ ] `plan.md` status set to `Done`
