import { getCurrentTimestampLocal } from "./dateUtils.js";
import { decryptSecret, encryptSecret } from "./crypto/secretBox.js";
import { driveConfigured, revokeToken } from "./googleDrive.js";
import { resendFromBox } from "./boxVideos.js";
import { hoursAgoLocal, MANUAL_DRIVE_DELETE_HOURS } from "./driveKeep.js";
import { DRIVE_DELETE_MAX_ATTEMPTS } from "../jobs/driveCleanup.js";

/**
 * A court's Google Drive connection (CR-001): connect, change, disconnect, and
 * how it is shown. CR-040: the venue's recorder box uploads to it
 * (controllers/v1/device/game-videos.controller.js).
 */

/** The court columns `driveSummary` reads (prefix with the courts alias). */
export const COURT_DRIVE_COLUMNS = (alias = "c") =>
  ["driveRefreshToken", "driveEmail", "driveStatus", "driveProblem", "driveConnectedAt"]
    .map((column) => `${alias}.${column}`)
    .join(", ");

/**
 * The court's Drive as the setup page shows it. Never includes the token.
 * @param {Object} row - a courts row with COURT_DRIVE_COLUMNS
 * @param {Object} [queue] - from `driveQueue`, on the single-court page
 */
export const driveSummary = (row, queue = null) => {
  const connected = Boolean(row.driveRefreshToken);
  return {
    // false: the server has no Google OAuth client — nothing to connect to
    configured: driveConfigured(),
    connected,
    email: connected ? row.driveEmail || null : null,
    // Connected | NeedsReconnect (Google refused the stored sign-in)
    status: connected ? row.driveStatus || "Connected" : null,
    problem: connected ? row.driveProblem || null : null,
    connectedAt: connected ? row.driveConnectedAt || null : null,
    ...(queue ? { queue } : {}),
  };
};

/**
 * CR-065: the court's videos whose copy is in its Drive now (replays and
 * whole-game videos / saves), with when it got there. Needs (courtId, courtId).
 */
const ON_DRIVE = `
  SELECT COALESCE(driveUploadedAt, dateCreated) AS onDriveSince,
         driveDeleteRequestedAt, driveDeleteAttempts
  FROM clips WHERE courtId = ? AND driveStatus = 'Uploaded' AND driveFileId IS NOT NULL
  UNION ALL
  SELECT COALESCE(sv.driveUploadedAt, sv.dateCreated), sv.driveDeleteRequestedAt,
         sv.driveDeleteAttempts
  FROM session_videos sv JOIN recording_sessions s ON s.sessionId = sv.sessionId
  WHERE s.courtId = ? AND sv.driveStatus = 'Uploaded' AND sv.driveFileId IS NOT NULL`;

/**
 * A copy staff asked to delete that's still being worked on (alias-free).
 * One that gave up counts as on the Drive again, so it can be asked for again.
 */
const BEING_DELETED = `(driveDeleteRequestedAt IS NOT NULL
  AND driveDeleteAttempts < ${DRIVE_DELETE_MAX_ATTEMPTS})`;

/**
 * CR-065: what the court's Drive holds — how many copies, how many of them
 * each Delete from Google Drive range would take, and how many are on their
 * way to the trash.
 * @returns {Promise<{ onDrive: number, deleting: number, olderThan: Record<number, number> }>}
 */
const driveHoldings = async (db, courtId) => {
  const ranges = MANUAL_DRIVE_DELETE_HOURS.map(
    (hours) => `SUM(NOT ${BEING_DELETED} AND onDriveSince <= ?) AS h${hours}`
  );
  const [row] = await db.query(
    `SELECT SUM(NOT ${BEING_DELETED}) AS onDrive, SUM(${BEING_DELETED}) AS deleting,
            ${ranges.join(", ")}
     FROM (${ON_DRIVE}) items`,
    [...MANUAL_DRIVE_DELETE_HOURS.map(hoursAgoLocal), courtId, courtId]
  );
  return {
    onDrive: Number(row?.onDrive || 0),
    deleting: Number(row?.deleting || 0),
    olderThan: Object.fromEntries(
      MANUAL_DRIVE_DELETE_HOURS.map((hours) => [hours, Number(row?.[`h${hours}`] || 0)])
    ),
  };
};

