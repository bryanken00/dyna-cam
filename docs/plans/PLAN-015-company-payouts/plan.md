# PLAN-015 · DGSports collects payments and tracks payouts to companies

> **Status:** Done · **Created:** 2026-12-22 · **Owner:** bryanken00 · **Checklist:** [checklist.md](checklist.md)
> **Related:** [CR-066](../../change-requests/CR-066-dgsports-collects-payments/request.md) (phase A builds it), [PLAN-008](../PLAN-008-multi-company-saas/plan.md) (back office, company payments), [PLAN-012](../PLAN-012-tlpe-billeroo-payments/plan.md) (TLPE / Billeroo), [PLAN-013](../PLAN-013-subscription-billing/plan.md) (DGSports billing companies: the other direction)

## Goal

Players at every company's venues pay into DGSports' own account (CR-066). Each month, super
admins see how much DGSports owes each company: what was collected, minus refunds, minus DGSports'
commission. They record each transfer with **Paid**, which can be less than the full amount, until
the month is fully paid.

## Context

- Today each company takes payments into its own Xendit or TLPE account, set up in Admin →
  Payments → Online payment
  ([company-payments.controller.js](../../../back/server/src/controllers/v1/admin/company-payments.controller.js),
  [companyPayments.js](../../../back/server/src/utils/companyPayments.js)). CR-066 moves that setup
  to the back office and makes one DGSports account take every company's payments.
- Once DGSports holds the money, it has to pay each company its share. The transfer happens
  outside the system (bank, GCash…), but nothing records what is owed or what has been sent.
- Every online payment is a `payments` row: `method = 'ONLINE'`, `amount`, `paidAt`,
  `status` `Paid` / `Refunded`, `refundedAt`, `venueId` → `venues.companyId`. Refunds are always a
  whole payment row (TLPE partial refunds are one booking of an order, which is its own row:
  [bookingPayments.js `sendRefunds`](../../../back/server/src/utils/bookingPayments.js)).
- The back office has Companies, Super admins, Activity and Settings
  ([routes/route.js](../../../back/server/src/routes/route.js) under `requirePlatformAdmin`;
  [BackofficeLayout.jsx](../../../front/src/components/layout/BackofficeLayout.jsx)). Every action
  is audited with `recordPlatformAudit` / `companyAudit`
  ([platformAudit.js](../../../back/server/src/utils/platformAudit.js)).

Decisions (bryanken00, 2026-12-22): one DGSports account; refunds of older company-account
payments through the company's saved keys; every Active company takes online payment; one
Billeroo SKU and fee; DGSports' share is a **commission % per company**; payouts are a
**statement per company per calendar month**, with partial payments recorded against it.

## Approach

### Phase A: DGSports' account (CR-066)

