import express from "express";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

import { uploadLimiter } from "../../../middlewares/rateLimiter.js";
import APIError, { ERROR_CODES } from "../../../utils/APIError.js";
import { catchAsync, validateBody } from "../../../utils/catchAsync.js";
import { upload } from "../../../utils/file/uploads.js";
import { recordPlatformAudit } from "../../../utils/platformAudit.js";
import {
  loadWatermark,
  saveWatermark,
  toWatermarkView,
  WATERMARK_UPLOAD_FOLDER,
} from "../../../utils/watermark.js";
import { watermarkSettingsSchema } from "../../../validators/backoffice.validator.js";

/**
 * CR-065 / PLAN-014: DGSports-wide settings, mounted at /api/v1/backoffice/settings
 * behind requirePlatformAdmin. Any active super admin may change them; every change
 * goes to the back office's audit trail.
 *
 *   GET    /watermark        the watermark (logo as a signed link)
 *   PUT    /watermark        { enabled?, corner?, widthPercent?, opacity? }
 *   POST   /watermark/logo   multipart `logo`: a PNG (transparent background), ≤ 1 MB, ≥ 200 px wide
 *   DELETE /watermark/logo   remove the logo (the watermark then goes out to no box)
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

const reply = async (req, res, message) =>
  res.sendSuccess(message, { watermark: toWatermarkView(await loadWatermark(req.db)) });

router.get(
  "/watermark",
  catchAsync((req, res) => reply(req, res, "Watermark"))
);

router.put(
  "/watermark",
  validateBody(watermarkSettingsSchema),
  catchAsync(async (req, res) => {
    const current = await loadWatermark(req.db);
    if (req.body.enabled === true && !current.logoUrl) {
      throw new APIError("Upload the logo first", 409, "WATERMARK_NO_LOGO", true);
    }
    await saveWatermark(req.db, req.body, req.platformAdmin.platformAdminId);
    await recordPlatformAudit(req, {
      action: "WATERMARK_UPDATE",
      description: "Changed the video watermark",
      metadata: req.body,
    });
    return reply(req, res, "Watermark saved");
  })
);

router.post(
  "/watermark/logo",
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
    await saveWatermark(req.db, { logoUrl: stored }, req.platformAdmin.platformAdminId);
    if (previous && previous !== stored) removeLogoFile(previous);
    await recordPlatformAudit(req, {
      action: "WATERMARK_LOGO_UPLOAD",
      description: "Uploaded the video watermark logo",
      metadata: { width, sizeBytes: req.file.size },
    });
    return reply(req, res, "Logo uploaded");
  })
);

router.delete(
  "/watermark/logo",
  catchAsync(async (req, res) => {
    const previous = (await loadWatermark(req.db)).logoUrl;
    // Without a logo the watermark can't go out: turn it off with it
    await saveWatermark(req.db, { logoUrl: null, enabled: false }, req.platformAdmin.platformAdminId);
    removeLogoFile(previous);
    await recordPlatformAudit(req, {
      action: "WATERMARK_LOGO_REMOVE",
      description: "Removed the video watermark logo (watermark off)",
    });
    return reply(req, res, "Logo removed");
  })
);

export default router;
