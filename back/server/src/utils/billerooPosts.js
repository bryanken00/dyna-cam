import { logger } from "../../config/logger.js";
import { postTransaction } from "../lib/payments/billeroo.js";
import { billerooAccountForCheckout } from "./companyPayments.js";
import { getCurrentTimestampLocal, moment } from "./dateUtils.js";

/**
 * PLAN-012 — every paid TLPE transaction is posted once to Billeroo (AltPayNet's
 * fulfillment ledger) so AltPayNet can reconcile it. `billeroo_posts` holds one row
 * per transaction (gatewayReference unique), so a webhook and a return redirect for
 * the same payment queue one post.
 *
 *   postToBilleroo()    right after a TLPE payment is settled: queue it, send it once
 *   runBillerooPosts()  every minute (jobs/bookingMaintenance.js): queue any paid TLPE
 *                       transaction that has no post yet, then send the due ones
 *   retryBillerooPosts()  the back office's Post again: Failed posts back in the queue
 *
 * CR-066: a post goes out with the Billeroo account of whoever collected the money —
 * DGSports' (set in the back office) for its TLPE payments, the company's own for TLPE
 * payments it took before CR-066. Only the back office sees and retries them.
 *
 * A post never affects the booking or the payment: a Billeroo outage or a wrong token
 * leaves the post Queued (retried with backoff) or Failed (shown in Admin), nothing more.
 * Every paid transaction is posted — also one refunded because its booking couldn't keep
 * it: the money did go through TLPE. Refunds aren't posted (Billeroo documents none).
 */

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";
const FORMAT = "YYYY-MM-DD HH:mm:ss";
export const BILLEROO_MAX_ATTEMPTS = 24;
/** Minutes before attempt 2, 3, 4, 5 — then hourly. */
const BACKOFF_MINUTES = [1, 5, 15, 60];
const NOT_CONNECTED_WAIT_MINUTES = 60;
const LEASE_MINUTES = 10;
const BATCH = 20;
/** The sweep looks back this far for paid TLPE transactions with no post. */
const SWEEP_DAYS = 7;

const minutesAfter = (local, minutes) => moment.tz(local, FORMAT, TIMEZONE).add(minutes, "minutes").format(FORMAT);

/** Queue the post of one paid TLPE transaction (once). Returns its billerooPostId, or null. */
export const queueBillerooPost = async (db, gatewayReference) => {
  const rows = await db.query(
    `SELECT pc.checkoutId, pc.venueId, pc.externalId, pc.amount, pc.method, v.companyId,
            (SELECT MIN(p.paidAt) FROM payments p WHERE p.provider = 'tlpe' AND p.providerRef = pc.checkoutId) AS paidAt
     FROM payment_checkouts pc JOIN venues v ON v.venueId = pc.venueId
     WHERE pc.provider = 'tlpe' AND pc.checkoutId = ? LIMIT 1`,
    [gatewayReference]
  );
  const checkout = rows[0];
  if (!checkout || !checkout.paidAt) return null;
  const now = getCurrentTimestampLocal();
  await db.query(
    `INSERT IGNORE INTO billeroo_posts
       (billerooPostId, companyId, venueId, gatewayReference, merchantReference, billAmount, paymentOption,
        paymentDate, status, nextAttemptAt, dateCreated, dateUpdated)
     VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, 'Queued', ?, ?, ?)`,
    [
      checkout.companyId,
      checkout.venueId,
      checkout.checkoutId,
      checkout.externalId,
      checkout.amount,
      checkout.method,
      checkout.paidAt,
      now,
      now,
      now,
    ]
  );
  const [post] = await db.query(`SELECT billerooPostId FROM billeroo_posts WHERE gatewayReference = ? LIMIT 1`, [
    gatewayReference,
  ]);
  return post?.billerooPostId || null;
};

/**
 * Send one queued post if it's due. Claimed first (Queued → Sending), so two senders
 * never post twice. Never throws.
 * @returns {Promise<"POSTED"|"RETRY"|"FAILED"|"NOT_CONNECTED"|"SKIPPED">}
 */
