import { getCurrentTimestampLocal, moment } from "./dateUtils.js";

/**
 * Sign-in slow-down (CR-056 — replaces the 15-minute lock)
 *
 * The auth rate limiter counts attempts per IP address. This counts wrong
 * passwords per ACCOUNT, whatever address they come from — but instead of
 * locking the account (which let anyone who knew a staff email lock that
 * person out), each wrong password past the first few makes the NEXT try wait
 * a little longer: 1, 2, 4, 8 … seconds, never more than LOGIN_MAX_DELAY_SECONDS.
 * The real person is never kept out for more than that, and a guesser gets
 * only a couple of tries a minute.
 *
 * State lives on the account row (`failedLoginAttempts`, and `lockedUntil` =
 * the earliest moment the next try is taken). Every try is counted BEFORE its
 * password is checked, in one statement that also refuses a try that came
 * too early — so many tries sent at once can't all slip through. A right
 * password clears the count.
 *
 * Emails with no account (and the same schedule) are counted in memory, so an
 * unknown email slows down exactly like a real one and the replies never tell
 * them apart.
 *
 * Env:
 *   LOGIN_FREE_ATTEMPTS        wrong passwords in a row before any wait (default 3)
 *   LOGIN_MAX_DELAY_SECONDS    the longest wait between tries (default 30)
 */

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";
const FORMAT = "YYYY-MM-DD HH:mm:ss";

const positiveInt = (value, fallback) => {
  const parsed = parseInt(value, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
};

export const LOGIN_DELAY = {
  freeAttempts: positiveInt(process.env.LOGIN_FREE_ATTEMPTS, 3),
  maxDelaySeconds: Math.max(1, positiveInt(process.env.LOGIN_MAX_DELAY_SECONDS, 30)),
};

/** Seconds the next try waits after `failures` wrong passwords in a row. */
export const delayAfter = (failures) => {
  const { freeAttempts, maxDelaySeconds } = LOGIN_DELAY;
  if (failures <= freeAttempts) return 0;
  return Math.min(2 ** (failures - freeAttempts - 1), maxDelaySeconds);
};

/** Whole seconds from now until a Manila "YYYY-MM-DD HH:mm:ss" time (at least 1). */
const secondsUntil = (local) => {
  if (!local) return 1;
  const ms = moment.tz(local, FORMAT, TIMEZONE).valueOf() - Date.now();
  return Math.max(1, Math.ceil(ms / 1000));
};

/** The account tables that carry the counters (never interpolate anything else). */
const TABLES = {
  credentials: { table: "credentials", id: "accountId" },
  platform_admins: { table: "platform_admins", id: "platformAdminId" },
};

/**
 * Take one sign-in try for an account: counts it and sets when the next one may
 * come, unless this one came too early.
 *
 * MySQL evaluates SET left to right, so `lockedUntil` is computed from the count
 * BEFORE this try (the delay after it fails), then the count goes up.
 *
 * @param {Object} db - req.db (or anything with query())
 * @param {"credentials"|"platform_admins"} kind
 * @param {string} id - accountId / platformAdminId
 * @returns {Promise<number>} 0: go ahead and check the password; n: refused, try again in n s
 */
export const takeSignInTry = async (db, kind, id) => {
  const { table, id: idColumn } = TABLES[kind];
  const { freeAttempts, maxDelaySeconds } = LOGIN_DELAY;
  const now = getCurrentTimestampLocal();
  const result = await db.query(
    `UPDATE ${table}
     SET lockedUntil = IF(failedLoginAttempts + 1 > ?,
                          DATE_ADD(?, INTERVAL CAST(LEAST(POW(2, failedLoginAttempts - ?), ?) AS UNSIGNED) SECOND),
                          NULL),
         failedLoginAttempts = failedLoginAttempts + 1
     WHERE ${idColumn} = ? AND (lockedUntil IS NULL OR lockedUntil <= ?)`,
    [freeAttempts, now, freeAttempts, maxDelaySeconds, id, now]
  );
  if (result.affectedRows > 0) return 0;
  const rows = await db.query(`SELECT lockedUntil FROM ${table} WHERE ${idColumn} = ? LIMIT 1`, [
    id,
  ]);
  return secondsUntil(rows[0]?.lockedUntil);
};

/** A right password: the count starts again. `dateUpdated` is left alone (it records edits). */
export const clearSignInTries = (db, kind, id) => {
  const { table, id: idColumn } = TABLES[kind];
  return db.query(
    `UPDATE ${table} SET failedLoginAttempts = 0, lockedUntil = NULL
     WHERE ${idColumn} = ? AND (failedLoginAttempts <> 0 OR lockedUntil IS NOT NULL)`,
    [id]
  );
};

// ── Emails with no account: the same schedule, in memory ─────────────────────
const MAX_TRACKED = 10_000;
const FORGET_AFTER_MS = 60 * 60 * 1000;
const unknown = new Map(); // `${scope}:${email}` → { failures, nextAt (ms), lastAt (ms) }

/**
 * Take one try for an email that has no account (`scope` keeps staff and back
 * office apart). Every such try is wrong, so it is counted at once.
 * @returns {number} 0: go ahead (the reply is "invalid"); n: refused, try again in n s
 */
export const takeUnknownTry = (scope, email) => {
  const key = `${scope}:${String(email).trim().toLowerCase()}`;
  const nowMs = Date.now();
  let entry = unknown.get(key);
  if (entry && nowMs - entry.lastAt > FORGET_AFTER_MS) entry = null;
  if (entry && entry.nextAt > nowMs) return Math.max(1, Math.ceil((entry.nextAt - nowMs) / 1000));

  if (!entry && unknown.size >= MAX_TRACKED) {
    for (const [k, v] of unknown) if (nowMs - v.lastAt > FORGET_AFTER_MS) unknown.delete(k);
    while (unknown.size >= MAX_TRACKED) unknown.delete(unknown.keys().next().value);
  }
  const failures = (entry?.failures || 0) + 1;
  unknown.delete(key); // re-insert: the Map stays oldest-first
  unknown.set(key, { failures, nextAt: nowMs + delayAfter(failures) * 1000, lastAt: nowMs });
  return 0;
};

/** The reply for a try that came too early (429, with Retry-After). */
export const SLOW_DOWN_MESSAGE = (seconds) =>
  `Too many sign-in attempts. Wait ${seconds} second${seconds === 1 ? "" : "s"} and try again.`;
