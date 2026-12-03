import express from "express";
import { catchAsync, validateBody, validateParams, validateQuery } from "../../../utils/catchAsync.js";
import { ERROR_CODES } from "../../../utils/APIError.js";
import { getCurrentTimestampLocal, moment } from "../../../utils/dateUtils.js";
import { dynamicLimiter } from "../../../middlewares/rateLimiter.js";
import { requirePlayer } from "../../../middlewares/playerAuth.middleware.js";
import { venuePaysOnline } from "../../../utils/companyPayments.js";
import { runPaymentFollowUps } from "../../../utils/bookingPayments.js";
import { openPlayUrl } from "../../../utils/clips.js";
import {
  cancelSignupRow,
  firstName,
  insertSignup,
  isClubMember,
  joinProblem,
  LIVE_SIGNUP,
  liveSpots,
  lockSession,
  playerSpot,
  sessionState,
  spotHoldUntil,
} from "../../../utils/openPlay.js";
import { openPlayCheckout, resumePlayCheckout } from "../../../utils/playPayments.js";
import {
  answerRequest,
  cancelHostedSession,
  createHostedSession,
  HOST_MIN_MINUTES,
  hostableBookings,
  hostedJoinProblem,
  lockHostedSession,
  updateHostedSession,
} from "../../../utils/hostedPlay.js";
import { sendPlayEmail } from "../../../utils/openPlayEmails.js";
import { notifyPlaySpot } from "../../../utils/playerNotifications.js";
import { loadQueue, playerQueueView } from "../../../utils/openPlayGames.js";
import {
  hostSessionSchema,
  hostSignupParamsSchema,
  playerSignupsQuerySchema,
  playTokenParamsSchema,
  signupCodeParamsSchema,
  updateHostedSchema,
} from "../../../validators/open-play.validator.js";
import { getClientKey } from "../../../utils/rateLimiterService.js";
import { payBodySchema } from "../../../validators/public.validator.js";

/**
 * PLAN-009 phase C — a signed-in player's Open Play (mounted at /api/v1/player/play,
 * `Authorization: Player <token>`). Only ever the caller's own spots.
 *
 *   POST /sessions/:playToken/join      take a spot → { signupCode, status, checkoutUrl }
 *                                       (free: Confirmed; paid: held for its checkout;
 *                                       player-hosted: Requested, until the host answers)
 *   GET  /signups?when=upcoming|past    my spots
 *   POST /signups/:signupCode/pay       the spot's checkout (again)
 *   GET  /signups/:signupCode/queue     PLAN-009 phase D: my place in line, or my game
 *                                       (court, partner, opponents — first names only)
 *   GET  /hostable-bookings             PLAN-009: my bookings that can host Open Play (≥ 3 h, paid)
 *   POST /hosted · GET /hosted · GET|PUT /hosted/:playToken · POST /hosted/:playToken/cancel
 *   POST /hosted/:playToken/signups/:signupCode/remove|confirm|decline
 *                                       — host Open Play on my booking; the fee
 *                                       is paid to me at the court, outside the system
 *   POST /signups/:signupCode/cancel    give the spot up — a paid one up to the venue's
 *                                       cut-off (refunded), an unpaid or free one until it starts
 */
const router = express.Router();

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";
const FORMAT = "YYYY-MM-DD HH:mm:ss";

const joinLimiter = dynamicLimiter({
  points: parseInt(process.env.RATE_LIMIT_PUBLIC_BOOK_POINTS || "5", 10),
  duration: 60,
  keyGenerator: (req) => `play-join:${req.player?.playerId || getClientKey(req)}`,
  message: "Too many tries — wait a minute and try again.",
});

/** A new spot's status: asked of the host (PLAN-009), held for its checkout, or in. */
const joinStatus = (session, price) => {
  if (session.hostPlayerId) return "Requested";
  return price > 0 ? "Pending" : "Confirmed";
};

