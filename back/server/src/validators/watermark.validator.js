import { z } from "zod";

/**
 * CR-066 (standalone): Admin → Watermark. Main's back office schema (CR-065,
 * backoffice.validator.js) plus the second logo's corner, size and opacity.
 */
const corner = z.enum(["BR", "BL", "TR", "TL"]);
const widthPercent = z.number().int().min(6, "At least 6%").max(20, "At most 20%");
const opacity = z.number().int().min(30, "At least 30%").max(100, "At most 100%");

// PUT /admin/watermark — any of the fields; each logo has its own upload
export const adminWatermarkSchema = z
  .object({
    enabled: z.boolean().optional(),
    corner: corner.optional(),
    widthPercent: widthPercent.optional(),
    opacity: opacity.optional(),
    corner2: corner.optional(),
    widthPercent2: widthPercent.optional(),
    opacity2: opacity.optional(),
  })
  .strict();

// POST / DELETE /admin/watermark/logo/:slot — logo 1 or 2
export const watermarkSlotParamsSchema = z.object({ slot: z.enum(["1", "2"]) });
