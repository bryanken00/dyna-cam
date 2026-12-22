-- 065_company_payouts.sql
-- PLAN-015 phase B: what DGSports owes each company for the online payments it collected
-- (CR-066, payments.paidTo = 'Platform'), month by month, and the transfers it has sent.
--
-- companies.commissionPercent      DGSports' share, 0–100, set per company in the back office.
--                                  A statement copies it when it's made.
-- payout_statements                one per company per calendar month (Manila).
--                                  grossAmount   the payments it claimed (collected)
--                                  refundAmount  the refunds it claimed
--                                  commissionAmount = round((gross − refunds) × % / 100, 2)
--                                  carriedAmount  an earlier month's negative net (≤ 0)
--                                  netDue = gross − refunds − commission + carried
--                                  paidAmount     the sum of its Active payout_payments
--                                  status         Unpaid / PartlyPaid / Paid, or NothingDue
--                                                 when netDue ≤ 0 (a negative one is carried
--                                                 into the next month's statement)
-- payout_payments                  each transfer recorded with Paid (it can be less than the
--                                  balance); a mistake is removed (status Deleted, with who
--                                  and why), never deleted.
-- payments.payoutStatementId       the statement that counted this payment as collected, and
-- payments.payoutRefundStatementId the one that counted its refund. A statement claims every
--                                  unclaimed platform payment dated before its month ends, so
--                                  one that settles late (after its own month's statement was
--                                  made) lands on the next statement instead of being lost.
--
-- Additive: the previous release ignores every new column and table.

ALTER TABLE companies
  ADD COLUMN commissionPercent DECIMAL(5,2) NOT NULL DEFAULT 0.00 AFTER contactPhone;

CREATE TABLE IF NOT EXISTS payout_statements (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  payoutStatementId VARCHAR(50) NOT NULL UNIQUE,
  statementCode VARCHAR(20) NOT NULL UNIQUE,
  companyId VARCHAR(50) NOT NULL,
  periodStart DATE NOT NULL,
  periodEnd DATE NOT NULL,
  grossAmount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  refundAmount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  commissionPercent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  commissionAmount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  carriedAmount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  netDue DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  paidAmount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  status ENUM('Unpaid','PartlyPaid','Paid','NothingDue','Deleted') NOT NULL DEFAULT 'Unpaid',
  madeAt DATETIME NOT NULL,
  madeBy VARCHAR(50) NULL,
  dateCreated DATETIME NOT NULL,
  dateUpdated DATETIME NOT NULL,
  UNIQUE INDEX uq_payout_statements_company_period (companyId, periodStart),
  INDEX idx_payout_statements_period (periodStart, status),
  CONSTRAINT fk_payout_statements_company FOREIGN KEY (companyId) REFERENCES companies(companyId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payout_payments (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  payoutPaymentId VARCHAR(50) NOT NULL UNIQUE,
  payoutStatementId VARCHAR(50) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  paidOn DATE NOT NULL,
  method VARCHAR(40) NOT NULL,
  reference VARCHAR(100) NULL,
  note VARCHAR(255) NULL,
  recordedBy VARCHAR(50) NULL,
  status ENUM('Active','Deleted') NOT NULL DEFAULT 'Active',
  removedBy VARCHAR(50) NULL,
  removedAt DATETIME NULL,
  removeReason VARCHAR(255) NULL,
  dateCreated DATETIME NOT NULL,
  dateUpdated DATETIME NOT NULL,
  INDEX idx_payout_payments_statement (payoutStatementId, status),
  CONSTRAINT fk_payout_payments_statement FOREIGN KEY (payoutStatementId) REFERENCES payout_statements(payoutStatementId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE payments
  ADD COLUMN payoutStatementId VARCHAR(50) NULL AFTER paidTo,
  ADD COLUMN payoutRefundStatementId VARCHAR(50) NULL AFTER payoutStatementId,
  ADD INDEX idx_payments_payout_statement (payoutStatementId),
  ADD INDEX idx_payments_payout_refund_statement (payoutRefundStatementId),
  ADD CONSTRAINT fk_payments_payout_statement FOREIGN KEY (payoutStatementId) REFERENCES payout_statements(payoutStatementId),
  ADD CONSTRAINT fk_payments_payout_refund_statement FOREIGN KEY (payoutRefundStatementId) REFERENCES payout_statements(payoutStatementId);
