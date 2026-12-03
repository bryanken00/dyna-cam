import { addMinutesLocal, getCurrentTimestampLocal, toTimestampLocal } from "./dateUtils.js";
import { hashToken, randomToken } from "./crypto/tokens.js";
import { playerTokenPair, verifyPlayerToken } from "./playerTokens.js";
import { bookingManageUrl, sessionShareUrl } from "./clips.js";
import { challengeOf } from "./googleSignIn.js";
import { playerPhotoLink } from "./playerPhotos.js";
import crypto from "node:crypto";

/** Constant-time compare of two short strings (as SHA-256 digests, so lengths never leak). */
const sameSecret = (a, b) =>
  crypto.timingSafeEqual(
    crypto.createHash("sha256").update(String(a)).digest(),
    crypto.createHash("sha256").update(String(b)).digest()
  );

/**
 * PLAN-006: player accounts (one per Google account), their sign-in codes and
 * sessions, and the game log.
 *
 * A sign-in: the Google callback calls signInFromGoogle() → a single-use code
 * (60 s, only its SHA-256 stored) in the browser's redirect → the sign-in page
 * trades it with redeemSignInCode() for an access + refresh pair. Refresh
 * tokens rotate on every use; presenting a revoked one again ends every
 * session of that player (it was copied).
 */

const DUPLICATE = "ER_DUP_ENTRY";

/**
 * Find the player for a Google account, or make one, and give them a sign-in code.
 * @param {object} db  req.db
 * Until the player has completed their profile (first sign-in), the names
 * follow Google; after that only the email does. CR-052: the picture is never Google's.
 * @param {{ sub, email, name, givenName, familyName }} identity  from utils/googleSignIn.js
 * @returns {Promise<{ code: string } | { blocked: true }>}
 */
