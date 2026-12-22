# PLAN-015 · DGSports collects payments and tracks payouts to companies — Checklist

> Tick items as they land. Plan: [plan.md](plan.md)

## Phase A: DGSports' account (CR-066)

- [x] Every item in [CR-066's checklist](../../change-requests/CR-066-dgsports-collects-payments/checklist.md)
      done, including migration 064 with `payments.paidTo`

## Phase B: payouts

### Backend

- [x] Load `backend-conventions` (schema, db-patterns, validators, testing)
- [x] Migration `065_company_payouts.sql`:
  - `companies.commissionPercent DECIMAL(5,2) NOT NULL DEFAULT 0.00`
  - `payout_statements` and `payout_payments` as in plan.md, with business IDs, FKs,
    `UNIQUE(companyId, periodStart)` and `status` including `Deleted`
  - built: `payments.payoutStatementId` / `payoutRefundStatementId`, the lines each statement claims
- [x] `utils/payouts.js`:
  - `statementAmounts()` (pure, centavos)
  - `makeStatement(conn, companyId, month)` (idempotent, carries a negative balance)
  - `recordPayout()` (statement `FOR UPDATE`, balance check)
  - `removePayout()`, `recalculate()` (built as `recalculateStatement()`), plus `claimStatement()`
    and `settlePaid()` on a plain connection, which the demo seed uses
- [x] `utils/csv.js`: `csvCell` / `toCsv` moved from `audit-trail.controller.js` (shared with
      CR-061 if that lands first)
- [x] `payoutStatements` job in the CR-055 job runner: from the 2nd at 02:00 Manila, last month for
      every company with platform payments, refunds or a carried balance
- [x] Validators in `validators/backoffice.validator.js`:
  - `payoutListQuerySchema` (`month` YYYY-MM, `companyId`, `status` via `queryEnum`)
  - `recordPayoutSchema` (amount > 0 with 2 decimals, `paidOn` date, `method` required,
    `reference` / `note` optional)
  - `removePayoutSchema` (`reason` required)
  - `commissionPercent` 0–100 on the company update schema
- [x] `controllers/v1/backoffice/payouts.controller.js`: `GET /`, `GET /:id`, `GET /:id/lines.csv`,
      `POST /:id/payments`, `DELETE /:id/payments/:paymentId`, `POST /:id/recalculate`,
      `POST /make`
- [x] Mounted in `routes/route.js` at `/v1/backoffice/payouts` with `requirePlatformAdmin` and
      `requirePlatformPasswordChanged`
- [x] `companies.controller.js` PATCH saves `commissionPercent` and returns it in the company view
- [x] `utils/platformAudit.js`: `PAYOUT_PAYMENT_RECORD`, `PAYOUT_PAYMENT_REMOVE`,
      `PAYOUT_RECALCULATE`, `PAYOUT_MAKE` added to `PLATFORM_ACTIONS`, and written with
      `companyAudit`
- [x] Late-payment check on `GET /:id` (`lateArrivals`); the next statement claims them automatically
- [x] `scripts/seed-demo-data.js`: a commission on a few demo companies, and a month of statements
      in each status (Unpaid, PartlyPaid, Paid, NothingDue) — run on a throwaway database
      2026-12-22: 5 statements, one per status

### Tests (`back/tests/payouts.test.js`)

- [x] `statementAmounts`: gross, refunds counted in the month they happen, commission on net,
      rounding, a negative net → NothingDue and carried into the next month
- [x] Only `ONLINE` + `paidTo = 'Platform'` payments of that company's venues count; another
      company's payments and `'Company'` ones don't
- [x] The job makes each company's statement once (run twice → one row)
- [x] Paid less than the balance → `PartlyPaid`; then the rest → `Paid`; more than the balance →
      409 `PAYOUT_OVERPAID`
- [x] Two Paid requests at the same time never pay more than net due
- [x] Remove a payout → `paidAmount` and status go back; the payout row is `Deleted`, not gone
- [x] Recalculate refused once anything is paid
- [x] A company admin's token or a player's token → 401 on `/backoffice/payouts`
- [x] A Deleted statement or payout, or an unknown ID → 404, unchanged
- [x] Commission saved on a company; a statement made before the change keeps its old percentage

### Frontend

- [x] Load `frontend-conventions`
- [x] `services/api/backoffice/payouts.js` + `services/requests/backoffice/payouts.js` (React Query
      keys under the back office; invalidate the list and detail after Paid / Remove /
      Recalculate)
- [x] `pages/Backoffice/Payouts/` (`hooks.jsx` + `index.jsx`):
  - month picker, company and status filters, stat cards
  - the table with a **Paid** button per row
- [x] `PayoutPaidDialog`: amount (defaults to the balance, less allowed), date paid, method,
      reference, note, with a zod schema mirroring the validator
- [x] `pages/Backoffice/PayoutDetail/`:
  - the breakdown, payouts history with Remove (reason)
  - the lines table + CSV, Recalculate, the late-payment notice
- [x] Routes registered; **Payouts** in `BackofficeLayout.jsx` between Companies and Super admins
- [x] `CompanyFormDrawer.jsx`: **Commission %** with the "applies to statements made after this
      change" hint; shown on the company detail page (with a link to its payouts). Also set when
      onboarding (`createCompanySchema.commissionPercent`).

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes — lint: the 12 warnings `main` has; tests: 822
      of 824 in the full run, the 2 others (a desk pay link, the Open Play game log) are
      time-of-day dependent and pass when re-run; `payouts.test.js` 13/13
- [x] `cd front && npm run lint && npm run build` passes (the 9 warnings `main` has)
- [x] Migrations 064 and 065 applied, or noted as pending for deploy (pending: `npm run db:migrate`
      on each server; applied to the dev database 2026-12-22)
- [x] Tried in the browser (bryanken00, 2026-12-22, passed): set a company's commission → payments in a month → Make statements now
      → Paid part of it (Partly paid) → Paid the rest (Paid) → Remove one payout (back to Partly
      paid); the Activity page shows each step
- [x] `CLAUDE.md`: a line on payouts (back office, `utils/payouts.js`, monthly statements)
- [x] Changelog entry added in `docs/changelog/unpublished/` (`ref: PLAN-015`; CR-066 has its own):
      `2026-12-22-company-payouts.md`
- [x] `plan.md` status set to `Done`