/** The latest a paid spot can be cancelled (with a refund): the venue's cut-off before the start. */
const cancelBy = (session) =>
  moment.tz(session.startAt, FORMAT, TIMEZONE).subtract(session.cancelCutoffHours ?? 24, "hours").format(FORMAT);

/** Why this spot can't be cancelled by the player now (null: it can). */
const cancelProblem = (spot, session, now) => {
  // PLAN-009: a request to a player-hosted session can be withdrawn any time
  if (spot.status === "Requested") return null;
  if (!["Pending", "Confirmed"].includes(spot.status)) {
    return spot.status === "CheckedIn" ? "You're checked in — ask the venue" : "This spot is already cancelled";
  }
  if (spot.status === "Pending") return null;
  if (session.startAt <= now) return "The session has started — ask the venue";
  if (spot.paymentStatus === "Paid" && cancelBy(session) <= now) {
    return `It's too late to cancel for a refund — the venue's cut-off is ${session.cancelCutoffHours} hours before the start`;
  }
  return null;
};

router.post(
  "/sessions/:playToken/join",
  requirePlayer,
  joinLimiter,
  validateParams(playTokenParamsSchema),
  validateBody(payBodySchema),
  catchAsync(async (req, res) => {
    // PLAN-012: the method picked on our page (a TLPE company's checkout needs one)
    const method = req.body.paymentMethod || null;
    if (!req.player.profileCompletedAt) {
      return res.sendError("Complete your profile before joining", null, 409, ERROR_CODES.PROFILE_INCOMPLETE);
    }
    const now = getCurrentTimestampLocal();
    const { playerId, email, phone } = req.player;
    let conn;
    let joined;
    let resume = null;
    try {
      conn = await req.db.beginTransaction();
      const session = await lockSession(conn, { playToken: req.params.playToken });
      const refusal = joinProblem(session, now);
      if (refusal) {
        await req.db.rollback(conn);
        return res.sendError(refusal.message, refusal.status);
      }
      // PLAN-009 phase F: a club's session takes its Active members only
      if (session.clubId && !(await isClubMember(conn, session.clubId, playerId))) {
        const [club] = await conn.execute(`SELECT name FROM clubs WHERE clubId = ?`, [session.clubId]);
        await req.db.rollback(conn);
        return res.sendError(`This session is for members of ${club[0]?.name || "a club"} — join the club first`, 403);
      }
      // PLAN-009: a player-hosted session — joining asks the host
      const hostRefusal = await hostedJoinProblem(conn, session, playerId);
      if (hostRefusal) {
        await req.db.rollback(conn);
        return res.sendError(hostRefusal, 409);
      }
      const mine = await playerSpot(conn, session.playSessionId, playerId, now);
      if (mine) {
        await req.db.rollback(conn);
        if (mine.status === "Pending") {
          resume = mine;
        } else {
          return res.sendError("You're already in this session", 409);
        }
      } else {
        if ((await liveSpots(conn, session.playSessionId, now)) >= session.capacity) {
          await req.db.rollback(conn);
          return res.sendError("This session is full", 409);
        }
        // PLAN-009: a player-hosted session's fee is paid to the host at the court — not here
        const price = session.hostPlayerId ? 0 : Number(session.pricePerHead);
        // CR-046: pay first to take a spot — the company's own Xendit (PLAN-008)
        if (price > 0 && !(await venuePaysOnline(conn, session.venueId))) {
          await req.db.rollback(conn);
          return res.sendError("Online payment isn't available here — please ask the venue", 409);
        }
        joined = await insertSignup(conn, {
          playSessionId: session.playSessionId,
          playerId,
          email,
          phone,
          price,
          paymentStatus: price > 0 ? "Unpaid" : "Free",
          status: joinStatus(session, price),
          holdExpiresAt: price > 0 ? spotHoldUntil(session, now) : null,
          now,
        });
        joined.paid = price > 0;
        joined.requested = Boolean(session.hostPlayerId);
        await req.db.commit(conn);
      }
    } catch (err) {
      await req.db.rollback(conn);
      throw err;
    }

    if (resume) {
      const checkout = await resumePlayCheckout(req.db, resume.playSignupId, { method });
      if (!checkout.ok) return res.sendError(checkout.message, null, checkout.status, checkout.code);
      return res.sendSuccess("Your spot is held — pay to keep it", {
        signupCode: resume.signupCode,
        status: checkout.paid ? "Confirmed" : "Pending",
        checkoutUrl: checkout.checkoutUrl || null,
      });
    }
    if (joined.requested) {
      // The host hears of it by email and in the app
      await sendPlayEmail(req.db, joined.playSignupId, "JoinRequest");
      await notifyPlaySpot(req.db, joined.playSignupId, "JoinRequest");
      return res.sendSuccess(
        "Asked to join — the host will confirm",
        { signupCode: joined.signupCode, status: "Requested", checkoutUrl: null },
        201
      );
    }
    if (!joined.paid) {
      await sendPlayEmail(req.db, joined.playSignupId, "Confirmed");
      return res.sendSuccess("You're in", { signupCode: joined.signupCode, status: "Confirmed", checkoutUrl: null }, 201);
    }
    const checkout = await openPlayCheckout(req.db, joined.playSignupId, { method });
    if (!checkout.ok) {
      // No checkout, no hold: the spot goes back at once
      await req.db.query(
        `UPDATE play_signups SET status = 'Expired', dateUpdated = ? WHERE playSignupId = ? AND status = 'Pending'`,
        [getCurrentTimestampLocal(), joined.playSignupId]
      );
      return res.sendError(checkout.message, null, checkout.status, checkout.code);
    }
    return res.sendSuccess(
      "Your spot is held — pay to keep it",
      { signupCode: joined.signupCode, status: "Pending", checkoutUrl: checkout.checkoutUrl },
      201
    );
  })
);

