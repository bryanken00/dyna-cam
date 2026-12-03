import { z } from "zod";
import { optionalString } from "./_helpers.js";

/** CR-055: POST /device/errors — one serious error from a recorder box's own log. */
export const deviceErrorSchema = z.object({
  // The box's log scope ("recorder", "jobs", "videos", …)
  scope: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9_.:-]+$/, "Letters, digits and . _ : - only"),
  // The log line's message, already masked on the box (scrubbed again here)
  message: z.string().trim().min(1).max(2000),
  // How many times the box saw it since its last report (it sends one per kind per 10 minutes)
  count: z.number().int().min(1).max(1000000).optional(),
  agentVersion: optionalString(50),
});
