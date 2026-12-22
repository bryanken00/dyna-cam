import { logger } from "../../config/logger.js";
import { scheduleJob } from "../utils/jobRunner.js";
import { lastMonth, makeStatements, statementsDue } from "../utils/payouts.js";

/**
 * PLAN-015 phase B: from the 2nd of each month at 02:00 Manila (the day's wait lets late
 * payment webhooks settle first), make last month's payout statement for every company
 * with platform payments or refunds to claim, or a negative balance to carry
 * (utils/payouts.js; idempotent — a company's month is made once).
 *
 * Once a month is done this process skips until the next month; a failure leaves it to
 * the next run.
 */
let doneMonth = null;

/**
 * @param {import("../../config/database.js").default} db
 * @param {{ now?: import("moment").Moment }} [opts]
 * @returns {Promise<{ month: string|null, made: number }>}
 */
export const runPayoutStatements = async (db, { now } = {}) => {
  if (!statementsDue(now)) return { month: null, made: 0 };
  const month = lastMonth(now);
  if (doneMonth === month) return { month, made: 0 };
  const result = await makeStatements(db, { month });
  doneMonth = month;
  return { month, made: result.made.length };
};

/** For tests: forget which month is done. */
export const resetPayoutStatementsJob = () => {
  doneMonth = null;
};

const INTERVAL_MS = 15 * 60 * 1000;

/** Run now, then every 15 minutes, once at a time across processes (CR-055). */
export const schedulePayoutStatements = (db, intervalMs = INTERVAL_MS) =>
  scheduleJob(db, {
    name: "payoutStatements",
    intervalMs,
    run: async () => {
      const done = await runPayoutStatements(db);
      if (done.made > 0) logger.info("Payout statements made", done);
      return done;
    },
  });