Built exactly as [CR-066's checklist](../../change-requests/CR-066-dgsports-collects-payments/checklist.md)
lists it; this plan doesn't repeat it. The part phase B relies on is the migration:
`payments.paidTo` (`'Platform'` / `'Company'`), so only money DGSports actually collected counts
toward a payout.

### Phase B: payouts

**Data: migration 065** (064 is CR-066's), additive:

- `companies.commissionPercent DECIMAL(5,2) NOT NULL DEFAULT 0.00`: DGSports' share, 0–100, set
  per company in the back office.
- `payout_statements`: one per company per month.
  - `payoutStatementId` (UUID), `statementCode` (`PO-YYYYMM-XXXX`, unique), `companyId` FK
  - `periodStart` / `periodEnd` DATE (the month, Manila); `UNIQUE(companyId, periodStart)`
  - `grossAmount`, `refundAmount`, `commissionPercent` (copied when made), `commissionAmount`,
    `carriedAmount` (an earlier month's negative balance), `netDue`, `paidAmount`, all
    DECIMAL(12,2)
  - `status ENUM('Unpaid','PartlyPaid','Paid','NothingDue','Deleted')`, `madeAt`
  - `dateCreated` / `dateUpdated`
- `payments.payoutStatementId` / `payments.payoutRefundStatementId` (built, see Revisions): the
  statement that counted the payment as collected, and the one that counted its refund.
- `payout_payments`: each transfer recorded with Paid.
  - `payoutPaymentId` (UUID), `payoutStatementId` FK, `amount` DECIMAL(12,2) > 0, `paidOn` DATE
  - `method` VARCHAR(40) (bank transfer, GCash…), `reference` VARCHAR(100), `note` VARCHAR(255)
  - `recordedBy` (platform admin ID), `status ENUM('Active','Deleted')`, `removedBy`,
    `removeReason`, `dateCreated` / `dateUpdated`

**The amounts** (`utils/payouts.js`, a pure function plus a writer; worked in centavos):

- `gross` = the sum of `payments.amount` with `method = 'ONLINE'`, `paidTo = 'Platform'`, at the
  company's venues, that the statement claims: every one not yet on a statement with `paidAt`
  before the month ends. This counts refunded payments too: they were collected. A payment that
  settles after its own month's statement was made is claimed by the next one.
- `refunds` = the same payments, `status = 'Refunded'`, not yet on a statement, with `refundedAt`
  before the month ends. A refund in January of a December payment counts in January, so a paid
  statement never changes.
- `commission` = round((gross − refunds) × commissionPercent / 100, 2). A refund gives the
  commission back.
- `netDue` = gross − refunds − commission + carried. If it's below 0, the statement is
  `NothingDue` and its amount is carried into the next month's statement (`carriedAmount`).
- `balance` = netDue − `paidAmount`. Status: `Unpaid` (nothing paid), `PartlyPaid`
  (0 < paid < netDue) or `Paid` (paid = netDue).

**Making statements:** the existing minute job runner (CR-055) gets a `payoutStatements` job.
From the 2nd of a month (Manila), it makes last month's statement for every company that had
platform payments, refunds or a carried balance. The day's delay lets late payment webhooks
settle first. Making a statement is idempotent (`UNIQUE(companyId, periodStart)`).
**Recalculate** redoes a statement's amounts while nothing is paid on it. Super admins can also
run **Make statements now** for last month.

**API:** `/api/v1/backoffice/payouts` behind `requirePlatformAdmin` +
`requirePlatformPasswordChanged`:

- `GET /`: statements, filterable by `month`, `companyId`, `status`, with totals (net due, paid,
  balance)
- `GET /:id`: one statement, with its payments (the lines making up gross and refunds: date,
  venue, what it was for, amount, refunded) and its payouts
- `GET /:id/lines.csv`: the lines as CSV (`utils/csv.js`, moved out of the audit trail
  controller)
- `POST /:id/payments`: **Paid**, `{ amount, paidOn, method, reference?, note? }`. It locks the
  statement `FOR UPDATE`, refuses an amount above the balance (409 `PAYOUT_OVERPAID`), adds to
  `paidAmount` and sets the status.
- `DELETE /:id/payments/:paymentId`: remove a payout recorded by mistake, `{ reason }`. A soft
  delete; `paidAmount` and the status are recalculated.
- `POST /:id/recalculate`: only while `paidAmount = 0`
- `POST /make`: last month's statements now
- `PATCH /backoffice/companies/:id` also takes `commissionPercent`. Changing it affects the
  statements made after the change, not those already made.
- Audit: `PAYOUT_PAYMENT_RECORD`, `PAYOUT_PAYMENT_REMOVE`, `PAYOUT_RECALCULATE`, `PAYOUT_MAKE`
  through `recordPlatformAudit`, and `companyAudit` for the company's own record.
  `COMPANY_UPDATE` carries the commission change.
- A Deleted statement or payout, or an unknown ID, returns 404.

**UI (back office):**

- Sidebar: **Payouts**, between Companies and Super admins.
- `/backoffice/payouts`: a list with a month picker, company and status filters, and stat cards
  (Net due · Paid · Balance for the month). Each row shows company, month, net due, paid, balance,
  status and a **Paid** button (hidden when `Paid` / `NothingDue`).
- `/backoffice/payouts/:id`: a statement page. It has the amount breakdown (gross, refunds,
  commission at x%, carried, net due, paid, balance), the payouts history (date, amount, method,
  reference, who, with Remove), the lines table with CSV, and Paid / Recalculate.
- The **Paid** dialog: amount (defaults to the balance, editable, so it can be less), date paid
  (today), method, reference, note. After saving, the status shows **Partly paid** or **Paid**.
- Companies form drawer: a **Commission %** field.

### Alternatives considered

- **A running balance, no periods:** simpler, but a transfer can't be tied to the bookings it
  covers, and companies reconcile by month. The user chose a statement per month.
- **Taking gateway fees off too:** Xendit and TLPE fees aren't stored per payment today. This can
  be added later as another deduction column.
- **Counting refunds against the month of the original payment:** that would change statements
  already paid. Counting them in the month they happen keeps paid statements fixed.

## Affected areas

| Area | Files / tables | Change |
| --- | --- | --- |
| Database | `back/database/migrations/064_*` (CR-066), `065_company_payouts.sql` | `payments.paidTo`; `companies.commissionPercent`, `payout_statements`, `payout_payments` |
| API | `back/server/src/utils/payouts.js`, `controllers/v1/backoffice/payouts.controller.js`, `validators/backoffice.validator.js`, `jobs/` (CR-055 runner), `routes/route.js`, `controllers/v1/backoffice/companies.controller.js`, `utils/platformAudit.js`, `utils/csv.js` | New module and job; commission on companies; new audit actions |
| UI | `front/src/pages/Backoffice/Payouts/`, `Backoffice/PayoutDetail/`, `Backoffice/Companies/components/CompanyFormDrawer.jsx`, `components/layout/BackofficeLayout.jsx`, `services/{api,requests}/backoffice/payouts.js`, routes | New pages, Paid dialog, commission field, sidebar |
| Permissions | Back office: every active super admin (no roles there) | none new |
| Tests | `back/tests/payouts.test.js` (new) | see checklist |

## Out of scope

- Sending the money: no bank or GCash payouts from the app, and no Xendit disbursements.
- Gateway fees as a deduction (see Alternatives).
- Companies seeing their statements in Admin (Open question 2).
- Invoices or BIR documents for the commission (PLAN-013's territory).
- Statements for payments made into a company's own account before CR-066 (that money is already
  the company's).

## Risks

- **A late webhook settles a payment dated last month after its statement was made:** making
  statements waits until the 2nd; the next statement claims it automatically, and the statement
  page says how many came in late ("1 payment dated December came in after this statement was
  made: ₱x"). Recalculate adds it to this one instead while nothing is paid.
- **Rounding:** work in centavos and round the commission once per statement, never per line.
- **Two super admins press Paid at once:** the statement row is locked `FOR UPDATE`, and the
  balance check runs inside the lock.
- **The commission changes mid-month:** each statement copies the percentage when it's made. The
  change applies to the next statement made, and the form says so.

## Open questions

- [x] 1. Is the commission taken on collected **minus refunds** (default), or on everything
  collected? — Default taken: minus refunds (a refund gives the commission back).
- [x] 2. Should a company's Owner see their own statements and payouts, read-only, in Admin →
  Payments (default: no, a later CR)? — Default taken: no; a later CR. Each payout is already in
  the company's Admin → Audit trail as DGSports.
- [x] 3. Is the 2nd of the month at 02:00 Manila right for making statements (default: yes)? —
  Default taken.
- [x] 4. A payment dated in an already-paid month that arrives late: add it to the next
  statement automatically as a "late from <month>" line (default: yes, if cheap during the
  build), or only flag it? — Yes, automatically: statements claim their lines (Revisions,
  2026-12-22), so it lands on the next statement; the statement page also says how many came in
  late.

## Revisions

- 2026-12-22: Created, with phase A = CR-066's build and phase B = payouts (asked by bryanken00).
  Decisions recorded under Context.
- 2026-12-22: Phase A (CR-066) built on branch `cr/066-dgsports-collects-payments`: API, back-office
  Settings → Online payment, Admin's read-only line, tests, docs. Left: migration 064 on each server,
  trying it in the app, sign-off. Phase B not started.
- 2026-12-22: Phase B built on branch `plan/015-company-payouts` (from the CR-066 branch). Changed
  from the approach above: statements **claim** their lines (`payments.payoutStatementId` /
  `payoutRefundStatementId`, migration 065) instead of picking payments by date, so a late payment
  lands on the next statement on its own (Open question 4) and a payment is never counted twice;
  Recalculate is also refused once a later statement exists (it would take that one's lines). The
  commission can be set when onboarding a company, not only when editing it. Open questions 1–3 took
  their defaults. Not done yet: trying it in the browser, migrations 064–065 on each server.
- 2026-12-22: Both phases tried in the browser on the dev server and signed off by bryanken00. Done; migrations 064–065 still to run on each other server at deploy.
