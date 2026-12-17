import express from "express";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

import { checkPermission } from "../../../middlewares/checkPermission.middleware.js";
import { uploadLimiter } from "../../../middlewares/rateLimiter.js";
import APIError, { ERROR_CODES } from "../../../utils/APIError.js";
import { catchAsync, validateBody } from "../../../utils/catchAsync.js";
import { callerCompany } from "../../../utils/companyScope.js";
import { upload } from "../../../utils/file/uploads.js";
import { boxHealth } from "../../../utils/venueHealth.js";
import {
  loadWatermark,
  saveWatermark,
  toWatermarkView,
  WATERMARK_UPLOAD_FOLDER,
} from "../../../utils/watermark.js";
import { watermarkSettingsSchema } from "../../../validators/backoffice.validator.js";

/**
 * CR-066 (standalone edition): the video watermark, set in the Admin portal — main's
 * back office Settings (CR-065 / PLAN-014) moved here, as this edition has no back
 * office. Same storage (`platform_settings`, utils/watermark.js): one install, one
 * company, one setting. Mounted at /api/v1/admin/watermark; audited ("watermark").
 * Staff with Venues read see it, Venues write change it.
 *
 *   GET    /         { watermark, boxes: [{ name, online, watermark }] }
 *   PUT    /         { enabled?, corner?, widthPercent?, opacity? }
 *   POST   /logo     multipart `logo`: a PNG (transparent background), ≤ 1 MB, ≥ 200 px wide
 *   DELETE /logo     remove the logo (the watermark turns off with it)
 *
 * Turning it on needs a logo (409 WATERMARK_NO_LOGO). Recorder boxes read it in
 * GET /device/config.
 */
const router = express.Router();

const MIN_LOGO_WIDTH = 200;
const UPLOAD_ROOT = path.resolve("public", "uploads");

const logoUpload = upload({
  filePath: () => WATERMARK_UPLOAD_FOLDER,
  allowedTypes: { "image/png": [".png"] },
  maxFileSize: 1024 * 1024,
});

/** Delete a stored logo file; never throws (a leftover file is harmless). */
const removeLogoFile = (storedPath) => {
  if (!storedPath) return;
  const absolutePath = path.resolve(storedPath.replace(/^[/\\]+/, ""));
  const folder = path.resolve("public", WATERMARK_UPLOAD_FOLDER);
  if (!absolutePath.startsWith(folder + path.sep) || !absolutePath.startsWith(UPLOAD_ROOT)) return;
  fs.promises.unlink(absolutePath).catch(() => {});
};

/**
 * What each of the company's recorder boxes does with the watermark, from its last
 * heartbeat: "on" | "off" | "no-logo" | "no-encoder" (CR-065's `system.watermark`),
 * "old-software" (a box from before the watermark) or "unknown" (not reported yet).
 */
const boxWatermarks = async (db, companyId) => {
  const [boxes, venues] = await Promise.all([
    boxHealth(db),
    db.query(`SELECT venueId FROM venues WHERE companyId = ? AND status != 'Deleted'`, [companyId]),
  ]);
  const mine = new Set(venues.map((venue) => venue.venueId));
  return boxes
    .filter((box) => mine.has(box.venueId))
    .map((box) => {
      // No heartbeat yet (just enrolled): no capabilities list at all
      const capabilities = Array.isArray(box.status.capabilities) ? box.status.capabilities : null;
      const reported = box.status.system?.watermark;
      let watermark = "unknown";
      if (capabilities && !capabilities.includes("watermark")) watermark = "old-software";
      else if (typeof reported === "string" && reported) watermark = reported;
      return { name: box.name, online: box.online, watermark };
    });
};

const reply = async (req, res, message) => {
  const [watermark, boxes] = await Promise.all([
    loadWatermark(req.db),
    boxWatermarks(req.db, callerCompany(req)),
  ]);
  return res.sendSuccess(message, { watermark: toWatermarkView(watermark), boxes });
};

router.get(
  "/",
  checkPermission("venues", "list", "read"),
  catchAsync((req, res) => reply(req, res, "Watermark"))
);

router.put(
  "/",
  checkPermission("venues", "list", "write"),
  validateBody(watermarkSettingsSchema),
  catchAsync(async (req, res) => {
    const current = await loadWatermark(req.db);
    if (req.body.enabled === true && !current.logoUrl) {
      throw new APIError("Upload the logo first", 409, "WATERMARK_NO_LOGO", true);
    }
    await saveWatermark(req.db, req.body, req.user.accountId);
    return reply(req, res, "Watermark saved");
  })
);

router.post(
  "/logo",
  checkPermission("venues", "list", "write"),
  uploadLimiter,
  logoUpload.single("logo"),
  catchAsync(async (req, res) => {
    if (!req.file) throw new APIError("No file uploaded", 400, ERROR_CODES.VALIDATION_FAILED);
    const stored = `/${req.file.path.replace(/\\/g, "/")}`;
    let width = 0;
    try {
      ({ width = 0 } = await sharp(req.file.path).metadata());
    } catch {
      width = 0;
    }
    if (width < MIN_LOGO_WIDTH) {
      removeLogoFile(stored);
      throw new APIError(
        `Use a logo at least ${MIN_LOGO_WIDTH} pixels wide, so it stays sharp on the video`,
        400,
        ERROR_CODES.VALIDATION_FAILED
      );
    }
    const previous = (await loadWatermark(req.db)).logoUrl;
    await saveWatermark(req.db, { logoUrl: stored }, req.user.accountId);
    if (previous && previous !== stored) removeLogoFile(previous);
    return reply(req, res, "Logo uploaded");
  })
);

router.delete(
  "/logo",
  checkPermission("venues", "list", "write"),
  catchAsync(async (req, res) => {
    const previous = (await loadWatermark(req.db)).logoUrl;
    // Without a logo the watermark can't go out: turn it off with it
    await saveWatermark(req.db, { logoUrl: null, enabled: false }, req.user.accountId);
    removeLogoFile(previous);
    return reply(req, res, "Logo removed");
  })
);

export default router;