router.get(
  "/signups",
  requirePlayer,
  validateQuery(playerSignupsQuerySchema),
  catchAsync(async (req, res) => {
    const now = getCurrentTimestampLocal();
    const upcoming = req.query.when === "upcoming";
    const rows = await req.db.query(
      `SELECT ps.playSignupId, ps.signupCode, ps.status, ps.paymentStatus, ps.price, ps.holdExpiresAt, ps.checkedInAt,
              s.playToken, s.kind, s.title, s.startAt, s.endAt, s.status AS sessionStatus, v.name AS venueName,
              hp.name AS hostName,
              v.cancelCutoffHours,
              (SELECT GROUP_CONCAT(c.name ORDER BY c.name SEPARATOR ', ')
               FROM play_session_courts pc JOIN courts c ON c.courtId = pc.courtId
               WHERE pc.playSessionId = s.playSessionId) AS courts
       FROM play_signups ps
       JOIN play_sessions s ON s.playSessionId = ps.playSessionId AND s.status != 'Deleted'
       JOIN venues v ON v.venueId = s.venueId
       LEFT JOIN players hp ON hp.playerId = s.hostPlayerId
       WHERE ps.playerId = ?
         AND ${
           upcoming
             ? `s.endAt > ? AND s.status = 'Scheduled' AND (${LIVE_SIGNUP} OR ps.status = 'Requested')`
             : `(s.endAt <= ? OR s.status = 'Cancelled' OR ps.status IN ('Cancelled', 'Expired', 'Declined'))`
         }
       ORDER BY s.startAt ${upcoming ? "ASC" : "DESC"}
       LIMIT 50`,
      upcoming ? [req.player.playerId, now, now] : [req.player.playerId, now]
    );
    // PLAN-009 phase D: the games each past spot played (partner, opponents, score)
    const games = upcoming ? new Map() : await finishedGames(req.db, rows.map((r) => r.playSignupId));
    return res.sendSuccess("Your Open Play", {
      spots: rows.map((r) => ({
        ...(upcoming ? {} : { games: games.get(r.playSignupId) || [] }),
        signupCode: r.signupCode,
        status: r.status,
        paymentStatus: r.paymentStatus,
        price: Number(r.price),
        holdExpiresAt: r.status === "Pending" ? r.holdExpiresAt : null,
        session: {
          key: r.playToken,
          url: openPlayUrl(r.playToken),
          kind: r.kind,
          title: r.title,
          startAt: r.startAt,
          endAt: r.endAt,
          state: sessionState({ ...r, status: r.sessionStatus }, now),
          venueName: r.venueName,
          courts: r.courts || "",
          // PLAN-009: hosted by a player (first name)
          host: r.hostName ? firstName(r.hostName) : null,
        },
        cancelBy: r.paymentStatus === "Paid" ? cancelBy(r) : null,
      })),
    });
  })
);

