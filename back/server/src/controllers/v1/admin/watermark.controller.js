import express from "express";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

import { checkPermission } from "../../../middlewares/checkPermission.middleware.js";
import { uploadLimiter } from "../../../middlewares/rateLimiter.js";
import APIError, { ERROR_CODES } from "../../../utils/APIError.js";
import { catchAsync, validateBody, validateParams } from "../../../utils/catchAsync.js";
import { callerCompany } from "../../../utils/companyScope.js";
import { upload } from "../../../utils/file/uploads.js";
import { boxHealth } from "../../../utils/venueHealth.js";
import {
  loadWatermark,
  saveWatermark,
  WATERMARK_CORNERS,
  WATERMARK_UPLOAD_FOLDER,
  watermarkSlots,
} from "../../../utils/watermark.js";
import { signUploadUrl } from "../../../utils/file/signedUrl.js";
import {
  adminWatermarkSchema,
  watermarkSlotParamsSchema,
} from "../../../validators/watermark.validator.js";

/**
 * CR-066 (standalone edition): the video watermark, set in the Admin portal — main's
 * back office Settings (CR-065 / PLAN-014) moved here, as this edition has no back
 * office. Same storage (`platform_settings`, utils/watermark.js): one install, one
 * company, one setting. Mounted at /api/v1/admin/watermark; audited ("watermark").
 * Staff with Venues read see it, Venues write change it.
 *
 *   GET    /               { watermark: { enabled, logos: [{ slot, logoUrl, corner,
 *                           widthPercent, opacity }] }, boxes: [{ name, online, watermark }] }
 *   PUT    /               { enabled?, corner?, widthPercent?, opacity?,
 *                           corner2?, widthPercent2?, opacity2? }
 *   POST   /logo/:slot     multipart `logo` for logo 1 or 2: a PNG (transparent background),
 *                           ≤ 1 MB, ≥ 200 px wide (`/logo` = logo 1)
 *   DELETE /logo/:slot     remove that logo (with none left, the watermark turns off)
 *
 * CR-066: up to two logos, e.g. one left and one right, each with its own corner,
 * size and opacity — never the same corner (409 WATERMARK_SAME_CORNER). Turning it
 * on needs a logo (409 WATERMARK_NO_LOGO). Recorder boxes read it in GET /device/config.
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

/** Admin's view: both logo slots, each logo as a signed link. */
const toAdminView = (watermark) => ({
  enabled: watermark.enabled,
  logos: watermarkSlots(watermark).map((slot) => ({
    ...slot,
    logoUrl: signUploadUrl(slot.logoUrl),
  })),
});

const reply = async (req, res, message) => {
  const [watermark, boxes] = await Promise.all([
    loadWatermark(req.db),
    boxWatermarks(req.db, callerCompany(req)),
  ]);
  return res.sendSuccess(message, { watermark: toAdminView(watermark), boxes });
};

/** The setting's field names for a logo slot (logo 2's end in 2). */
const slotField = (slot, field) => (slot === 2 ? `${field}2` : field);

const sameCorner = () =>
  new APIError("Put the two logos in different corners", 409, "WATERMARK_SAME_CORNER", true);

/** `/logo` is logo 1; `/logo/:slot` names it. */
const slotOf = (req) => (req.params.slot === "2" ? 2 : 1);

router.get(
  "/",
  checkPermission("venues", "list", "read"),
  catchAsync((req, res) => reply(req, res, "Watermark"))
);

router.put(
  "/",
  checkPermission("venues", "list", "write"),
  validateBody(adminWatermarkSchema),
  catchAsync(async (req, res) => {
    const current = await loadWatermark(req.db);
    if (req.body.enabled === true && !current.logoUrl && !current.second.logoUrl) {
      throw new APIError("Upload a logo first", 409, "WATERMARK_NO_LOGO", true);
    }
    // Both logos in use: never on top of each other
    const corner1 = req.body.corner ?? current.corner;
    const corner2 = req.body.corner2 ?? current.second.corner;
    if (current.logoUrl && current.second.logoUrl && corner1 === corner2) throw sameCorner();
    await saveWatermark(req.db, req.body, req.user.accountId);
    return reply(req, res, "Watermark saved");
  })
);

const uploadRoute = (...validate) => [
  checkPermission("venues", "list", "write"),
  ...validate,
  uploadLimiter,
  logoUpload.single("logo"),
  catchAsync(async (req, res) => {
    const slot = slotOf(req);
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
    const current = await loadWatermark(req.db);
    const [mine, other] = slot === 2 ? [current.second, current] : [current, current.second];
    const changes = { [slotField(slot, "logoUrl")]: stored };
    // A logo joining the other one: into a free corner when it would sit on top of it
    if (other.logoUrl && mine.corner === other.corner) {
      changes[slotField(slot, "corner")] = WATERMARK_CORNERS.find((c) => c !== other.corner);
    }
    await saveWatermark(req.db, changes, req.user.accountId);
    if (mine.logoUrl && mine.logoUrl !== stored) removeLogoFile(mine.logoUrl);
    return reply(req, res, "Logo uploaded");
  }),
];
router.post("/logo", ...uploadRoute());
router.post("/logo/:slot", ...uploadRoute(validateParams(watermarkSlotParamsSchema)));

const removeRoute = (...validate) => [
  checkPermission("venues", "list", "write"),
  ...validate,
  catchAsync(async (req, res) => {
    const slot = slotOf(req);
    const current = await loadWatermark(req.db);
    const [mine, other] = slot === 2 ? [current.second, current] : [current, current.second];
    const changes = { [slotField(slot, "logoUrl")]: null };
    // Without any logo the watermark can't go out: turn it off with the last one
    if (!other.logoUrl) changes.enabled = false;
    await saveWatermark(req.db, changes, req.user.accountId);
    removeLogoFile(mine.logoUrl);
    return reply(req, res, other.logoUrl ? "Logo removed" : "Logo removed — the watermark is off");
  }),
];
router.delete("/logo", ...removeRoute());
router.delete("/logo/:slot", ...removeRoute(validateParams(watermarkSlotParamsSchema)));

export default router;
