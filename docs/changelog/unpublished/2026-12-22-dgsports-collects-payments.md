---
type: removed
impact: major
audience: user
ref: CR-066
---

Online payments now go into DGSports' own payment account for every company, and DGSports pays
each company its share. Companies no longer set up Xendit or TLPE themselves: the Online payment
setup is gone from Admin → Payments, which now only shows whether online payment is on. A super
admin connects DGSports' account (Xendit, or TLPE with Billeroo) on the back office's Settings
page. Refunds come out of DGSports' account too. A payment a company took into its own account
before this change is still refunded from that account.

## Dev notes

- back/: run `npm run db:migrate` — migration `064_platform_payment_account.sql` adds
  `payments.paidTo` and `payment_checkouts.paidTo` (`'Platform'` / `'Company'`, existing rows
  `'Company'`). Additive; the previous release ignores both.
- back/: **right after the deploy, a super admin connects DGSports' account** in Back office →
  Settings → Online payment (`/api/v1/backoffice/payments`, keys encrypted in `platform_settings`).
  Until then `XENDIT_SECRET_KEY` / `XENDIT_CALLBACK_TOKEN` (and `BILLEROO_TOKEN`) stand in as
  DGSports' account; with neither, no venue takes online payment or shows on Discover.
- back/: **every Active company's venues take online payment from DGSports' account at once**:
  companies that had their own account stop receiving players' money directly, and companies that
  never connected one start taking online bookings.
- back/: `/api/v1/admin/company-payments` is gone (404); Admin reads `GET /api/v1/admin/online-payment`.
  Webhooks: `/webhooks/xendit` and `/webhooks/tlpe/<DGSports' key>` settle any venue's payment; a
  company's old `/webhooks/xendit|tlpe/:webhookKey` still settles only its pre-switch money.
- back/: send AltPayNet DGSports' TLPE notification URL (shown in Back office → Settings), not a
  company's (PLAN-012).
- back/: key rotation (`npm run secrets:reencrypt`) now also re-encrypts the
  platform payment keys.