/**
 * The Done games of these spots → Map spotId → [{ partners, opponents, scoreFor, scoreAgainst, won }]
 * (first names only; a game without a score has nulls and won: null).
 */
const finishedGames = async (db, signupIds) => {
  const result = new Map();
  if (!signupIds.length) return result;
  const rows = await db.query(
    `SELECT mine.playSignupId AS mineId, mine.team AS myTeam, g.playGameId, g.scoreA, g.scoreB, g.endedAt,
            other.playSignupId AS otherId, other.team AS otherTeam, COALESCE(p.name, su.walkInName) AS otherName
     FROM play_game_players mine
     JOIN play_games g ON g.playGameId = mine.playGameId AND g.status = 'Done'
     JOIN play_game_players other ON other.playGameId = g.playGameId AND other.playSignupId != mine.playSignupId
     JOIN play_signups su ON su.playSignupId = other.playSignupId
     LEFT JOIN players p ON p.playerId = su.playerId
     WHERE mine.playSignupId IN (${signupIds.map(() => "?").join(", ")})
     ORDER BY g.endedAt ASC, g.id ASC, other.id ASC`,
    signupIds
  );
  const byGame = new Map();
  for (const r of rows) {
    const k = `${r.mineId}|${r.playGameId}`;
    if (!byGame.has(k)) {
      const mineA = r.myTeam === "A";
      const scoreFor = mineA ? r.scoreA : r.scoreB;
      const scoreAgainst = mineA ? r.scoreB : r.scoreA;
      const game = {
        partners: [],
        opponents: [],
        scoreFor,
        scoreAgainst,
        won: scoreFor === null || scoreAgainst === null ? null : scoreFor > scoreAgainst,
      };
      byGame.set(k, game);
      if (!result.has(r.mineId)) result.set(r.mineId, []);
      result.get(r.mineId).push(game);
    }
    byGame.get(k)[r.otherTeam === r.myTeam ? "partners" : "opponents"].push(firstName(r.otherName));
  }
  return result;
};

/** The caller's spot by code, with its session row locked first (inside `conn`). */
const lockMySpot = async (conn, req) => {
  const [peek] = await conn.execute(
    `SELECT playSessionId FROM play_signups WHERE signupCode = ? AND playerId = ? AND status != 'Deleted' LIMIT 1`,
    [req.params.signupCode, req.player.playerId]
  );
  if (!peek.length) return null;
  const [sessions] = await conn.execute(
    `SELECT s.*, v.cancelCutoffHours FROM play_sessions s JOIN venues v ON v.venueId = s.venueId
     WHERE s.playSessionId = ? LIMIT 1 FOR UPDATE`,
    [peek[0].playSessionId]
  );
  const [spots] = await conn.execute(
    `SELECT * FROM play_signups WHERE signupCode = ? AND playerId = ? LIMIT 1 FOR UPDATE`,
    [req.params.signupCode, req.player.playerId]
  );
  return spots[0] ? { spot: spots[0], session: sessions[0] } : null;
};

