-- 060_job_runs_rate_limits_email_retries.sql
-- CR-055: safe background jobs, shared rate limits and booking-email retries. Additive only
-- (new tables, new columns with defaults): the previous release runs on it unchanged.
--
-- job_runs        each background job's last start / success / error, shared by every API
--                 process (utils/jobRunner.js; /health reads it). jobName is the key — one row
--                 per job, written by whichever process held the job's lock (GET_LOCK) that run.
--                 Live status: dateUpdated is set only when the row is made.
-- rate_limits     the RATE_LIMIT_STORE=mysql counts (rate-limiter-flexible's RateLimiterMySQL,
--                 its own fixed shape: `key`, points, expire in ms). Made here so the API's
--                 database user needs no CREATE right at runtime.
-- bookings.emailRetryKind / emailRetries / emailRetryAt
--                 a once-only booking email (Confirmed, Reminder, Cancelled, Released) whose
--                 send failed for a temporary reason (SendGrid down, timeout, 429, 5xx): its
--                 …SentAt claim was released and the booking job tries again at emailRetryAt
--                 (utils/bookingEmails.js). NULL kind = nothing waiting.

CREATE TABLE IF NOT EXISTS job_runs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  jobName VARCHAR(50) NOT NULL UNIQUE,
  intervalSeconds INT NOT NULL,
  lastStartAt DATETIME NULL,
  lastSuccessAt DATETIME NULL,
  lastErrorAt DATETIME NULL,
  lastError VARCHAR(255) NULL,
  lastDurationMs INT NULL,
  lastRunBy VARCHAR(100) NULL,
  dateCreated DATETIME NOT NULL,
  dateUpdated DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_limits (
  `key` VARCHAR(255) CHARACTER SET utf8mb4 NOT NULL,
  points INT NOT NULL DEFAULT 0,
  expire BIGINT UNSIGNED NULL,
  PRIMARY KEY (`key`),
  INDEX idx_rate_limits_expire (expire)
) ENGINE=InnoDB;

ALTER TABLE bookings
  ADD COLUMN emailRetryKind VARCHAR(20) NULL,
  ADD COLUMN emailRetries TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN emailRetryAt DATETIME NULL,
  ADD INDEX idx_bookings_email_retry (emailRetryKind, emailRetryAt);
