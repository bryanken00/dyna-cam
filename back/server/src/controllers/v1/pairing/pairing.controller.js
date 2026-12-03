import express from "express";
import { openGameEnd } from "../../../utils/sessions.js";
import { catchAsync, validateBody } from "../../../utils/catchAsync.js";
import { getCurrentTimestampLocal } from "../../../utils/dateUtils.js";
import { ERROR_CODES } from "../../../utils/APIError.js";
import { logger } from "../../../../config/logger.js";
import { dynamicLimiter } from "../../../middlewares/rateLimiter.js";
import { noIdempotencyCache } from "../../../middlewares/idempotency.middleware.js";
import { hashToken, randomToken } from "../../../utils/crypto/tokens.js";
import { findLivePairingCode, markPairingCodeUsed } from "../../../utils/pairing.js";
import { loadDeviceSession, toDeviceSession } from "../../../utils/sessionDevices.js";
import { enrollDeviceSchema, pairAppSchema } from "../../../validators/pairing.validator.js";
import { getClientKey } from "../../../utils/rateLimiterService.js";

/**
 * Pairing (PLAN-002) — mounted at /api/v1/pair with NO login: the 6-digit key
 * is the credential, once.
 *
 *   POST /app      a session device redeems a session key → its token (shown once)
 *   POST /enroll   a recorder box enrols with its company's enroll key → its token
 *                  (Phase I; PLAN-008 phase F: the key is per company, from the back office)
 *
 * Guessing: a key is single-use and lives 10 minutes; each client (IP, or IPv6 /64)
 * gets RATE_LIMIT_PAIR_POINTS tries per minute and RATE_LIMIT_PAIR_HOURLY_POINTS per
 * hour, and after PAIR_CLIENT_MAX_FAILURES wrong keys within 10 minutes that client
 * is paused until they age out. BUG-043: the pause is per client — an attacker can
 * no longer stop pairing for everyone — and /app and /enroll count separately.
 * PAIR_MAX_FAILURES wrong keys from everyone within 10 minutes is only an alarm
 * (an error log line), never a stop.
 */
const router = express.Router();

const perMinute = dynamicLimiter({
  points: parseInt(process.env.RATE_LIMIT_PAIR_POINTS || "5", 10),
  duration: 60,
  keyGenerator: (req) => `pair-min:${getClientKey(req)}`,
  message: "Too many pairing attempts — wait a minute and try again.",
});
const perHour = dynamicLimiter({
  points: parseInt(process.env.RATE_LIMIT_PAIR_HOURLY_POINTS || "20", 10),
  duration: 3600,
  keyGenerator: (req) => `pair-hour:${getClientKey(req)}`,
  message: "Too many pairing attempts from this network — try again later.",
});

// Wrong keys per client, per kind (in memory — the API runs as one process)
const FAILURE_WINDOW_MS = 10 * 60 * 1000;
const CLIENT_MAX_FAILURES = parseInt(process.env.PAIR_CLIENT_MAX_FAILURES || "10", 10);
const ALARM_FAILURES = parseInt(process.env.PAIR_MAX_FAILURES || "100", 10);
const MAX_TRACKED_CLIENTS = 10_000;
const failures = { APP: new Map(), ENROLL: new Map() }; // client → timestamps
let everyone = []; // every wrong key, for the alarm only
let alarmedAt = 0;

const recent = (list, now) => list.filter((at) => at > now - FAILURE_WINDOW_MS);

const clientFailures = (kind, client, now = Date.now()) => {
  const list = recent(failures[kind].get(client) || [], now);
  if (list.length) failures[kind].set(client, list);
  else failures[kind].delete(client);
  return list.length;
};

