import { logger } from "../../config/logger.js";
import { scheduleJob } from "../utils/jobRunner.js";
import { getCurrentTimestampLocal } from "../utils/dateUtils.js";
import { expireHolds } from "../utils/bookings.js";
import { runBookingEmails } from "../utils/bookingEmails.js";
import { expirePlayHolds } from "../utils/openPlay.js";
import { runPlayEmails } from "../utils/openPlayEmails.js";
import { runPlaySeries } from "../utils/playSeries.js";
import { expireTeamHolds } from "../utils/tournaments.js";
import { pollTlpeCheckouts } from "../utils/bookingPayments.js";
import { runBillerooPosts } from "../utils/billerooPosts.js";

/**
 * PLAN-003 Phase E: keep bookings' statuses true without anyone opening a page.
 * Every minute:
 *
 *   1. Pending holds whose time ran out → Expired (the slot is free again).
 *   2. Confirmed bookings whose time is over and that nobody checked in → NoShow.
 *   3. CheckedIn bookings whose game has ended → Completed.
 *   4. Phase G emails (with SendGrid set up): the reminder BOOKING_REMINDER_MINUTES
 *      before a Confirmed booking, and "your court was released" for holds that
 *      ran out in the last hour (utils/bookingEmails.js).
 *   5. PLAN-009: Open Play spots whose hold ran out → Expired, their reminders
 *      (utils/openPlayEmails.js), and — once an hour — each weekly series' sessions
 *      4 weeks ahead (utils/playSeries.js).
 *   6. PLAN-012: open TLPE checkouts read back with /sync (its notifications may be
 *      lost), and paid TLPE transactions posted to Billeroo (utils/billerooPosts.js).
 *
 * Steps 1–3 are each one idempotent UPDATE, and every email is claimed on its
 * column before it's sent, so two API processes running this at once would do no
 * harm — and since CR-055 they don't: the job holds a lock (utils/jobRunner.js).
 * A once-only email that failed for a temporary reason is tried again here
 * (utils/bookingEmails.js `runBookingEmails`).
 */

/**
 * One pass.
 * @param {import("../../config/database.js").default} db
 * @param {{ now?: string }} [options] - "YYYY-MM-DD HH:mm:ss" (Manila); tests pass a fixed one
 * @returns {Promise<{ expired: number, noShows: number, completed: number, reminders: number,
 *   released: number }>}
 */
export const runBookingMaintenance = async (db, { now = getCurrentTimestampLocal() } = {}) => {
  const expired = await expireHolds(db, { now });

  const noShows = await db.query(
    `UPDATE bookings SET status = 'NoShow', dateUpdated = ?
     WHERE status = 'Confirmed' AND endAt <= ?`,
    [now, now]
  );

  // A booked game ends at the booked end (or earlier, by End game / staff)
  const completed = await db.query(
    `UPDATE bookings b
     JOIN recording_sessions s ON s.sessionId = b.sessionId
     SET b.status = 'Completed', b.dateUpdated = ?
     WHERE b.status = 'CheckedIn'
       AND (s.status IN ('Processing', 'Ready', 'Failed', 'Cancelled') OR s.endAt <= ?)`,
    [now, now]
  );

  const emails = await runBookingEmails(db, { now });

  const playExpired = await expirePlayHolds(db, { now });
  const playEmails = await runPlayEmails(db, { now });
  const series = await runPlaySeries(db, { now });
  // Phase E: unpaid tournament entries whose hold ran out
  const teamsExpired = await expireTeamHolds(db, { now });
  // PLAN-012: TLPE checkouts nobody heard back about, then Billeroo posts
  const tlpeSettled = await pollTlpeCheckouts(db, { now });
  const billeroo = await runBillerooPosts(db, { now });

  return {
    expired,
    noShows: Number(noShows.affectedRows || 0),
    completed: Number(completed.affectedRows || 0),
    reminders: emails.reminders,
    released: emails.released,
    emailsRetried: emails.retried, // CR-055
    playExpired,
    playReminders: playEmails.reminders,
    playSessionsMade: series.made,
    teamsExpired,
    tlpeSettled,
    billerooPosted: billeroo.posted,
    billerooFailed: billeroo.failed,
  };
};

const BOOKING_MAINTENANCE_INTERVAL_MS = 60 * 1000;

/**
 * Run now, then every `intervalMs` — one run at a time across every API process
 * (CR-055, utils/jobRunner.js: a failure is logged, kept in job_runs and alerted).
 * Returns a function that stops it.
 * @param {import("../../config/database.js").default} db
 */
export const scheduleBookingMaintenance = (db, intervalMs = BOOKING_MAINTENANCE_INTERVAL_MS) =>
  scheduleJob(db, {
    name: "bookingMaintenance",
    intervalMs,
    run: async () => {
      const done = await runBookingMaintenance(db);
      if (Object.values(done).some(Boolean)) logger.info("Booking maintenance", done);
      return done;
    },
  });
