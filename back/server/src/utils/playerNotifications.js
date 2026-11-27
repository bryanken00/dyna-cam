import { logger } from "../../config/logger.js";
import { getCurrentTimestampLocal, moment } from "./dateUtils.js";
import { firstName } from "./openPlay.js";

/**
 * PLAN-009 — what a player is told in the app (the bell in the player app).
 * One row per notice in player_notifications: a kind, a title, a line, and the
 * player-app path it opens. Written after the commit of the request that causes
 * it and never fails it, the same way emails go.
 */

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";
const FORMAT = "YYYY-MM-DD HH:mm:ss";
const local = (value) => moment.tz(value, FORMAT, TIMEZONE);

/** Add a notice for a player. Never throws. */
export const notifyPlayer = async (db, { playerId, kind, title, body = null, link = null }) => {
  if (!playerId) return false;
  try {
    const now = getCurrentTimestampLocal();
    const [uuid] = await db.query(`SELECT UUID() AS id`);
    await db.query(
      `INSERT INTO player_notifications (notificationId, playerId, kind, title, body, link, status, dateCreated, dateUpdated)
       VALUES (?, ?, ?, ?, ?, ?, 'Active', ?, ?)`,
      [uuid.id, playerId, kind, title.slice(0, 200), body ? body.slice(0, 500) : null, link, now, now]
    );
    return true;
  } catch (err) {
    logger.error("Player notification failed", { playerId, kind, error: err.message });
    return false;
  }
};

/**
 * An Open Play spot's notice. To the host: JoinRequest. To the spot's player:
 * Confirmed (by the host), Declined, Removed (taken off), Cancelled (the session).
 * Never throws.
 * @param {"JoinRequest"|"Confirmed"|"Declined"|"Removed"|"Cancelled"} kind
 */
export const notifyPlaySpot = async (db, playSignupId, kind) => {
  try {
    const [s] = await db.query(
      `SELECT su.playerId, COALESCE(p.name, su.walkInName) AS playerName, s.playToken, s.title, s.startAt, s.endAt,
              s.hostPlayerId, s.cancelReason, hp.name AS hostName
       FROM play_signups su
       JOIN play_sessions s ON s.playSessionId = su.playSessionId
       LEFT JOIN players p ON p.playerId = su.playerId
       LEFT JOIN players hp ON hp.playerId = s.hostPlayerId
       WHERE su.playSignupId = ? LIMIT 1`,
      [playSignupId]
    );
    if (!s) return false;
    const when = `${local(s.startAt).format("ddd, MMM D")}, ${local(s.startAt).format("h:mm A")}`;
    const link = `/open-play/${s.playToken}`;
    const host = firstName(s.hostName) || "The host";
    const notice = {
      JoinRequest: () => ({
        playerId: s.hostPlayerId,
        title: `${firstName(s.playerName) || "A player"} asked to join ${s.title}`,
        body: `${when} — confirm or decline.`,
      }),
      Confirmed: () => ({ playerId: s.playerId, title: `${host} confirmed you for ${s.title}`, body: `See you on ${when}.` }),
      Declined: () => ({ playerId: s.playerId, title: `${host} couldn't fit you in`, body: `${s.title}, ${when}.` }),
      Removed: () => ({ playerId: s.playerId, title: `You're off the list for ${s.title}`, body: `${when}.` }),
      Cancelled: () => ({
        playerId: s.playerId,
        title: `${s.title} was cancelled`,
        body: s.cancelReason ? `${when} — ${s.cancelReason}` : `${when}.`,
      }),
    }[kind]?.();
    if (!notice?.playerId) return false;
    return notifyPlayer(db, { ...notice, kind: `OpenPlay${kind}`, link });
  } catch (err) {
    logger.error("Open Play notification failed", { playSignupId, kind, error: err.message });
    return false;
  }
};
