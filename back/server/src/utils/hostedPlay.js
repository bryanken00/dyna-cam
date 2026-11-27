import { getCurrentTimestampLocal, moment } from "./dateUtils.js";
import { hashToken, randomToken } from "./crypto/tokens.js";
import { cancelSignupRow, LIVE_SIGNUP } from "./openPlay.js";
import { SKILL_LEVELS } from "./venueFacts.js";

/**
 * PLAN-009 — a player hosts Open Play on their own court booking.
 *
 * Rules: the booking is the host's (bookings.playerId), Confirmed and paid
 * (or free), at least HOST_MIN_MINUTES long, and not over yet. The session
 * takes the booking's window on its court; several of the host's bookings at
 * one venue with the same window make one session on several courts. The
 * booking already holds the court, so the session writes no court block —
 * it's linked to its bookings (play_session_bookings).
 *
 * Money: the fee (pricePerHead) is paid to the host at the court, outside the
 * system, so every spot is Free here.
 *
 * Joining is a request: the spot is `Requested` (it takes no place) until the
 * host confirms it (→ Confirmed, if there's room) or declines it (→ Declined).
 *
 * Locks: each booking's court row, then the booking (the order every booking
 * writer uses), then the session.
 */

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";
const FORMAT = "YYYY-MM-DD HH:mm:ss";
export const HOST_MIN_MINUTES = 180;

const fail = (status, message) => ({ ok: false, status, message });
const minutesOf = (b) =>
  moment.tz(b.endAt, FORMAT, TIMEZONE).diff(moment.tz(b.startAt, FORMAT, TIMEZONE), "minutes");

/** A booking's key on the player's pages (no business ID). */
export const bookingKey = (bookingId) => hashToken(`host-booking:${bookingId}`).slice(0, 16);
const BOOKING_KEY_SQL = (alias) => `LEFT(SHA2(CONCAT('host-booking:', ${alias}.bookingId), 256), 16)`;

/** Why a booking (row with venue/court names) can't host now — null: it can. */
const hostProblem = (b, playerId, now) => {
  if (!b || b.playerId !== playerId) return "That isn't one of your bookings";
  if (b.status === "Pending" && b.paymentStatus === "Unpaid") return "Pay for the booking first";
  if (b.status !== "Confirmed") return "Only a confirmed booking can host Open Play";
  if (!["Paid", "Free"].includes(b.paymentStatus)) return "Pay for the booking first";
  if (b.endAt <= now) return "That booking is over";
  if (minutesOf(b) < HOST_MIN_MINUTES) return `Open Play needs a booking of at least ${HOST_MIN_MINUTES / 60} hours`;
  if (b.hostingSessionId) return "That booking already hosts Open Play";
  return null;
};

const BOOKING_COLUMNS = `b.bookingId, b.playerId, b.venueId, b.courtId, b.startAt, b.endAt, b.status, b.paymentStatus,
  c.name AS courtName, v.name AS venueName,
  (SELECT ps.playSessionId FROM play_session_bookings psb
   JOIN play_sessions ps ON ps.playSessionId = psb.playSessionId AND ps.status = 'Scheduled'
   WHERE psb.bookingId = b.bookingId LIMIT 1) AS hostingSessionId`;

/** The player's bookings that could host Open Play now (soonest first). */
export const hostableBookings = async (db, playerId, now = getCurrentTimestampLocal()) => {
  const rows = await db.query(
    `SELECT ${BOOKING_COLUMNS}
     FROM bookings b
     JOIN courts c ON c.courtId = b.courtId
     JOIN venues v ON v.venueId = b.venueId AND v.status = 'Active'
     WHERE b.playerId = ? AND b.status = 'Confirmed' AND b.paymentStatus IN ('Paid', 'Free') AND b.endAt > ?
     ORDER BY b.startAt ASC, c.name ASC`,
    [playerId, now]
  );
  return rows
    .filter((b) => !hostProblem(b, playerId, now))
    .map((b) => ({
      key: bookingKey(b.bookingId),
      venueName: b.venueName,
      courtName: b.courtName,
      startAt: b.startAt,
      endAt: b.endAt,
      minutes: minutesOf(b),
      // Bookings with the same venue and window can go into one session together
      group: `${b.venueId}|${b.startAt}|${b.endAt}`,
    }));
};

const levelProblem = ({ minLevel, maxLevel }) =>
  minLevel && maxLevel && SKILL_LEVELS.indexOf(minLevel) > SKILL_LEVELS.indexOf(maxLevel)
    ? fail(400, "The lowest level must come before the highest")
    : null;

/**
 * Host a session on the player's bookings (by key).
 * @param {Object} fields - { title, description, minLevel, maxLevel, capacity, pricePerHead } (validated)
 * @returns {Promise<{ ok: true, playSessionId, playToken } | { ok: false, status, message }>}
 */