router.get(
  "/signups/:signupCode/queue",
  requirePlayer,
  validateParams(signupCodeParamsSchema),
  catchAsync(async (req, res) => {
    const rows = await req.db.query(
      `SELECT su.playSignupId, su.playSessionId, s.status, s.startAt, s.endAt, s.queuePaused
       FROM play_signups su JOIN play_sessions s ON s.playSessionId = su.playSessionId
       WHERE su.signupCode = ? AND su.playerId = ? AND su.status != 'Deleted' AND s.status != 'Deleted' LIMIT 1`,
      [req.params.signupCode, req.player.playerId]
    );
    if (!rows.length) return res.sendError("Spot not found", 404);
    const now = getCurrentTimestampLocal();
    const state = await loadQueue(req.db, rows[0].playSessionId);
    return res.sendSuccess("Queue", {
      queue: {
        ...playerQueueView(state, rows[0].playSignupId),
        session: sessionState(rows[0], now),
        paused: Boolean(rows[0].queuePaused),
      },
    });
  })
);

router.post(
  "/signups/:signupCode/pay",
  requirePlayer,
  validateParams(signupCodeParamsSchema),
  validateBody(payBodySchema),
  catchAsync(async (req, res) => {
    const rows = await req.db.query(
      `SELECT playSignupId FROM play_signups WHERE signupCode = ? AND playerId = ? AND status != 'Deleted' LIMIT 1`,
      [req.params.signupCode, req.player.playerId]
    );
    if (!rows.length) return res.sendError("Spot not found", 404);
    const checkout = await resumePlayCheckout(req.db, rows[0].playSignupId, { method: req.body.paymentMethod || null });
    if (!checkout.ok) return res.sendError(checkout.message, null, checkout.status, checkout.code);
    return res.sendSuccess(checkout.paid ? "Paid" : "Checkout", {
      paid: Boolean(checkout.paid),
      checkoutUrl: checkout.checkoutUrl || null,
    });
  })
);

router.post(
  "/signups/:signupCode/cancel",
  requirePlayer,
  validateParams(signupCodeParamsSchema),
  catchAsync(async (req, res) => {
    const now = getCurrentTimestampLocal();
    let conn;
    let followUp;
    let playSignupId;
    let wasRequest = false;
    try {
      conn = await req.db.beginTransaction();
      const found = await lockMySpot(conn, req);
      if (!found) {
        await req.db.rollback(conn);
        return res.sendError("Spot not found", 404);
      }
      const problem = cancelProblem(found.spot, found.session, now);
      if (problem) {
        await req.db.rollback(conn);
        return res.sendError(problem, 409);
      }
      playSignupId = found.spot.playSignupId;
      wasRequest = found.spot.status === "Requested";
      followUp = await cancelSignupRow(conn, {
        signup: found.spot,
        venueId: found.session.venueId,
        by: "Player",
        now,
      });
      await req.db.commit(conn);
    } catch (err) {
      await req.db.rollback(conn);
      throw err;
    }
    const money = await runPaymentFollowUps(req.db, followUp, { reason: "CANCELLATION" });
    if (!wasRequest) await sendPlayEmail(req.db, playSignupId, "Cancelled");
    return res.sendSuccess(wasRequest ? "Request withdrawn" : "Spot cancelled", { refunded: money.refunded, refundFailed: money.failed });
  })
);

// ── PLAN-009: a player hosts Open Play on their own booking ─────────────────

router.get(
  "/hostable-bookings",
  requirePlayer,
  catchAsync(async (req, res) =>
    res.sendSuccess("Bookings you can host on", {
      bookings: await hostableBookings(req.db, req.player.playerId),
      minHours: HOST_MIN_MINUTES / 60,
    })
  )
);

