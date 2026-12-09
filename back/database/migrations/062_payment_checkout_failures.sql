-- 062_payment_checkout_failures.sql
-- BUG-054: a checkout its provider says failed (TLPE `ER.00.00`, e.g. a declined card).
--
-- payment_checkouts.failedAt       when we learned it failed (Manila time). The minute job stops
--                                  reading it back, and the booking / Open Play spot / team it was
--                                  for lets it go, so the player's page says it didn't go through
-- payment_checkouts.failureReason  the provider's words for it ("transaction declined (limit
--                                  exceeded)"), shown to the player; NULL when it gave none
--
-- Additive: the previous release ignores both columns.

ALTER TABLE payment_checkouts
  ADD COLUMN failedAt DATETIME NULL AFTER checkoutUrl,
  ADD COLUMN failureReason VARCHAR(255) NULL AFTER failedAt;