/**
 * CR-065 (standalone): staff move the court's Drive copies that have been on
 * the Drive at least `hours` to the Drive's trash. Only flags them —
 * jobs/driveCleanup.js trashes them (with its retries, and waiting while the
 * court needs reconnecting), then each game's folder once it's empty.
 *
 * @param {number} hours - one of MANUAL_DRIVE_DELETE_HOURS
 * @returns {Promise<number>} how many copies were flagged
 */
export const requestDriveDelete = async (db, courtId, hours) => {
  const now = getCurrentTimestampLocal();
  const cutoff = hoursAgoLocal(hours);
  // A copy whose earlier delete gave up starts its attempts again. Single-table
  // UPDATEs set left to right: driveError reads driveDeleteAttempts before it
  // is reset (a multi-table UPDATE wouldn't promise that order).
  const SET = `
    driveError = IF(driveDeleteAttempts >= ${DRIVE_DELETE_MAX_ATTEMPTS}, NULL, driveError),
    driveDeleteAttempts = IF(driveDeleteAttempts >= ${DRIVE_DELETE_MAX_ATTEMPTS}, 0, driveDeleteAttempts),
    driveDeleteRequestedAt = ?, dateUpdated = ?`;
  const DUE = `driveStatus = 'Uploaded' AND driveFileId IS NOT NULL
    AND COALESCE(driveUploadedAt, dateCreated) <= ?
    AND (driveDeleteRequestedAt IS NULL OR driveDeleteAttempts >= ${DRIVE_DELETE_MAX_ATTEMPTS})`;

  const clips = await db.query(`UPDATE clips SET ${SET} WHERE courtId = ? AND ${DUE}`, [
    now,
    now,
    courtId,
    cutoff,
  ]);
  const videos = await db.query(
    `UPDATE session_videos SET ${SET}
     WHERE sessionId IN (SELECT sessionId FROM recording_sessions WHERE courtId = ?) AND ${DUE}`,
    [now, now, courtId, cutoff]
  );
  return (clips.affectedRows || 0) + (videos.affectedRows || 0);
};

/**
 * Upload counts for one court: waiting, given up, and the latest upload —
 * and (CR-065) what its Drive holds, from `driveHoldings`.
 * @returns {Promise<{ waiting: number, failed: number, lastUploadedAt: string|null, lastError: string|null, onDrive: number, deleting: number, olderThan: Record<number, number> }>}
 */
export const driveQueue = async (db, courtId) => {
  // Replays (clips) and whole-game videos (CR-003) of the court, together
  const ITEMS = `
    SELECT driveStatus, driveUploadedAt, driveError, dateUpdated
    FROM clips WHERE courtId = ? AND driveStatus IS NOT NULL AND status != 'Deleted'
    UNION ALL
    SELECT sv.driveStatus, sv.driveUploadedAt, sv.driveError, sv.dateUpdated
    FROM session_videos sv JOIN recording_sessions s ON s.sessionId = sv.sessionId
    WHERE s.courtId = ? AND sv.driveStatus IS NOT NULL AND sv.status != 'Deleted'`;
  const [counts] = await db.query(
    `SELECT
       SUM(driveStatus IN ('Pending','Uploading')) AS waiting,
       SUM(driveStatus = 'Failed') AS failed,
       MAX(driveUploadedAt) AS lastUploadedAt
     FROM (${ITEMS}) items`,
    [courtId, courtId]
  );
  // The latest reason an upload is being retried or gave up
  const errors = await db.query(
    `SELECT driveError FROM (${ITEMS}) items
     WHERE driveError IS NOT NULL AND driveStatus IN ('Pending','Failed')
     ORDER BY dateUpdated DESC LIMIT 1`,
    [courtId, courtId]
  );
  return {
    waiting: Number(counts?.waiting || 0),
    failed: Number(counts?.failed || 0),
    lastUploadedAt: counts?.lastUploadedAt || null,
    lastError: errors[0]?.driveError || null,
    ...(await driveHoldings(db, courtId)),
  };
};

/**
 * Revoke a court's old sign-in at Google — unless another court still uses
 * the same Google account (revoking ends the account's whole grant to Dyna
 * Cam, which would cut that court off too).
 */
const releaseGrant = async (db, storedToken, email) => {
  const token = decryptSecret(storedToken);
  if (!token) return;
  if (email) {
    const others = await db.query(
      `SELECT 1 FROM courts
       WHERE driveEmail = ? AND driveRefreshToken IS NOT NULL AND status != 'Deleted'
       LIMIT 1`,
      [email]
    );
    if (others.length > 0) return;
  }
  await revokeToken(token);
};