router.post(
  "/hosted",
  requirePlayer,
  joinLimiter,
  validateBody(hostSessionSchema),
  catchAsync(async (req, res) => {
    if (!req.player.profileCompletedAt) {
      return res.sendError("Complete your profile first", null, 409, ERROR_CODES.PROFILE_INCOMPLETE);
    }
    const now = getCurrentTimestampLocal();
    const { bookingKeys, ...fields } = req.body;
    let conn;
    let made;
    try {
      conn = await req.db.beginTransaction();
      made = await createHostedSession(conn, { playerId: req.player.playerId, bookingKeys, fields, now });
      if (!made.ok) {
        await req.db.rollback(conn);
        return res.sendError(made.message, made.status);
      }
      await req.db.commit(conn);
    } catch (err) {
      await req.db.rollback(conn);
      throw err;
    }
    return res.sendSuccess("You're hosting Open Play", { playToken: made.playToken, url: openPlayUrl(made.playToken) }, 201);
  })
);

router.get(
  "/hosted",
  requirePlayer,
  catchAsync(async (req, res) => {
    const now = getCurrentTimestampLocal();
    const rows = await req.db.query(
      `SELECT s.playToken, s.title, s.startAt, s.endAt, s.status, s.capacity, s.pricePerHead, v.name AS venueName,
              (SELECT COUNT(*) FROM play_signups ps WHERE ps.playSessionId = s.playSessionId AND ${LIVE_SIGNUP}) AS taken,
              (SELECT COUNT(*) FROM play_signups rq WHERE rq.playSessionId = s.playSessionId AND rq.status = 'Requested') AS requests
       FROM play_sessions s JOIN venues v ON v.venueId = s.venueId
       WHERE s.hostPlayerId = ? AND s.status != 'Deleted'
       ORDER BY s.endAt > ? DESC, s.startAt ASC LIMIT 50`,
      [now, req.player.playerId, now]
    );
    return res.sendSuccess("Sessions you host", {
      sessions: rows.map((r) => ({
        key: r.playToken,
        title: r.title,
        startAt: r.startAt,
        endAt: r.endAt,
        state: sessionState(r, now),
        venueName: r.venueName,
        capacity: r.capacity,
        taken: Number(r.taken),
        requests: Number(r.requests),
        fee: Number(r.pricePerHead),
      })),
    });
  })
);

/** The host's own session: its players and the requests to join, by full name and level, to run it. */
router.get(
  "/hosted/:playToken",
  requirePlayer,
  validateParams(playTokenParamsSchema),
  catchAsync(async (req, res) => {
    const [session] = await req.db.query(
      `SELECT playSessionId, playToken, title, description, minLevel, maxLevel, capacity, pricePerHead, status, startAt, endAt
       FROM play_sessions WHERE playToken = ? AND hostPlayerId = ? AND status != 'Deleted' LIMIT 1`,
      [req.params.playToken, req.player.playerId]
    );
    if (!session) return res.sendError("Session not found", 404);
    const players = await req.db.query(
      `SELECT su.signupCode, su.status, su.dateCreated, COALESCE(p.name, su.walkInName) AS name, sp.skillLevel
       FROM play_signups su
       LEFT JOIN players p ON p.playerId = su.playerId
       LEFT JOIN player_sports sp ON sp.playerId = su.playerId AND sp.sport = 'Pickleball' AND sp.status = 'Active'
       WHERE su.playSessionId = ? AND su.status IN ('Requested', 'Confirmed', 'CheckedIn')
       ORDER BY su.dateCreated ASC, su.id ASC`,
      [session.playSessionId]
    );
    const { playSessionId: _id, ...view } = session;
    const person = (p) => ({ signupCode: p.signupCode, name: p.name, level: p.skillLevel || null });
    return res.sendSuccess("Your session", {
      session: { ...view, key: session.playToken, pricePerHead: Number(session.pricePerHead), state: sessionState(session, getCurrentTimestampLocal()) },
      players: players.filter((p) => p.status !== "Requested").map(person),
      requests: players.filter((p) => p.status === "Requested").map((p) => ({ ...person(p), askedAt: p.dateCreated })),
    });
  })
);

