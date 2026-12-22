---
type: added
impact: minor
audience: user
ref: PLAN-015
---

The back office has a new Payouts page showing what DGSports owes each company every month for
its players' online payments, after refunds and DGSports' commission. Super admins set each
company's commission, see each month's statement with every payment and refund counted (and
download it), and record each transfer with Paid. A payout can be less than the full amount: the
statement shows as partly paid until the rest is recorded. Statements are made on the 2nd of each
month, or straight away with Make statements now.

## Dev notes

- back/: run `npm run db:migrate` — migration `065_company_payouts.sql` adds
  `companies.commissionPercent` (default 0), `payout_statements`, `payout_payments` and
  `payments.payoutStatementId` / `payoutRefundStatementId`. Additive; the previous release ignores them.
- back/: new job `payoutStatements` (`jobs/payoutStatements.js`, every 15 min) makes last month's
  statements from the 2nd at 02:00 Manila. Only payments made into DGSports' account (CR-066) count.
- back/: `/api/v1/backoffice/payouts` (list, statement, `lines.csv`, Paid, remove a payout,
  recalculate, make), audited as `PAYOUT_MAKE` / `PAYOUT_PAYMENT_RECORD` / `PAYOUT_PAYMENT_REMOVE` /
  `PAYOUT_RECALCULATE`; `PATCH|POST /backoffice/companies` take `commissionPercent`.
- back/: every company's commission starts at 0% — set each one in Back office → Companies before
  the first statements are made.
- front/: back office **Payouts** page (`/backoffice/payouts`, `/backoffice/payouts/:id`) and a
  Commission % field on the company form.