export const sendBillerooPost = async (db, billerooPostId, { now = getCurrentTimestampLocal() } = {}) => {
  const claimed = await db.query(
    `UPDATE billeroo_posts SET status = 'Sending', attempts = attempts + 1, nextAttemptAt = ?, dateUpdated = ?
     WHERE billerooPostId = ? AND status = 'Queued' AND (nextAttemptAt IS NULL OR nextAttemptAt <= ?)`,
    [minutesAfter(now, LEASE_MINUTES), now, billerooPostId, now]
  );
  if (Number(claimed?.affectedRows || 0) === 0) return "SKIPPED";
  const [post] = await db.query(`SELECT * FROM billeroo_posts WHERE billerooPostId = ? LIMIT 1`, [billerooPostId]);
  const account = await billerooAccountForCheckout(db, post.gatewayReference, post.companyId);

  if (!account.token) {
    // Not an attempt: it waits until the company connects Billeroo
    await db.query(
      `UPDATE billeroo_posts SET status = 'Queued', attempts = attempts - 1, nextAttemptAt = ?, lastError = ?,
              dateUpdated = ?
       WHERE billerooPostId = ?`,
      [minutesAfter(now, NOT_CONNECTED_WAIT_MINUTES), "Billeroo isn't connected", now, billerooPostId]
    );
    return "NOT_CONNECTED";
  }

  try {
    const { reference } = await postTransaction(
      {
        merchantReference: post.merchantReference,
        gatewayReference: post.gatewayReference,
        sku: account.sku,
        billAmount: Number(post.billAmount),
        serviceFee: account.serviceFee,
        paymentDate: post.paymentDate,
        postingDate: getCurrentTimestampLocal(), // the real moment it is sent, never the job's clock (BUG-055)
        option: post.paymentOption,
      },
      account
    );
    const done = now;
    await db.query(
      `UPDATE billeroo_posts
       SET status = 'Posted', billerooReference = ?, postedAt = ?, lastError = NULL, nextAttemptAt = NULL, dateUpdated = ?
       WHERE billerooPostId = ?`,
      [reference, done, done, billerooPostId]
    );
    return "POSTED";
  } catch (err) {
    const done = now;
    const error = `${err.code ? `${err.code} — ` : ""}${err.message}`.slice(0, 500);
    const retry = Boolean(err.transient) && post.attempts < BILLEROO_MAX_ATTEMPTS;
    const wait = BACKOFF_MINUTES[post.attempts - 1] ?? 60;
    await db.query(
      `UPDATE billeroo_posts SET status = ?, nextAttemptAt = ?, lastError = ?, dateUpdated = ? WHERE billerooPostId = ?`,
      [retry ? "Queued" : "Failed", retry ? minutesAfter(done, wait) : null, error, done, billerooPostId]
    );
    if (!retry) logger.error("Billeroo: a payment couldn't be posted", { billerooPostId, error });
    return retry ? "RETRY" : "FAILED";
  }
};

/** After a TLPE payment is settled: queue its post and send it. Never throws. */
export const postToBilleroo = async (db, gatewayReference) => {
  try {
    const id = await queueBillerooPost(db, gatewayReference);
    if (id) await sendBillerooPost(db, id);
  } catch (err) {
    logger.error("Billeroo: could not queue a post", { gatewayReference, error: err.message });
  }
};

/**
 * One pass of the minute job: posts cut off by a restart go back in the queue, paid
 * TLPE transactions with no post are queued (a crash between settle and queue), then
 * the due posts are sent.
 * @returns {Promise<{ posted: number, failed: number }>}
 */
export const runBillerooPosts = async (db, { now = getCurrentTimestampLocal(), limit = BATCH } = {}) => {
  await db.query(
    `UPDATE billeroo_posts SET status = 'Queued', dateUpdated = ? WHERE status = 'Sending' AND nextAttemptAt <= ?`,
    [now, now]
  );

  const since = moment.tz(now, FORMAT, TIMEZONE).subtract(SWEEP_DAYS, "days").format(FORMAT);
  const missing = await db.query(
    `SELECT DISTINCT p.providerRef FROM payments p
     WHERE p.provider = 'tlpe' AND p.method = 'ONLINE' AND p.dateCreated >= ?
       AND NOT EXISTS (SELECT 1 FROM billeroo_posts bp WHERE bp.gatewayReference = p.providerRef)
     LIMIT ${Math.max(1, Math.min(100, Number(limit) || BATCH))}`,
    [since]
  );
  for (const row of missing) await queueBillerooPost(db, row.providerRef);

  const due = await db.query(
    `SELECT billerooPostId FROM billeroo_posts
     WHERE status = 'Queued' AND (nextAttemptAt IS NULL OR nextAttemptAt <= ?)
     ORDER BY id ASC LIMIT ${Math.max(1, Math.min(100, Number(limit) || BATCH))}`,
    [now]
  );
  const tally = { posted: 0, failed: 0 };
  for (const row of due) {
    const outcome = await sendBillerooPost(db, row.billerooPostId, { now });
    if (outcome === "POSTED") tally.posted += 1;
    if (outcome === "FAILED") tally.failed += 1;
  }
  return tally;
};

/** The back office's Post again: every Failed post back in the queue, with fresh attempts. */
export const retryBillerooPosts = async (db) => {
  const now = getCurrentTimestampLocal();
  const result = await db.query(
    `UPDATE billeroo_posts SET status = 'Queued', attempts = 0, nextAttemptAt = ?, dateUpdated = ?
     WHERE status = 'Failed'`,
    [now, now]
  );
  return Number(result?.affectedRows || 0);
};

/** What the back office shows: how many posts are waiting or failed, and the last error. */
export const billerooSummary = async (db) => {
  const rows = await db.query(`SELECT status, COUNT(*) AS n FROM billeroo_posts GROUP BY status`);
  const count = (status) => Number(rows.find((r) => r.status === status)?.n || 0);
  const [last] = await db.query(
    `SELECT lastError FROM billeroo_posts WHERE status IN ('Failed', 'Queued') AND lastError IS NOT NULL
     ORDER BY dateUpdated DESC LIMIT 1`
  );
  return {
    posted: count("Posted"),
    queued: count("Queued") + count("Sending"),
    failed: count("Failed"),
    lastError: last?.lastError || null,
  };
};
