import crypto from "node:crypto";
import os from "node:os";

import { logger } from "../../config/logger.js";
import { getCurrentTimestampLocal, toTimestampLocal } from "./dateUtils.js";
import { alertJobError } from "./errorAlerts.js";
import { runWithJobContext } from "./requestContext.js";

/**
 * CR-055: background jobs that run once at a time, across every API process.
 *
 *  1. In this process: a run is skipped while the previous one hasn't finished
 *     (a slow pass never overlaps the next tick).
 *  2. Across processes: the run takes MySQL's `GET_LOCK('<job>', 0)` on a
 *     connection of its own and is skipped if another process holds it; the lock
 *     is released in `finally` (and by MySQL if the connection dies). Under that
 *     lock a scheduled run also skips when any process started the job less than
 *     about one interval ago (`scheduledGapMs`), so each job runs once per
 *     interval however many processes there are.
 *  3. Each run's start, success or error is written to `job_runs` (migration 060)
 *     — shared by every process, so /health in any of them sees the job, whoever
 *     ran it (`jobHealth`). A failure is logged and sent as an error alert
 *     (utils/errorAlerts.js, at most one per kind per 10 minutes).
 *
 * Every line a job logs carries `job: <name>` (utils/requestContext.js).
 */

/** /health calls a job stale when its last success is older than this many intervals. */
export const JOB_STALE_INTERVALS = 5;

/** Jobs scheduled in this process: name → { intervalMs, since (ms) }. */
const registry = new Map();

const runBy = () => `${os.hostname()}:${process.pid}`.slice(0, 100);

/**
 * The MySQL lock name: GET_LOCK is server-wide, so it's tied to this database
 * (two APIs on one MySQL server — dev and prod, or parallel tests — never block
 * each other). At most 64 characters.
 */
export const jobLockName = (name) => {
  const database = crypto
    .createHash("sha256")
    .update(String(process.env.DB_DATABASE || ""))
    .digest("hex")
    .slice(0, 12);
  return `dgs:${database}:job:${name}`.slice(0, 64);
};

/** job_runs writes are bookkeeping: a failed one is logged, never fails the job. */
const record = async (db, sql, params) => {
  try {
    await db.query(sql, params);
  } catch (err) {
    logger.warn("Job state not saved", { error: err.message });
  }
};

const recordStart = (db, name, intervalMs, at) =>
  record(
    db,
    `INSERT INTO job_runs (jobName, intervalSeconds, lastStartAt, lastRunBy, dateCreated, dateUpdated)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE intervalSeconds = VALUES(intervalSeconds),
       lastStartAt = VALUES(lastStartAt), lastRunBy = VALUES(lastRunBy)`,
    [name, Math.max(1, Math.round(intervalMs / 1000)), at, runBy(), at, at]
  );

/**
 * One run of a job, if no other run of it (in any process) is going.
 *
 * @param {import("../../config/database.js").default} db
 * @param {Object} job
 * @param {string} job.name - also the lock and job_runs key (≤ 50 characters)
 * @param {number} job.intervalMs - how often it is meant to run (stored for /health)
 * @param {() => Promise<unknown>} job.run
 * @param {(name: string, err: Error) => unknown} [job.alert]
 * @param {number} [job.minGapMs] - skip if any process started it less than this long ago
 * @returns {Promise<{ status: "ran", result: unknown } | { status: "locked" } | { status: "recent" } | { status: "failed", error: Error }>}
 */