export const createHostedSession = async (conn, { playerId, bookingKeys, fields, now }) => {
  const levels = levelProblem(fields);
  if (levels) return levels;
  const keys = [...new Set(bookingKeys)];
  const [peek] = await conn.execute(
    `SELECT b.bookingId, b.courtId FROM bookings b
     WHERE b.playerId = ? AND ${BOOKING_KEY_SQL("b")} IN (${keys.map(() => "?").join(", ")})`,
    [playerId, ...keys]
  );
  if (peek.length !== keys.length) return fail(404, "That isn't one of your bookings");
  // Court rows first, then the bookings — the order every booking writer uses
  for (const courtId of [...new Set(peek.map((p) => p.courtId))].sort()) {
    await conn.execute(`SELECT courtId FROM courts WHERE courtId = ? FOR UPDATE`, [courtId]);
  }
  const [bookings] = await conn.execute(
    `SELECT ${BOOKING_COLUMNS}
     FROM bookings b JOIN courts c ON c.courtId = b.courtId JOIN venues v ON v.venueId = b.venueId
     WHERE b.bookingId IN (${peek.map(() => "?").join(", ")}) FOR UPDATE`,
    peek.map((p) => p.bookingId)
  );
  for (const b of bookings) {
    const problem = hostProblem(b, playerId, now);
    if (problem) return fail(409, `${b.courtName}: ${problem}`);
  }
  const first = bookings[0];
  if (bookings.some((b) => b.venueId !== first.venueId || b.startAt !== first.startAt || b.endAt !== first.endAt)) {
    return fail(400, "Pick bookings at one venue with the same start and end");
  }
  if (fields.capacity > bookings.length * 8) {
    return fail(400, `${bookings.length === 1 ? "One court" : `${bookings.length} courts`} take at most ${bookings.length * 8} players`);
  }

  const [uuid] = await conn.execute(`SELECT UUID() AS id`);
  const playSessionId = uuid[0].id;
  const playToken = randomToken();
  await conn.execute(
    `INSERT INTO play_sessions
       (playSessionId, venueId, hostPlayerId, playToken, kind, title, description, startAt, endAt, minLevel, maxLevel,
        capacity, pricePerHead, status, dateCreated, dateUpdated)
     VALUES (?, ?, ?, ?, 'OpenPlay', ?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled', ?, ?)`,
    [
      playSessionId,
      first.venueId,
      playerId,
      playToken,
      fields.title,
      fields.description || null,
      first.startAt,
      first.endAt,
      fields.minLevel || null,
      fields.maxLevel || null,
      fields.capacity,
      fields.pricePerHead,
      now,
      now,
    ]
  );
  for (const b of bookings) {
    await conn.execute(`INSERT INTO play_session_courts (playSessionId, courtId) VALUES (?, ?)`, [playSessionId, b.courtId]);
    // A booking that hosted a session that was cancelled hosts again: its old link goes
    await conn.execute(
      `DELETE psb FROM play_session_bookings psb
       JOIN play_sessions ps ON ps.playSessionId = psb.playSessionId AND ps.status != 'Scheduled'
       WHERE psb.bookingId = ?`,
      [b.bookingId]
    );
    await conn.execute(`INSERT INTO play_session_bookings (playSessionId, bookingId) VALUES (?, ?)`, [playSessionId, b.bookingId]);
  }
  return { ok: true, playSessionId, playToken };
};

/** The host's own session (locked), or null. */
export const lockHostedSession = async (conn, { playToken, playerId }) => {
  const [rows] = await conn.execute(
    `SELECT * FROM play_sessions WHERE playToken = ? AND hostPlayerId = ? AND status != 'Deleted' LIMIT 1 FOR UPDATE`,
    [playToken, playerId]
  );
  return rows[0] || null;
};

/** The host changes their session: name, notes, levels, cap (never below the spots taken), fee. */
export const updateHostedSession = async (conn, { session, fields, now }) => {
  if (session.status !== "Scheduled" || session.endAt <= now) return fail(409, "This session can't be changed any more");
  const levels = levelProblem(fields);
  if (levels) return levels;
  const [counts] = await conn.execute(
    `SELECT (SELECT COUNT(*) FROM play_signups ps WHERE ps.playSessionId = ? AND ${LIVE_SIGNUP}) AS taken,
            (SELECT COUNT(*) FROM play_session_courts WHERE playSessionId = ?) AS courts`,
    [session.playSessionId, now, session.playSessionId]
  );
  const { taken, courts } = counts[0];
  if (fields.capacity < Number(taken)) return fail(409, `${taken} players have joined — the cap can't be lower than that`);
  if (fields.capacity > Number(courts) * 8) return fail(400, `Your courts take at most ${Number(courts) * 8} players`);
  await conn.execute(
    `UPDATE play_sessions SET title = ?, description = ?, minLevel = ?, maxLevel = ?, capacity = ?, pricePerHead = ?,
       dateUpdated = ? WHERE playSessionId = ?`,
    [
      fields.title,
      fields.description || null,
      fields.minLevel || null,
      fields.maxLevel || null,
      fields.capacity,
      fields.pricePerHead,
      now,
      session.playSessionId,
    ]
  );
  return { ok: true };
};