const countFailure = (kind, client) => {
  const now = Date.now();
  const map = failures[kind];
  if (map.size >= MAX_TRACKED_CLIENTS) {
    // Keep memory bounded: drop clients whose wrong keys have aged out, then the oldest
    for (const key of map.keys()) clientFailures(kind, key, now);
    while (map.size >= MAX_TRACKED_CLIENTS) map.delete(map.keys().next().value);
  }
  map.set(client, [...recent(map.get(client) || [], now), now]);
  everyone = [...recent(everyone, now), now];
  if (everyone.length >= ALARM_FAILURES && now - alarmedAt > FAILURE_WINDOW_MS) {
    alarmedAt = now;
    logger.error("Pairing: many wrong keys from many clients — someone may be guessing", {
      wrongKeys: everyone.length,
      minutes: FAILURE_WINDOW_MS / 60_000,
    });
  }
};

/** 429 for a client with too many wrong keys of this kind lately; everyone else goes on. */
const pairingPaused = (kind) => (req, res, next) => {
  if (clientFailures(kind, getClientKey(req)) >= CLIENT_MAX_FAILURES) {
    return res.sendError(
      "Too many wrong keys from this network. Wait a few minutes and try again.",
      null,
      429,
      ERROR_CODES.RATE_LIMIT_EXCEEDED
    );
  }
  next();
};

/** CR-056: a right key, but the venue's company is suspended — nothing new is paired. */
const companySuspended = (res) =>
  res.sendError(
    "This venue can't pair new devices right now — its DGSports account is suspended.",
    null,
    403,
    ERROR_CODES.COMPANY_SUSPENDED
  );

const wrongKey = (req, res, kind) => {
  countFailure(kind, getClientKey(req));
  logger.warn("Pairing: wrong or expired key", { kind, ip: req.ip });
  return res.sendError(
    "That pairing key is wrong or has expired. Ask for a new one in the Admin portal.",
    null,
    400,
    ERROR_CODES.INVALID_INPUT
  );
};

/**
 * POST /app — pair a phone/tablet to the session its key belongs to (Phase E)
 */
router.post(
  "/app",
  pairingPaused("APP"),
  perMinute,
  perHour,
  validateBody(pairAppSchema),
  catchAsync(async (req, res) => {
    const { code, platform, appVersion } = req.body;
    const now = getCurrentTimestampLocal();

    let conn;
    let result = null;
    let suspended = false;
    try {
      conn = await req.db.beginTransaction();
      const key = await findLivePairingCode(conn, { code, kind: "APP" });
      // CR-056: a suspended company pairs no new device (its key stays unused); a device
      // already paired keeps its game until that game ends
      const [company] = key
        ? await conn.execute(
            `SELECT co.status FROM venues v JOIN companies co ON co.companyId = v.companyId
             WHERE v.venueId = ? LIMIT 1`,
            [key.venueId]
          )
        : [[]];
      suspended = Boolean(key) && company[0]?.status !== "Active";
      if (!key || suspended) {
        await req.db.rollback(conn);
      } else {
        const [uuidRow] = await conn.execute(`SELECT UUID() as id`);
        const pairedAppId = uuidRow[0].id;
        const token = `dca_${randomToken(32)}`;
        await conn.execute(
          `INSERT INTO paired_apps
             (pairedAppId, venueId, sessionId, name, tokenHash, platform, appVersion, lastSeenAt,
              status, dateCreated, dateUpdated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)`,
          [
            pairedAppId,
            key.venueId,
            key.sessionId,
            key.name,
            hashToken(token),
            platform || null,
            appVersion || null,
            now,
            now,
            now,
          ]
        );
        await markPairingCodeUsed(conn, key.pairingCodeId, pairedAppId);
        // CR-005: the first device on a waiting game starts the recording now.
        // Later devices find it Recording and change nothing.
        await conn.execute(
          `UPDATE recording_sessions
           SET status = 'Recording', startAt = ?, endAt = ?, dateUpdated = ?
           WHERE sessionId = ? AND status = 'Waiting'`,
          [now, openGameEnd(), now, key.sessionId]
        );
        await req.db.commit(conn);
        result = { token, key, pairedAppId };
      }
    } catch (err) {
      await req.db.rollback(conn);
      throw err;
    }

    if (suspended) return companySuspended(res);
    if (!result) return wrongKey(req, res, "APP");

    noIdempotencyCache(res); // the token must never sit in the cache table
    const session = await loadDeviceSession(req.db, result.key.sessionId);
    return res.sendSuccess(
      "This device is paired to the session",
      {
        token: result.token,
        device: { pairedAppId: result.pairedAppId, name: result.key.name },
        session: toDeviceSession(session),
      },
      201
    );
  })
);

