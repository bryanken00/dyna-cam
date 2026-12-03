import express from "express";

import { logger } from "../../../../config/logger.js";
import { dynamicLimiter } from "../../../middlewares/rateLimiter.js";
import { catchAsync, validateBody } from "../../../utils/catchAsync.js";
import { alertError, errorKind, scrubText } from "../../../utils/errorAlerts.js";
import { deviceErrorSchema } from "../../../validators/device-errors.validator.js";

/**
 * CR-055: a recorder box reports its own serious errors (no Sentry on the box,
 * no new box dependency). Mounted at /api/v1/device/errors behind `requireDevice`,
 * so only an enrolled, Active box of a live venue gets here — `req.device` is it.
 *
 *   POST /   { scope, message, count?, agentVersion? }  → 202
 *
 * The message was masked on the box (camera passwords, stream keys, tokens) and is
 * scrubbed again here (utils/errorAlerts.js scrubText). It is written to the log
 * with the box's venue and company, and sent as a Discord alert — at most one per
 * box + error kind per 10 minutes. Rate-limited per box
 * (RATE_LIMIT_DEVICE_ERRORS_POINTS an hour, default 60).
 */

const router = express.Router();

const errorsLimiter = dynamicLimiter({
  points: parseInt(process.env.RATE_LIMIT_DEVICE_ERRORS_POINTS || "60", 10) || 60,
  duration: 3600,
  keyGenerator: (req) => `device-errors:${req.device.deviceId}`,
  message: "Too many error reports from this recorder box",
});

router.post(
  "/",
  errorsLimiter,
  validateBody(deviceErrorSchema),
  catchAsync(async (req, res) => {
    const { scope, count, agentVersion } = req.body;
    const message = scrubText(req.body.message, 1000);
    const [venue] = await req.db.query(
      `SELECT name, companyId FROM venues WHERE venueId = ? LIMIT 1`,
      [req.device.venueId]
    );

    logger.error("Recorder box error", {
      deviceId: req.device.deviceId,
      venueId: req.device.venueId,
      companyId: venue?.companyId,
      box: req.device.name,
      scope,
      boxMessage: message,
      count: count || 1,
      agentVersion,
    });

    // Never awaited: Discord being slow or down changes nothing for the box
    alertError({
      kind: errorKind("box", req.device.deviceId, scope, message),
      title: `Recorder box error · ${venue?.name || "a venue"}`,
      message: `[${scope}] ${message}`,
      fields: {
        box: req.device.name,
        times: count && count > 1 ? count : undefined,
        version: agentVersion,
        venueId: req.device.venueId,
        companyId: venue?.companyId,
      },
    });

    return res.sendSuccess("Error reported", {}, 202);
  })
);

export default router;
