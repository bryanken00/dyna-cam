# PLAN-015 · DGSports collects payments and tracks payouts to companies — Checklist

> Tick items as they land. Plan: [plan.md](plan.md)

## Phase A: DGSports' account (CR-066)

- [ ] Every item in [CR-066's checklist](../../change-requests/CR-066-dgsports-collects-payments/checklist.md)
      done, including migration 064 with `payments.paidTo`

## Phase B: payouts

### Backend

- [ ] Load `backend-conventions` (schema, db-patterns, validators, testing)
- [ ] Migration `065_company_payouts.sql`:
  - `companies.commissionPercent DECIMAL(5,2) NOT NULL DEFAULT 0.00`
  - `payout_statements` and `payout_payments` as in plan.md, with business IDs, FKs,
    `UNIQUE(companyId, periodStart)` and `status` including `Deleted`
- [ ] `utils/payouts.js`:
  - `statementAmounts()` (pure, centavos)
  - `makeStatement(conn, companyId, month)` (idempotent, carries a negative balance)
  - `recordPayout()` (statement `FOR UPDATE`, balance check)
  - `removePayout()`, `recalculate()`
- [ ] `utils/csv.js`: `csvCell` / `toCsv` moved from `audit-trail.controller.js` (shared with
      CR-061 if that lands first)
- [ ] `payoutStatements` job in the CR-055 job runner: from the 2nd at 02:00 Manila, last month for
      every company with platform payments, refunds or a carried balance
- [ ] Validators in `validators/backoffice.validator.js`:
  - `payoutListQuerySchema` (`month` YYYY-MM, `companyId`, `status` via `queryEnum`)
  - `recordPayoutSchema` (amount > 0 with 2 decimals, `paidOn` date, `method` required,
    `reference` / `note` optional)
  - `removePayoutSchema` (`reason` required)
  - `commissionPercent` 0–100 on the company update schema
- [ ] `controllers/v1/backoffice/payouts.controller.js`: `GET /`, `GET /:id`, `GET /:id/lines.csv`,
      `POST /:id/payments`, `DELETE /:id/payments/:paymentId`, `POST /:id/recalculate`,
      `POST /make`
- [ ] Mounted in `routes/route.js` at `/v1/backoffice/payouts` with `requirePlatformAdmin` and
      `requirePlatformPasswordChanged`
- [ ] `companies.controller.js` PATCH saves `commissionPercent` and returns it in the company view
- [ ] `utils/platformAudit.js`: `PAYOUT_PAYMENT_RECORD`, `PAYOUT_PAYMENT_REMOVE`,
      `PAYOUT_RECALCULATE`, `PAYOUT_MAKE` added to `PLATFORM_ACTIONS`, and written with
      `companyAudit`
- [ ] Late-payment check on `GET /:id` (plan.md → Risks; automatic carry if Open question 4 says so)
- [ ] `scripts/seed-demo-data.js`: a commission on a few demo companies, and a month of statements
      in each status (Unpaid, PartlyPaid, Paid, NothingDue)

### Tests (`back/tests/payouts.test.js`)

- [ ] `statementAmounts`: gross, refunds counted in the month they happen, commission on net,
      rounding, a negative net → NothingDue and carried into the next month
- [ ] Only `ONLINE` + `paidTo = 'Platform'` payments of that company's venues count; another
      company's payments and `'Company'` ones don't
- [ ] The job makes each company's statement once (run twice → one row)
- [ ] Paid less than the balance → `PartlyPaid`; then the rest → `Paid`; more than the balance →
      409 `PAYOUT_OVERPAID`
- [ ] Two Paid requests at the same time never pay more than net due
- [ ] Remove a payout → `paidAmount` and status go back; the payout row is `Deleted`, not gone
- [ ] Recalculate refused once anything is paid
- [ ] A company admin's token or a player's token → 401 on `/backoffice/payouts`
- [ ] A Deleted statement or payout, or an unknown ID → 404, unchanged
- [ ] Commission saved on a company; a statement made before the change keeps its old percentage

### Frontend

- [ ] Load `frontend-conventions`
- [ ] `services/api/backoffice/payouts.js` + `services/requests/backoffice/payouts.js` (React Query
      keys under the back office; invalidate the list and detail after Paid / Remove /
      Recalculate)
- [ ] `pages/Backoffice/Payouts/` (`hooks.jsx` + `index.jsx`):
  - month picker, company and status filters, stat cards
  - the table with a **Paid** button per row
- [ ] `PayoutPaidDialog`: amount (defaults to the balance, less allowed), date paid, method,
      reference, note, with a zod schema mirroring the validator
- [ ] `pages/Backoffice/PayoutDetail/`:
  - the breakdown, payouts history with Remove (reason)
  - the lines table + CSV, Recalculate, the late-payment notice
- [ ] Routes registered; **Payouts** in `BackofficeLayout.jsx` between Companies and Super admins
- [ ] `CompanyFormDrawer.jsx`: **Commission %** with the "applies to statements made after this
      change" hint; shown on the company detail page

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] Migrations 064 and 065 applied, or noted as pending for deploy
- [ ] Tried in the browser: set a company's commission → payments in a month → Make statements now
      → Paid part of it (Partly paid) → Paid the rest (Paid) → Remove one payout (back to Partly
      paid); the Activity page shows each step
- [ ] `CLAUDE.md`: a line on payouts (back office, `utils/payouts.js`, monthly statements)
- [ ] Changelog entry added in `docs/changelog/unpublished/` (`ref: PLAN-015`; CR-066 has its own)
- [ ] `plan.md` status set to `Done`