/**
 * Cancel a hosted session (the host, staff, or its booking was cancelled): every
 * live spot is cancelled. Nothing to refund — the fee was never in the system.
 * @returns {Promise<string[]>} the cancelled spots' IDs (to email)
 */
export const cancelHostedSession = async (conn, { session, reason, by, now }) => {
  await conn.execute(
    `UPDATE play_sessions SET status = 'Cancelled', cancelledAt = ?, cancelReason = ?, dateUpdated = ? WHERE playSessionId = ?`,
    [now, reason, now, session.playSessionId]
  );
  const [spots] = await conn.execute(
    `SELECT * FROM play_signups WHERE playSessionId = ? AND status IN ('Pending', 'Requested', 'Confirmed', 'CheckedIn') FOR UPDATE`,
    [session.playSessionId]
  );
  for (const signup of spots) await cancelSignupRow(conn, { signup, venueId: session.venueId, by, now });
  return spots.map((s) => s.playSignupId);
};

/** Why this player can't ask to join this session (session row locked) — null: they can. */
export const hostedJoinProblem = async (conn, session, playerId) => {
  if (!session.hostPlayerId) return null;
  if (session.hostPlayerId === playerId) return "You're hosting this session";
  const [rows] = await conn.execute(
    `SELECT 1 FROM play_signups WHERE playSessionId = ? AND playerId = ? AND status = 'Requested' LIMIT 1`,
    [session.playSessionId, playerId]
  );
  return rows.length ? "You've already asked to join — the host will confirm" : null;
};

/**
 * The host answers a request (session row already locked): confirm it while
 * there's room, or decline it.
 * @returns {Promise<{ ok: true, playSignupId } | { ok: false, status, message }>}
 */
export const answerRequest = async (conn, { session, signupCode, accept, now }) => {
  if (session.status !== "Scheduled" || session.endAt <= now) return fail(409, "This session is already over or cancelled");
  const [rows] = await conn.execute(
    `SELECT * FROM play_signups WHERE playSessionId = ? AND signupCode = ? AND status = 'Requested' LIMIT 1 FOR UPDATE`,
    [session.playSessionId, signupCode]
  );
  const spot = rows[0];
  if (!spot) return fail(404, "That request isn't open any more");
  if (accept) {
    const [counts] = await conn.execute(
      `SELECT COUNT(*) AS n FROM play_signups ps WHERE ps.playSessionId = ? AND ${LIVE_SIGNUP}`,
      [session.playSessionId, now]
    );
    if (Number(counts[0].n) >= session.capacity) {
      return fail(409, "Your session is full — raise the cap or take someone off first");
    }
  }
  await conn.execute(`UPDATE play_signups SET status = ?, dateUpdated = ? WHERE playSignupId = ?`, [
    accept ? "Confirmed" : "Declined",
    now,
    spot.playSignupId,
  ]);
  return { ok: true, playSignupId: spot.playSignupId };
};

/**
 * Inside a booking's cancel (after its row is locked): the Open Play it hosts is
 * cancelled too. → the cancelled spots' IDs (to email after commit).
 */
export const cancelSessionsOfBooking = async (conn, { bookingId, now }) => {
  const [rows] = await conn.execute(
    `SELECT ps.* FROM play_session_bookings psb
     JOIN play_sessions ps ON ps.playSessionId = psb.playSessionId AND ps.status = 'Scheduled'
     WHERE psb.bookingId = ? FOR UPDATE`,
    [bookingId]
  );
  const spots = [];
  for (const session of rows) {
    spots.push(...(await cancelHostedSession(conn, { session, reason: "The host's court booking was cancelled", by: "System", now })));
  }
  return spots;
};

/** Does this booking host a Scheduled Open Play session? (a moved booking would leave it behind) */
export const bookingHostsSession = async (conn, bookingId) => {
  const [rows] = await conn.execute(
    `SELECT 1 FROM play_session_bookings psb
     JOIN play_sessions ps ON ps.playSessionId = psb.playSessionId AND ps.status = 'Scheduled'
     WHERE psb.bookingId = ? LIMIT 1`,
    [bookingId]
  );
  return rows.length > 0;
};
