import { ERROR_CODES } from "../utils/APIError.js";
import { getCurrentTimestampLocal } from "../utils/dateUtils.js";
import { hashToken } from "../utils/crypto/tokens.js";

/**
 * Recorder-box authentication for /api/v1/device/*.
 *
 * A box sends `Authorization: Device <token>` — the token the Admin portal
 * showed once when the box was added. Only an Active box of a live venue gets
 * through; it is attached as `req.device` = { deviceId, venueId, name }.
 * Every authenticated request also counts as a sign of life (lastSeenAt).
 *
 * The device can only ever act on its own venue: every device route scopes its
 * queries to `req.device.venueId`.
 *
 * CR-056: `req.device.companyActive` — false while the venue's company is suspended.
 * The box still gets through (a 401 would un-enrol it, BUG-037): it finishes what is in
 * progress, and the routes that would start new work answer 403 COMPANY_SUSPENDED
 * (`refuseIfSuspended`), which the box takes as "pause and poll slowly".
 */
export const requireDevice = async (req, res, next) => {
  try {
    const header = req.get("authorization") || "";
    const [scheme, token] = header.split(" ");
    if (scheme !== "Device" || !token) {
      return res.status(401).json({
        success: false,
        message: "Recorder box token required",
        code: ERROR_CODES.TOKEN_INVALID,
      });
    }

    const rows = await req.db.query(
      `SELECT d.deviceId, d.venueId, d.name, co.status AS companyStatus
       FROM devices d
       JOIN venues v ON v.venueId = d.venueId AND v.status != 'Deleted'
       JOIN companies co ON co.companyId = v.companyId
       WHERE d.tokenHash = ? AND d.status = 'Active'
       LIMIT 1`,
      [hashToken(token)]
    );
    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "This recorder box is not registered or has been revoked",
        code: ERROR_CODES.TOKEN_INVALID,
      });
    }

    const { companyStatus, ...device } = rows[0];
    req.device = { ...device, companyActive: companyStatus === "Active" };
    await req.db.query(`UPDATE devices SET lastSeenAt = ? WHERE deviceId = ?`, [
      getCurrentTimestampLocal(),
      req.device.deviceId,
    ]);
    next();
  } catch (err) {
    next(err);
  }
};

/** CR-056: the answer to a suspended company's box asking for new work (never a 401). */
export const SUSPENDED_RETRY_SECONDS = 300;
export const companySuspendedReply = (res) => {
  res.set("Retry-After", String(SUSPENDED_RETRY_SECONDS));
  return res.status(403).json({
    success: false,
    message:
      "This venue's company is suspended on DGSports — the box finishes what it has and takes nothing new",
    code: ERROR_CODES.COMPANY_SUSPENDED,
    data: null,
  });
};

export default requireDevice;