/**
 * Run a write on the host's own session (locked). The action may return
 * `tell: [{ id, email?, notice? }]` — after the commit each spot gets that
 * email (sendPlayEmail kind) and app notice (notifyPlaySpot kind).
 */
const hostAction = (action) =>
  catchAsync(async (req, res) => {
    const now = getCurrentTimestampLocal();
    let conn;
    let done;
    try {
      conn = await req.db.beginTransaction();
      const session = await lockHostedSession(conn, { playToken: req.params.playToken, playerId: req.player.playerId });
      if (!session) {
        await req.db.rollback(conn);
        return res.sendError("Session not found", 404);
      }
      done = await action(conn, { req, session, now });
      if (done?.ok === false) {
        await req.db.rollback(conn);
        return res.sendError(done.message, done.status);
      }
      await req.db.commit(conn);
    } catch (err) {
      await req.db.rollback(conn);
      throw err;
    }
    for (const t of done?.tell || []) {
      if (t.email) await sendPlayEmail(req.db, t.id, t.email);
      if (t.notice) await notifyPlaySpot(req.db, t.id, t.notice);
    }
    return res.sendSuccess(done?.message || "Saved", {});
  });

router.put(
  "/hosted/:playToken",
  requirePlayer,
  validateParams(playTokenParamsSchema),
  validateBody(updateHostedSchema),
  hostAction((conn, { req, session, now }) => updateHostedSession(conn, { session, fields: req.body, now }))
);

router.post(
  "/hosted/:playToken/cancel",
  requirePlayer,
  validateParams(playTokenParamsSchema),
  hostAction(async (conn, { session, now }) => {
    if (session.status !== "Scheduled" || session.endAt <= now) return { ok: false, status: 409, message: "This session is already over or cancelled" };
    const ids = await cancelHostedSession(conn, { session, reason: "The host cancelled it", by: "Staff", now });
    return {
      message: "Session cancelled — your court booking stays yours",
      tell: ids.map((id) => ({ id, email: "Cancelled", notice: "Cancelled" })),
    };
  })
);

router.post(
  "/hosted/:playToken/signups/:signupCode/remove",
  requirePlayer,
  validateParams(hostSignupParamsSchema),
  hostAction(async (conn, { req, session, now }) => {
    const [rows] = await conn.execute(
      `SELECT * FROM play_signups WHERE playSessionId = ? AND signupCode = ? AND status IN ('Confirmed', 'CheckedIn') FOR UPDATE`,
      [session.playSessionId, req.params.signupCode]
    );
    if (!rows.length) return { ok: false, status: 404, message: "That player isn't in your session" };
    await cancelSignupRow(conn, { signup: rows[0], venueId: session.venueId, by: "Staff", now });
    return { message: "Removed from your session", tell: [{ id: rows[0].playSignupId, email: "Cancelled", notice: "Removed" }] };
  })
);

// PLAN-009: the host answers a request to join
router.post(
  "/hosted/:playToken/signups/:signupCode/confirm",
  requirePlayer,
  validateParams(hostSignupParamsSchema),
  hostAction(async (conn, { req, session, now }) => {
    const done = await answerRequest(conn, { session, signupCode: req.params.signupCode, accept: true, now });
    if (!done.ok) return done;
    return { message: "Confirmed — they're in", tell: [{ id: done.playSignupId, email: "Confirmed", notice: "Confirmed" }] };
  })
);

router.post(
  "/hosted/:playToken/signups/:signupCode/decline",
  requirePlayer,
  validateParams(hostSignupParamsSchema),
  hostAction(async (conn, { req, session, now }) => {
    const done = await answerRequest(conn, { session, signupCode: req.params.signupCode, accept: false, now });
    if (!done.ok) return done;
    return { message: "Declined", tell: [{ id: done.playSignupId, email: "Declined", notice: "Declined" }] };
  })
);

export default router;