/**
 * POST /enroll — a recorder box set up from its .env (PLAN-002 Phase I):
 * { enrollKey, venueId, name?, agentVersion? } → its own token, once.
 * The key never travels again; the box keeps the token in DATA_DIR/device.json.
 *
 * PLAN-008 phase F: the key is a company's (back office → company → Generate enroll
 * key; stored only as its SHA-256). It's found by that hash among Active companies,
 * and the venue must be an Active venue of THAT company. Any other case — no such
 * key, a turned-off or regenerated one, another company's venue, an unknown venue —
 * gets the same refusal, so the reply never tells which part was wrong. CR-056: the
 * right key and venue of a suspended company get 403 COMPANY_SUSPENDED instead, which a
 * box retries every 5 minutes (a 400 would make it give up for good). The per-client limits and the per-client failure pause apply.
 */
router.post(
  "/enroll",
  pairingPaused("ENROLL"),
  perMinute,
  perHour,
  validateBody(enrollDeviceSchema),
  catchAsync(async (req, res) => {
    const { enrollKey, venueId, name, agentVersion } = req.body;

    const now = getCurrentTimestampLocal();
    let conn;
    let result = null;
    let suspended = false;
    try {
      conn = await req.db.beginTransaction();
      // One lookup by the key's hash: the venue, only if it's an Active venue of the
      // Active company that key belongs to
      const [venues] = await conn.execute(
        `SELECT v.venueId, v.name, co.status AS companyStatus
         FROM companies co
         INNER JOIN venues v ON v.companyId = co.companyId AND v.venueId = ? AND v.status = 'Active'
         WHERE co.enrollKeyHash = ? AND co.status IN ('Active', 'Suspended')
         LIMIT 1`,
        [venueId, hashToken(enrollKey)]
      );
      // CR-056: the right key for a suspended company → 403 (the box tries again every
      // 5 min and enrols once the company is active again), never a final refusal
      suspended = venues.length > 0 && venues[0].companyStatus !== "Active";
      if (venues.length === 0 || suspended) {
        await req.db.rollback(conn);
      } else {
        const [uuidRow] = await conn.execute(`SELECT UUID() as id`);
        const deviceId = uuidRow[0].id;
        const token = `dcb_${randomToken(32)}`;
        const boxName = name || "Recorder box";
        await conn.execute(
          `INSERT INTO devices
             (deviceId, venueId, name, tokenHash, lastSeenAt, agentVersion, status, dateCreated,
              dateUpdated)
           VALUES (?, ?, ?, ?, ?, ?, 'Active', ?, ?)`,
          [deviceId, venueId, boxName, hashToken(token), now, agentVersion || null, now, now]
        );
        await req.db.commit(conn);
        result = { token, deviceId, name: boxName, venue: venues[0] };
      }
    } catch (err) {
      await req.db.rollback(conn);
      throw err;
    }

    if (suspended) return companySuspended(res);
    if (!result) {
      countFailure("ENROLL", getClientKey(req));
      logger.warn("Recorder box enrolment refused", { ip: req.ip });
      return res.sendError(
        "That enrol key or venue isn't accepted",
        null,
        400,
        ERROR_CODES.INVALID_INPUT
      );
    }

    noIdempotencyCache(res); // the token must never sit in the cache table
    logger.info("Recorder box enrolled", { deviceId: result.deviceId, venueId });
    return res.sendSuccess(
      "This recorder box is enrolled",
      {
        token: result.token,
        device: { deviceId: result.deviceId, name: result.name },
        venue: { venueId: result.venue.venueId, name: result.venue.name },
      },
      201
    );
  })
);

/** For tests: forget the global failure count. */
export const resetPairingFailures = () => {
  failures = [];
};

export default router;
