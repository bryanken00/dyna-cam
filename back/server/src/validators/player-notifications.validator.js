import { z } from "zod";

// PLAN-009: POST /player/notifications/read — these notices, or (no ids) all of them
export const readNotificationsSchema = z
  .object({
    ids: z.array(z.string().trim().min(1).max(50)).max(100).optional(),
  })
  .strict();
