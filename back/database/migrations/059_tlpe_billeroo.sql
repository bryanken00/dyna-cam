-- 059_tlpe_billeroo.sql
-- PLAN-012: TLPE (AltPayNet) as a company's online-payment provider beside Xendit, and every
-- payment TLPE confirms posted to Billeroo (AltPayNet's fulfillment ledger).
--
-- companies          paymentProvider picks Xendit (default, unchanged) or TLPE. TLPE's
--                    Authorization token and Secret key are stored encrypted (utils/crypto,
--                    write-only like Xendit's); tlpeBilling is the billing address sent with
--                    each checkout; tlpeWebhookKey is the company's notification URL key.
--                    Billeroo's token (encrypted), SKU and service fee for its posts.
-- payment_checkouts  every checkout we open (either provider): TLPE's status call doesn't
--                    say which booking or amount a transaction is for, so we keep it here.
-- billeroo_posts     one post per confirmed TLPE transaction (gatewayReference unique), with
--                    its retries.

ALTER TABLE companies
  ADD COLUMN paymentProvider ENUM('xendit','tlpe') NOT NULL DEFAULT 'xendit' AFTER xenditWebhookKey,
  ADD COLUMN tlpeAuthorizationEnc TEXT NULL AFTER paymentProvider,
  ADD COLUMN tlpeSecretEnc TEXT NULL AFTER tlpeAuthorizationEnc,
  ADD COLUMN tlpeMode ENUM('test','live') NULL AFTER tlpeSecretEnc,
  ADD COLUMN tlpeBilling JSON NULL AFTER tlpeMode,
  ADD COLUMN tlpeWebhookKey VARCHAR(64) NULL AFTER tlpeBilling,
  ADD COLUMN billerooTokenEnc TEXT NULL AFTER tlpeWebhookKey,
  ADD COLUMN billerooSku VARCHAR(100) NULL AFTER billerooTokenEnc,
  ADD COLUMN billerooServiceFee DECIMAL(10,2) NULL AFTER billerooSku,
  ADD UNIQUE INDEX uq_companies_tlpeWebhookKey (tlpeWebhookKey);

CREATE TABLE IF NOT EXISTS payment_checkouts (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  paymentCheckoutId VARCHAR(50) NOT NULL UNIQUE,
  provider VARCHAR(30) NOT NULL,
  checkoutId VARCHAR(100) NOT NULL,
  venueId VARCHAR(50) NOT NULL,
  externalId VARCHAR(60) NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  method VARCHAR(60) NULL,
  checkoutUrl VARCHAR(500) NULL,
  dateCreated DATETIME NOT NULL,
  dateUpdated DATETIME NOT NULL,
  UNIQUE INDEX uq_payment_checkouts_provider_checkout (provider, checkoutId),
  INDEX idx_payment_checkouts_checkoutId (checkoutId),
  INDEX idx_payment_checkouts_externalId (externalId),
  CONSTRAINT fk_payment_checkouts_venue FOREIGN KEY (venueId) REFERENCES venues(venueId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS billeroo_posts (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  billerooPostId VARCHAR(50) NOT NULL UNIQUE,
  companyId VARCHAR(50) NOT NULL,
  venueId VARCHAR(50) NOT NULL,
  gatewayReference VARCHAR(100) NOT NULL,
  merchantReference VARCHAR(60) NOT NULL,
  billAmount DECIMAL(10,2) NOT NULL,
  paymentOption VARCHAR(60) NULL,
  paymentDate DATETIME NOT NULL,
  billerooReference VARCHAR(100) NULL,
  attempts INT NOT NULL DEFAULT 0,
  nextAttemptAt DATETIME NULL,
  lastError VARCHAR(500) NULL,
  postedAt DATETIME NULL,
  status ENUM('Queued','Sending','Posted','Failed') NOT NULL DEFAULT 'Queued',
  dateCreated DATETIME NOT NULL,
  dateUpdated DATETIME NOT NULL,
  UNIQUE INDEX uq_billeroo_posts_gatewayReference (gatewayReference),
  INDEX idx_billeroo_posts_status_next (status, nextAttemptAt),
  INDEX idx_billeroo_posts_company_status (companyId, status),
  CONSTRAINT fk_billeroo_posts_company FOREIGN KEY (companyId) REFERENCES companies(companyId),
  CONSTRAINT fk_billeroo_posts_venue FOREIGN KEY (venueId) REFERENCES venues(venueId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