export const signInFromGoogle = async (
  db,
  identity,
  { retried = false, challenge = null, forApp = false } = {}
) => {
  const now = getCurrentTimestampLocal();
  let conn;
  try {
    conn = await db.beginTransaction();
    const [rows] = await conn.execute(
      `SELECT playerId, status FROM players WHERE googleSub = ? LIMIT 1 FOR UPDATE`,
      [identity.sub]
    );
    let playerId;
    if (rows.length > 0) {
      if (rows[0].status !== "Active") {
        await db.rollback(conn);
        return { blocked: true };
      }
      playerId = rows[0].playerId;
      await conn.execute(
        `UPDATE players
         SET email = ?, lastSignInAt = ?, dateUpdated = ?,
             firstName = IF(profileCompletedAt IS NULL, ?, firstName),
             lastName = IF(profileCompletedAt IS NULL, ?, lastName),
             name = IF(profileCompletedAt IS NULL, ?, name)
         WHERE playerId = ?`,
        [
          identity.email,
          now,
          now,
          identity.givenName,
          identity.familyName,
          identity.name,
          playerId,
        ]
      );
    } else {
      const [uuidRow] = await conn.execute(`SELECT UUID() AS id`);
      playerId = uuidRow[0].id;
      await conn.execute(
        `INSERT INTO players
           (playerId, googleSub, email, firstName, lastName, name, lastSignInAt, status,
            dateCreated, dateUpdated)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)`,
        [
          playerId,
          identity.sub,
          identity.email,
          identity.givenName,
          identity.familyName,
          identity.name,
          now,
          now,
          now,
        ]
      );
    }

    const code = randomToken(32);
    await conn.execute(
      `INSERT INTO player_sign_in_codes
         (codeHash, playerId, forApp, challenge, expiresAt, dateCreated, dateUpdated)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      // PLAN-009: the mobile app's challenge — the code then needs its secret.
      // CR-056: `forApp` — its session gets the refresh token in the reply
      [hashToken(code), playerId, forApp ? 1 : 0, challenge, addMinutesLocal(1), now, now]
    );
    await db.commit(conn);
    return { code };
  } catch (err) {
    await db.rollback(conn);
    // Two first sign-ins of one account at the same moment: the other made the row
    if (err?.code === DUPLICATE && !retried) {
      return signInFromGoogle(db, identity, { retried: true, challenge, forApp });
    }
    throw err;
  }
};

/** Store a new refresh token row (inside the caller's transaction). */
const saveRefresh = (conn, playerId, refreshToken, now) =>
  conn.execute(
    `INSERT INTO player_refresh_tokens (jti, playerId, expiresAt, dateCreated, dateUpdated)
     VALUES (?, ?, ?, ?, ?)`,
    [refreshToken.jti, playerId, toTimestampLocal(refreshToken.expiresAt), now, now]
  );

/**
 * Trade a sign-in code for tokens — once, within 60 s, for an Active player.
 * PLAN-009: a code the mobile app started (it has a challenge) also needs the app's
 * secret (`verifier`); without it, or with a wrong one, nothing is given (and the code
 * is still burnt, so a caught redirect can't be retried).
 * @returns {Promise<{ accessToken, refreshToken, app: boolean } | null>} null: used, expired,
 *   unknown. `app`: the mobile app's session (CR-056)
 */
export const redeemSignInCode = async (db, code, verifier = null) => {
  const now = getCurrentTimestampLocal();
  let conn;
  try {
    conn = await db.beginTransaction();
    const [rows] = await conn.execute(
      `SELECT c.playerId, c.challenge, c.forApp, c.expiresAt, c.usedAt, p.status
       FROM player_sign_in_codes c
       JOIN players p ON p.playerId = c.playerId
       WHERE c.codeHash = ?
       LIMIT 1 FOR UPDATE`,
      [hashToken(code)]
    );
    const row = rows[0];
    if (!row || row.usedAt || row.expiresAt <= now || row.status !== "Active") {
      await db.rollback(conn);
      return null;
    }
    await conn.execute(
      `UPDATE player_sign_in_codes SET usedAt = ?, dateUpdated = ? WHERE codeHash = ?`,
      [now, now, hashToken(code)]
    );
    if (row.challenge && (!verifier || !sameSecret(challengeOf(verifier), row.challenge))) {
      await db.commit(conn); // burnt: a caught app redirect is worthless without the secret
      return null;
    }
    const app = Boolean(Number(row.forApp));
    const tokens = playerTokenPair(row.playerId, { app });
    await saveRefresh(conn, row.playerId, tokens.refreshToken, now);
    await db.commit(conn);
    return { ...tokens, app };
  } catch (err) {
    await db.rollback(conn);
    throw err;
  }
};

/** CR-056: was this refresh token made for the mobile app? (A bad token: false.) */
export const isAppRefreshToken = (refreshToken) => {
  try {
    return verifyPlayerToken(refreshToken, "refresh").app === true;
  } catch {
    return false;
  }
};

/**
 * Rotate a refresh token. A revoked one presented again ends every session of
 * that player.
 * @returns {Promise<{ accessToken, refreshToken, app: boolean } | null>} null: sign in again
 */
export const rotateRefreshToken = async (db, refreshToken) => {
  let decoded;
  try {
    decoded = verifyPlayerToken(refreshToken, "refresh");
  } catch {
    return null;
  }
  const now = getCurrentTimestampLocal();
  let conn;
  try {
    conn = await db.beginTransaction();
    const [rows] = await conn.execute(
      `SELECT t.playerId, t.expiresAt, t.revokedAt, p.status
       FROM player_refresh_tokens t
       JOIN players p ON p.playerId = t.playerId
       WHERE t.jti = ? AND t.playerId = ?
       LIMIT 1 FOR UPDATE`,
      [decoded.jti, decoded.sub]
    );
    const row = rows[0];
    if (!row) {
      await db.rollback(conn);
      return null;
    }
    if (row.revokedAt) {
      await conn.execute(
        `UPDATE player_refresh_tokens SET revokedAt = ?, dateUpdated = ?
         WHERE playerId = ? AND revokedAt IS NULL`,
        [now, now, row.playerId]
      );
      await db.commit(conn);
      return null;
    }
    if (row.expiresAt <= now || row.status !== "Active") {
      await db.rollback(conn);
      return null;
    }
    const app = decoded.app === true; // CR-056: an app session stays one
    const tokens = playerTokenPair(row.playerId, { app });
    await conn.execute(
      `UPDATE player_refresh_tokens SET revokedAt = ?, replacedByJti = ?, dateUpdated = ?
       WHERE jti = ?`,
      [now, tokens.refreshToken.jti, now, decoded.jti]
    );
    await saveRefresh(conn, row.playerId, tokens.refreshToken, now);
    await db.commit(conn);
    return { ...tokens, app };
  } catch (err) {
    await db.rollback(conn);
    throw err;
  }
};

/** Sign out: revoke this refresh token (a bad or old one is simply ignored). */
export const revokeRefreshToken = async (db, refreshToken) => {
  let decoded;
  try {
    decoded = verifyPlayerToken(refreshToken, "refresh");
  } catch {
    return;
  }
  const now = getCurrentTimestampLocal();
  await db.query(
    `UPDATE player_refresh_tokens SET revokedAt = ?, dateUpdated = ?
     WHERE jti = ? AND playerId = ? AND revokedAt IS NULL`,
    [now, now, decoded.jti, decoded.sub]
  );
};

/**
 * The player as their pages show them. Until `profileComplete`, the names are
 * Google's (to pre-fill the profile form) and booking is refused.
 */
export const playerView = (player) => ({
  firstName: player.firstName || "",
  middleName: player.middleName || "",
  lastName: player.lastName || "",
  name: player.name,
  email: player.email,
  // CR-052: their own upload, as a signed link — never Google's photo
  photoUrl: playerPhotoLink(player.photoUrl),
  phone: player.phone || null,
  profileComplete: Boolean(player.profileCompletedAt),
});

/** "Ana B. Reyes" style full name, as bookings carry it (≤ 100 chars). */
export const fullName = ({ firstName, middleName, lastName }) =>
  [firstName, middleName, lastName].filter(Boolean).join(" ").slice(0, 100);

/**
 * Save the player's profile (first sign-in, or an edit later) — it is then
 * complete, and Google no longer changes the names.
 * @returns {Promise<object>} the updated row
 */
export const saveProfile = async (db, playerId, { firstName, middleName, lastName, phone }) => {
  const now = getCurrentTimestampLocal();
  await db.query(
    `UPDATE players
     SET firstName = ?, middleName = ?, lastName = ?, name = ?, phone = ?,
         profileCompletedAt = COALESCE(profileCompletedAt, ?), dateUpdated = ?
     WHERE playerId = ? AND status = 'Active'`,
    [
      firstName,
      middleName?.trim() || null,
      lastName,
      fullName({ firstName, middleName, lastName }),
      phone || null,
      now,
      now,
      playerId,
    ]
  );
  const rows = await db.query(
    `SELECT playerId, email, firstName, middleName, lastName, name, photoUrl, phone,
            profileCompletedAt
     FROM players WHERE playerId = ? LIMIT 1`,
    [playerId]
  );
  return rows[0];
};

// ── the game log ────────────────────────────────────────────────────────────

/** Bookings that are still to be played. */
const UPCOMING_STATUSES = ["Pending", "Confirmed", "CheckedIn"];

/**
 * The player's bookings: booked while signed in, or (made before they had an
 * account, PLAN-006 2026-11-26) with their verified Google email — the column's
 * collation makes the match case-insensitive. Expired holds and deleted
 * bookings are left out.
 */
const MINE = `b.status NOT IN ('Deleted', 'Expired')
  AND (b.playerId = ? OR (b.playerId IS NULL AND b.email = ?))`;

const BOOKING_SELECT = `SELECT b.bookingId, b.bookingCode, b.manageToken, b.startAt, b.endAt,
         b.status, b.paymentStatus, b.price, b.orderId, b.holdExpiresAt,
         c.name AS courtName, v.name AS venueName
  FROM bookings b
  JOIN courts c ON c.courtId = b.courtId
  JOIN venues v ON v.venueId = b.venueId`;

/** A booking still waiting for payment whose hold hasn't run out. */
const isOpenHold = (b, now) =>
  b.status === "Pending" && b.paymentStatus === "Unpaid" && Boolean(b.holdExpiresAt) && b.holdExpiresAt > now;

/**
 * CR-057: what paying an open hold costs and by when. Pay charges the whole order (CR-047:
 * one invoice), so a booking of an order is paid with its order's total and earliest hold.
 * → Map of orderId → { total, payBy, bookings }
 */
const openOrderTotals = async (db, rows, now) => {
  const orderIds = [...new Set(rows.filter((b) => b.orderId && isOpenHold(b, now)).map((b) => b.orderId))];
  if (orderIds.length === 0) return new Map();
  const totals = await db.query(
    `SELECT orderId, SUM(price) AS total, MIN(holdExpiresAt) AS payBy, COUNT(*) AS bookings
     FROM bookings
     WHERE orderId IN (${orderIds.map(() => "?").join(", ")})
       AND status = 'Pending' AND paymentStatus = 'Unpaid' AND holdExpiresAt > ?
     GROUP BY orderId`,
    [...orderIds, now]
  );
  return new Map(totals.map((t) => [t.orderId, t]));
};

/** CR-057: `{ total, payBy, bookings, manageToken }` for an open hold, else null. */
const payView = (b, orders, now) => {
  if (!isOpenHold(b, now)) return null;
  const order = b.orderId ? orders.get(b.orderId) : null;
  return {
    total: Number(order ? order.total : b.price),
    payBy: order ? order.payBy : b.holdExpiresAt,
    bookings: order ? Number(order.bookings) : 1,
    // the booking's own link is the credential its page pays with (the player's own data)
    manageToken: b.manageToken,
  };
};

/**
 * CR-057: the signed-in player's open unpaid booking (BUG-042: at most one order, at any
 * venue) for the Book page's banner — or null. No business IDs.
 */
export const openHold = async (db, playerId) => {
  const now = getCurrentTimestampLocal();
  const rows = await db.query(
    `${BOOKING_SELECT}
     WHERE b.playerId = ? AND b.status = 'Pending' AND b.paymentStatus = 'Unpaid'
       AND b.holdExpiresAt IS NOT NULL AND b.holdExpiresAt > ?
     ORDER BY b.startAt ASC
     LIMIT 1`,
    [playerId, now]
  );
  if (rows.length === 0) return null;
  const b = rows[0];
  const pay = payView(b, await openOrderTotals(db, rows, now), now);
  return {
    venueName: b.venueName,
    startAt: b.startAt,
    bookingUrl: bookingManageUrl(b.manageToken),
    ...pay,
  };
};

/**
 * Upcoming bookings (all, soonest first) and one page of past ones (latest
 * first), each with its games. No business IDs: a booking is named by its code.
 */
export const gameLog = async (db, player, { page = 1, limit = 10 } = {}) => {
  const now = getCurrentTimestampLocal();
  const mine = [player.playerId, player.email];
  const upcomingFilter = `b.status IN (${UPCOMING_STATUSES.map(() => "?").join(", ")}) AND b.endAt > ?`;

  const upcoming =
    page === 1
      ? await db.query(
          `${BOOKING_SELECT} WHERE ${MINE} AND ${upcomingFilter} ORDER BY b.startAt ASC LIMIT 50`,
          [...mine, ...UPCOMING_STATUSES, now]
        )
      : [];
  const pastWhere = `${MINE} AND NOT (${upcomingFilter})`;
  const pastArgs = [...mine, ...UPCOMING_STATUSES, now];
  const [{ total }] = await db.query(
    `SELECT COUNT(*) AS total FROM bookings b WHERE ${pastWhere}`,
    pastArgs
  );
  const offset = (page - 1) * limit;
  const past = await db.query(
    `${BOOKING_SELECT} WHERE ${pastWhere} ORDER BY b.startAt DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    pastArgs
  );

  const ids = [...upcoming, ...past].map((b) => b.bookingId);
  const games = ids.length
    ? await db.query(
        `SELECT bookingId, startAt, endAt, status, shareToken, driveUrl, paymentStatus
         FROM recording_sessions
         WHERE bookingId IN (${ids.map(() => "?").join(", ")}) AND status != 'Cancelled'
         ORDER BY startAt ASC`,
        ids
      )
    : [];

  const orders = await openOrderTotals(db, upcoming, now);
  const view = (b) => ({
    bookingCode: b.bookingCode,
    venueName: b.venueName,
    courtName: b.courtName,
    startAt: b.startAt,
    endAt: b.endAt,
    status: b.status,
    paymentStatus: b.paymentStatus,
    price: Number(b.price),
    bookingUrl: bookingManageUrl(b.manageToken),
    // CR-057: Play's "Pay ₱X by h:mm" — null unless it's waiting for payment
    pay: payView(b, orders, now),
    games: games
      .filter((g) => g.bookingId === b.bookingId)
      .map((g) => ({
        startAt: g.startAt,
        endAt: g.endAt,
        status: g.status,
        gameUrl: sessionShareUrl(g.shareToken),
        // A game's Drive folder, once its videos are there (and paid, for an old unpaid game)
        driveUrl: g.status === "Ready" && g.paymentStatus !== "Unpaid" ? g.driveUrl || null : null,
      })),
  });

  return {
    upcoming: upcoming.map(view),
    past: past.map(view),
    pagination: { page, limit, total: Number(total), pages: Math.ceil(Number(total) / limit) },
  };
};
