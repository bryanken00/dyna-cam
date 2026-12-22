-- 064_platform_payment_account.sql
-- CR-066 / PLAN-015 phase A: DGSports collects every online payment.
--
-- Players at every company's venues now pay into DGSports' own account (Xendit or
-- TLPE, set up in the back office; its keys live encrypted in platform_settings under
-- `payment…` keys, so no new table). Companies no longer connect their own account.
--
-- payments.paidTo           whose account the money went into:
-- payment_checkouts.paidTo    'Platform' = DGSports' account (CR-066 on)
--                             'Company'  = the venue's company's own account (before CR-066)
--                           Refunds, late webhooks and checkout read-backs use that account;
--                           PLAN-015's payouts count only 'Platform' money.
--
-- Additive and backward compatible: the default 'Company' labels every existing row
-- correctly (all of it was paid into a company's own account), and a row written by
-- the previous release after a rollback is labelled the same way, which is right,
-- because that release pays into the company's account. The companies' own payment
-- columns stay; refunds of their older payments still use them.

ALTER TABLE payments
  ADD COLUMN paidTo ENUM('Platform','Company') NOT NULL DEFAULT 'Company' AFTER provider;

ALTER TABLE payment_checkouts
  ADD COLUMN paidTo ENUM('Platform','Company') NOT NULL DEFAULT 'Company' AFTER provider;