/**
 * Connect (or change) a court's Google account.
 * Same account as before: the court's Drive folder is kept. Another account:
 * a new folder is made on the next upload. Clips waiting for Drive go to the
 * account connected now; files already uploaded stay where they are (their
 * links keep working).
 *
 * @returns {Promise<boolean>} false when the court no longer exists
 */
export const connectCourtDrive = async (db, { courtId, accountId, refreshToken, email }) => {
  const now = getCurrentTimestampLocal();
  let conn;
  let previous;
  try {
    conn = await db.beginTransaction();
    const [rows] = await conn.execute(
      `SELECT c.driveRefreshToken, c.driveEmail
       FROM courts c
       JOIN venues v ON v.venueId = c.venueId AND v.status != 'Deleted'
       WHERE c.courtId = ? AND c.status != 'Deleted'
       LIMIT 1 FOR UPDATE`,
      [courtId]
    );
    if (rows.length === 0) {
      await db.rollback(conn);
      return false;
    }
    previous = rows[0];
    const sameAccount =
      Boolean(email) && Boolean(previous.driveEmail) && previous.driveEmail === email;
    await conn.execute(
      `UPDATE courts
       SET driveRefreshToken = ?, driveEmail = ?,
           driveFolderId = IF(?, driveFolderId, NULL),
           driveStatus = 'Connected', driveProblem = NULL,
           driveConnectedAt = ?, driveConnectedBy = ?, dateUpdated = ?
       WHERE courtId = ?`,
      [encryptSecret(refreshToken), email, sameAccount, now, accountId, now, courtId]
    );
    // Clips held while the court needed reconnecting (or still waiting) go now
    await conn.execute(
      `UPDATE clips SET driveNextAttemptAt = NULL
       WHERE courtId = ? AND driveStatus = 'Pending'`,
      [courtId]
    );
    await conn.execute(
      `UPDATE session_videos sv JOIN recording_sessions s ON s.sessionId = sv.sessionId
       SET sv.driveNextAttemptAt = NULL
       WHERE s.courtId = ? AND sv.driveStatus = 'Pending'`,
      [courtId]
    );
    // CR-040: videos the venue box kept because this court had no usable Drive
    // go to it now — the box still has them and sends them
    await resendFromBox((sql, params) => conn.execute(sql, params), { courtId });
    await db.commit(conn);
  } catch (err) {
    await db.rollback(conn);
    throw err;
  }

  // A different account replaced the old one: give the old grant back. The same
  // account: its new token supersedes the old (revoking would end both).
  if (previous.driveRefreshToken && previous.driveEmail !== email) {
    await releaseGrant(db, previous.driveRefreshToken, previous.driveEmail);
  }
  return true;
};

/**
 * Disconnect a court's Google account. Clips still waiting are Skipped (they
 * stay on the server as before); uploaded files stay in that Drive.
 * @returns {Promise<boolean>} false when the court does not exist
 */
export const disconnectCourtDrive = async (db, courtId) => {
  const rows = await db.query(
    `SELECT c.driveRefreshToken, c.driveEmail
     FROM courts c
     JOIN venues v ON v.venueId = c.venueId AND v.status != 'Deleted'
     WHERE c.courtId = ? AND c.status != 'Deleted'
     LIMIT 1`,
    [courtId]
  );
  if (rows.length === 0) return false;

  const now = getCurrentTimestampLocal();
  await db.query(
    `UPDATE courts
     SET driveRefreshToken = NULL, driveEmail = NULL, driveFolderId = NULL, driveStatus = NULL,
         driveProblem = NULL, driveConnectedAt = NULL, driveConnectedBy = NULL, dateUpdated = ?
     WHERE courtId = ? AND status != 'Deleted'`,
    [now, courtId]
  );
  await db.query(
    `UPDATE clips
     SET driveStatus = 'Skipped', driveError = 'Google Drive was disconnected',
         driveNextAttemptAt = NULL
     WHERE courtId = ? AND driveStatus = 'Pending'`,
    [courtId]
  );
  await db.query(
    `UPDATE session_videos sv JOIN recording_sessions s ON s.sessionId = sv.sessionId
     SET sv.driveStatus = 'Skipped', sv.driveError = 'Google Drive was disconnected',
         sv.driveNextAttemptAt = NULL
     WHERE s.courtId = ? AND sv.driveStatus = 'Pending'`,
    [courtId]
  );
  if (rows[0].driveRefreshToken) {
    await releaseGrant(db, rows[0].driveRefreshToken, rows[0].driveEmail);
  }
  return true;
};


