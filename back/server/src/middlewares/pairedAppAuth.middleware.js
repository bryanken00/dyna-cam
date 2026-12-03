import { ERROR_CODES } from "../utils/APIError.js";
import { getCurrentTimestampLocal } from "../utils/dateUtils.js";
import { hashToken } from "../utils/crypto/tokens.js";
import { secondsAgoLocal } from "../utils/clips.js";
import { deviceExpired } from "../utils/sessionDevices.js";

/**
 * Session device authentication for /api/v1/app/* (PLAN-002 Phase E).
 *
 * The device sends `Authorization: App <token>` — the token it got once when it
 * redeemed a session's 6-digit pairing key. It works while its session is to
 * come or recording, and for SESSION_DEVICE_GRACE_MINUTES after it ends (to
 * keep showing the download QR). After that, when staff cancel the session or
 * unpair the device, the device is revoked and gets 401 TOKEN_INVALID.
 *
 * `req.pairedApp` = { pairedAppId, venueId, sessionId, name }. Every route is
 * scoped to `req.pairedApp.sessionId`.
 *
 * A 401 with TOKEN_INVALID is the only answer the app treats as "unpaired";
 * anything else (network errors, 5xx) keeps the device paired.
 *
 * CR-056: while the venue's company is suspended, a device whose game is recording
 * (or has ended, for its download QR) keeps working until it is unpaired as usual;
 * one whose game hasn't started gets 403 COMPANY_SUSPENDED (never a 401 — it stays
 * paired, and works again once the company is active).
 */
const unpaired = (res, message) =>
  res.status(401).json({ success: false, message, code: ERROR_CODES.TOKEN_INVALID });

export const requirePairedApp = async (req, res, next) => {
  try {
    const [scheme, token] = (req.get("authorization") || "").split(" ");
    if (scheme !== "App" || !token) {
      return unpaired(res, "This device is not paired");
    }

    const rows = await req.db.query(
      `SELECT pa.pairedAppId, pa.venueId, pa.sessionId, pa.name, pa.lastSeenAt,
              s.status AS sessionStatus, s.endAt AS sessionEndAt, co.status AS companyStatus
       FROM paired_apps pa
       JOIN venues v ON v.venueId = pa.venueId AND v.status != 'Deleted'
       JOIN companies co ON co.companyId = v.companyId
       JOIN recording_sessions s ON s.sessionId = pa.sessionId
       WHERE pa.tokenHash = ? AND pa.status = 'Active'
       LIMIT 1`,
      [hashToken(token)]
    );
    if (rows.length === 0) {
      return unpaired(res, "This device was unpaired — ask for a new pairing key");
    }

    const { lastSeenAt, sessionStatus, sessionEndAt, companyStatus, ...pairedApp } = rows[0];
    const now = getCurrentTimestampLocal();
    if (deviceExpired({ status: sessionStatus, endAt: sessionEndAt })) {
      await req.db.query(
        `UPDATE paired_apps SET status = 'Revoked', dateUpdated = ?
         WHERE pairedAppId = ? AND status = 'Active'`,
        [now, pairedApp.pairedAppId]
      );
      return unpaired(res, "The session has ended — this device is unpaired");
    }

    if (companyStatus !== "Active" && ["Waiting", "Scheduled"].includes(sessionStatus)) {
      return res.status(403).json({
        success: false,
        message: "This venue isn't starting new games right now",
        code: ERROR_CODES.COMPANY_SUSPENDED,
      });
    }

    req.pairedApp = pairedApp;

    // A sign of life, at most once a minute (devices poll the session often)
    if (!lastSeenAt || lastSeenAt < secondsAgoLocal(60)) {
      await req.db.query(`UPDATE paired_apps SET lastSeenAt = ? WHERE pairedAppId = ?`, [
        now,
        pairedApp.pairedAppId,
      ]);
    }
    next();
  } catch (err) {
    next(err);
  }
};

export default requirePairedApp;
