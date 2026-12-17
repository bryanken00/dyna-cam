import { getCurrentTimestampLocal } from "./dateUtils.js";
import { signUploadUrl } from "./file/signedUrl.js";

/**
 * CR-065 / PLAN-014: DGSports' own watermark, burned into every game video and save
 * by the venue's recorder box. One setting for the whole platform, kept in
 * `platform_settings` and changed only in the back office.
 */

export const WATERMARK_CORNERS = ["BR", "BL", "TR", "TL"];
export const WATERMARK_WIDTH = { min: 6, max: 20, default: 12 };
export const WATERMARK_OPACITY = { min: 30, max: 100, default: 85 };

/** Where the uploaded logo is stored (server-built path, see file-uploads.md). */
export const WATERMARK_UPLOAD_FOLDER = "uploads/admin/platform/watermark";

const KEYS = {
  enabled: "watermarkEnabled",
  logoUrl: "watermarkLogoUrl",
  corner: "watermarkCorner",
  widthPercent: "watermarkWidthPercent",
  opacity: "watermarkOpacity",
};

const clampInt = (value, { min, max, default: fallback }) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** The watermark setting with defaults; `logoUrl` is the stored (unsigned) path. */
export const loadWatermark = async (db) => {
  const rows = await db.query(
    `SELECT settingKey, value FROM platform_settings WHERE settingKey IN (?, ?, ?, ?, ?)`,
    Object.values(KEYS)
  );
  const value = Object.fromEntries(rows.map((row) => [row.settingKey, row.value]));
  return {
    enabled: value[KEYS.enabled] === "1",
    logoUrl: value[KEYS.logoUrl] || null,
    corner: WATERMARK_CORNERS.includes(value[KEYS.corner]) ? value[KEYS.corner] : "BR",
    widthPercent: clampInt(value[KEYS.widthPercent], WATERMARK_WIDTH),
    opacity: clampInt(value[KEYS.opacity], WATERMARK_OPACITY),
  };
};

/** Save some of the watermark's fields (only the keys given). */
export const saveWatermark = async (db, changes, updatedBy) => {
  const now = getCurrentTimestampLocal();
  for (const [field, raw] of Object.entries(changes)) {
    const settingKey = KEYS[field];
    if (!settingKey || raw === undefined) continue;
    const value = raw === null ? null : field === "enabled" ? (raw ? "1" : "0") : String(raw);
    await db.query(
      `INSERT INTO platform_settings (settingKey, value, updatedBy, dateCreated, dateUpdated)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE value = VALUES(value), updatedBy = VALUES(updatedBy), dateUpdated = VALUES(dateUpdated)`,
      [settingKey, value, updatedBy || null, now, now]
    );
  }
};

/** The back office's view: the logo as a signed link. */
export const toWatermarkView = (watermark) => ({
  ...watermark,
  logoUrl: signUploadUrl(watermark.logoUrl),
});

/**
 * What a recorder box gets in GET /device/config: null when off or without a logo
 * (the box then copies the game as before). `logoUrl` is signed and relative, like
 * venue.logoUrl; the box re-downloads only when its path changes.
 */
export const deviceWatermark = (watermark) =>
  watermark.enabled && watermark.logoUrl
    ? {
        logoUrl: signUploadUrl(watermark.logoUrl),
        corner: watermark.corner,
        widthPercent: watermark.widthPercent,
        opacity: watermark.opacity,
      }
    : null;
