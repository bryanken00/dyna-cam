-- 061_account_security.sql
-- CR-056: account security hardening.
--
-- platform_admins.totpSecret      a super admin's authenticator secret (base32), encrypted
--                                 with utils/crypto/secretBox.js (DEVICE_SECRET_KEY); set at
--                                 the first sign-in after this release, NULL after a reset
-- platform_admins.totpEnabledAt   when the authenticator was confirmed with a code; until then
--                                 the secret is only offered for set-up and never signs anyone in
-- platform_admins.totpLastStep    the last 30-second step a code was accepted for, so one code
--                                 can't be used twice
-- platform_admin_recovery_codes   10 one-time recovery codes per super admin, stored only as
--                                 SHA-256 hashes; a used one keeps its row (usedAt), a replaced
--                                 or reset set is soft-deleted
-- player_sign_in_codes.forApp     PLAN-009's mobile app started this sign-in: its session gets
--                                 the refresh token in the reply (expo-secure-store); a browser
--                                 session gets it only as an HttpOnly cookie
--
-- credentials / platform_admins `failedLoginAttempts` + `lockedUntil` keep their columns: sign-in
-- now slows down (lockedUntil = the earliest next try, a few seconds) instead of locking for
-- 15 minutes. Timestamps are Manila time.

ALTER TABLE platform_admins
  ADD COLUMN totpSecret TEXT NULL AFTER lockedUntil,
  ADD COLUMN totpEnabledAt DATETIME NULL AFTER totpSecret,
  ADD COLUMN totpLastStep BIGINT NULL AFTER totpEnabledAt;

CREATE TABLE IF NOT EXISTS platform_admin_recovery_codes (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  recoveryCodeId VARCHAR(50) NOT NULL UNIQUE,
  platformAdminId VARCHAR(50) NOT NULL,
  codeHash CHAR(64) NOT NULL,
  usedAt DATETIME NULL,
  status ENUM('Active','Deleted') NOT NULL DEFAULT 'Active',
  dateCreated DATETIME NOT NULL,
  dateUpdated DATETIME NOT NULL,
  INDEX idx_recovery_codes_admin (platformAdminId, status),
  INDEX idx_recovery_codes_hash (codeHash),
  CONSTRAINT fk_recovery_codes_admin FOREIGN KEY (platformAdminId)
    REFERENCES platform_admins(platformAdminId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE player_sign_in_codes
  ADD COLUMN forApp TINYINT(1) NOT NULL DEFAULT 0 AFTER playerId;