export const runJobOnce = async (
  db,
  { name, intervalMs, run, alert = alertJobError, minGapMs = 0 }
) => {
  const lock = jobLockName(name);
  const conn = await db.getConnection();
  try {
    const [[row]] = await conn.query(`SELECT GET_LOCK(?, 0) AS got`, [lock]);
    if (Number(row?.got) !== 1) return { status: "locked" };
    try {
      // Under the lock: another process already ran it this interval → skip (its timer ticks
      // at its own moment, so without this every process would run it once per interval)
      if (minGapMs > 0) {
        const [[last]] = await conn.query(
          `SELECT lastStartAt > ? AS recent FROM job_runs WHERE jobName = ?`,
          [toTimestampLocal(Date.now() - minGapMs), name]
        );
        if (Number(last?.recent) === 1) return { status: "recent" };
      }
      return await runWithJobContext(name, async () => {
        const startedMs = Date.now();
        await recordStart(db, name, intervalMs, getCurrentTimestampLocal());
        try {
          const result = await run();
          await record(
            db,
            `UPDATE job_runs SET lastSuccessAt = ?, lastDurationMs = ? WHERE jobName = ?`,
            [getCurrentTimestampLocal(), Math.min(Date.now() - startedMs, 2147483647), name]
          );
          return { status: "ran", result };
        } catch (err) {
          logger.error(`Background job failed: ${name}`, { error: err.message, stack: err.stack });
          await record(
            db,
            `UPDATE job_runs SET lastErrorAt = ?, lastError = ?, lastDurationMs = ? WHERE jobName = ?`,
            [
              getCurrentTimestampLocal(),
              String(err.message || "failed").slice(0, 255),
              Math.min(Date.now() - startedMs, 2147483647),
              name,
            ]
          );
          Promise.resolve()
            .then(() => alert(name, err))
            .catch(() => {});
          return { status: "failed", error: err };
        }
      });
    } finally {
      await conn.query(`SELECT RELEASE_LOCK(?)`, [lock]).catch(() => {});
    }
  } finally {
    conn.release();
  }
};

/** Tell /health to watch a job (scheduleJob does it). */
export const registerJob = (name, intervalMs, firstDelayMs = 0) => {
  registry.set(name, { intervalMs, since: Date.now() + firstDelayMs });
};

export const unregisterJob = (name) => registry.delete(name);

/**
 * How soon after any process's last start a scheduled tick skips: the interval less a little
 * slack for timer drift (10%, at most 5 s), so the process that ran it last time still runs it
 * on its next tick. `job_runs.lastStartAt` has whole seconds, so intervals under 10 s don't
 * use it (only the tests schedule those).
 */
export const scheduledGapMs = (intervalMs) =>
  intervalMs >= 10_000 ? intervalMs - Math.min(intervalMs / 10, 5_000) : 0;

/**
 * Run a job every `intervalMs` (first after `firstDelayMs`) — once per interval across every
 * API process (`minGapMs` above), never two runs at once. Returns a function that stops it.
 *
 * @param {import("../../config/database.js").default} db
 * @param {Object} job
 * @param {string} job.name
 * @param {number} job.intervalMs
 * @param {() => Promise<unknown>} job.run
 * @param {number} [job.firstDelayMs]
 */
export const scheduleJob = (db, { name, intervalMs, run, firstDelayMs = 0 }) => {
  registerJob(name, intervalMs, firstDelayMs);
  const minGapMs = scheduledGapMs(intervalMs);
  let running = false;
  let stopped = false;
  const tick = () => {
    if (running || stopped) return; // the previous run is still going
    running = true;
    runJobOnce(db, { name, intervalMs, run, minGapMs })
      .catch((err) =>
        logger.error(`Background job could not start: ${name}`, { error: err.message })
      )
      .finally(() => {
        running = false;
      });
  };
  const first = setTimeout(tick, firstDelayMs);
  first.unref(); // never keep the process alive just for this
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => {
    stopped = true;
    clearTimeout(first);
    clearInterval(timer);
    unregisterJob(name);
  };
};

/**
 * Each job scheduled in this process, from job_runs: `{ lastSuccessAt, ok }`.
 * Not ok once the last success (or, never having succeeded, the job's start in
 * this process) is older than JOB_STALE_INTERVALS × its interval.
 *
 * @param {import("../../config/database.js").default} db
 * @returns {Promise<Record<string, { lastSuccessAt: string|null, ok: boolean }>>}
 */
export const jobHealth = async (db) => {
  const names = [...registry.keys()];
  if (names.length === 0) return {};
  const rows = await db.query(
    `SELECT jobName, lastSuccessAt FROM job_runs WHERE jobName IN (${names.map(() => "?").join(", ")})`,
    names
  );
  const lastSuccess = new Map(rows.map((row) => [row.jobName, row.lastSuccessAt]));
  const nowMs = Date.now();
  const jobs = {};
  for (const [name, { intervalMs, since }] of registry) {
    const staleMs = JOB_STALE_INTERVALS * intervalMs;
    const lastSuccessAt = lastSuccess.get(name) || null;
    const cutoff = toTimestampLocal(nowMs - staleMs);
    // A job this process only just started gets its 5 intervals too (a deploy's /health check
    // must not fail on a success from before the restart)
    const ok = Boolean(lastSuccessAt && lastSuccessAt >= cutoff) || nowMs - since < staleMs;
    jobs[name] = { lastSuccessAt, ok };
  }
  return jobs;
};
