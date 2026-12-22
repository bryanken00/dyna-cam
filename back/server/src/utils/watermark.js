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
  // CR-066 (standalone): a second logo, in its own corner (e.g. the venue's own)
  logoUrl2: "watermark2LogoUrl",
  corner2: "watermark2Corner",
  widthPercent2: "watermark2WidthPercent",
  opacity2: "watermark2Opacity",
};

/** CR-066: where the second logo goes when it was never placed (the first defaults to BR). */
export const WATERMARK_SECOND_CORNER = "BL";

const clampInt = (value, { min, max, default: fallback }) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const cornerOr = (value, fallback) => (WATERMARK_CORNERS.includes(value) ? value : fallback);

/**
 * The watermark setting with defaults; `logoUrl` is the stored (unsigned) path.
 * CR-066: `second` is the second logo's `{ logoUrl, corner, widthPercent, opacity }`.
 */
export const loadWatermark = async (db) => {
  const keys = Object.values(KEYS);
  const rows = await db.query(
    `SELECT settingKey, value FROM platform_settings WHERE settingKey IN (${keys.map(() => "?").join(", ")})`,
    keys
  );
  const value = Object.fromEntries(rows.map((row) => [row.settingKey, row.value]));
  return {
    enabled: value[KEYS.enabled] === "1",
    logoUrl: value[KEYS.logoUrl] || null,
    corner: cornerOr(value[KEYS.corner], "BR"),
    widthPercent: clampInt(value[KEYS.widthPercent], WATERMARK_WIDTH),
    opacity: clampInt(value[KEYS.opacity], WATERMARK_OPACITY),
    second: {
      logoUrl: value[KEYS.logoUrl2] || null,
      corner: cornerOr(value[KEYS.corner2], WATERMARK_SECOND_CORNER),
      widthPercent: clampInt(value[KEYS.widthPercent2], WATERMARK_WIDTH),
      opacity: clampInt(value[KEYS.opacity2], WATERMARK_OPACITY),
    },
  };
};

/** CR-066: both logo slots, in order: [{ slot, logoUrl, corner, widthPercent, opacity }]. */
export const watermarkSlots = (watermark) => [
  {
    slot: 1,
    logoUrl: watermark.logoUrl,
    corner: watermark.corner,
    widthPercent: watermark.widthPercent,
    opacity: watermark.opacity,
  },
  { slot: 2, ...watermark.second },
];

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
 * CR-066: `logos` lists every logo (one or two, each in its own corner); the
 * top-level fields are the first of them, for a box from before that adds only one.
 */
export const deviceWatermark = (watermark) => {
  if (!watermark.enabled) return null;
  const logos = watermarkSlots(watermark)
    .filter((slot) => slot.logoUrl)
    .map(({ logoUrl, corner, widthPercent, opacity }) => ({
      logoUrl: signUploadUrl(logoUrl),
      corner,
      widthPercent,
      opacity,
    }));
  if (logos.length === 0) return null;
  return { ...logos[0], logos };
};
