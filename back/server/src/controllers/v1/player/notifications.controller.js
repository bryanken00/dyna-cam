import express from "express";
import { catchAsync, validateBody } from "../../../utils/catchAsync.js";
import { getCurrentTimestampLocal } from "../../../utils/dateUtils.js";
import { requirePlayer } from "../../../middlewares/playerAuth.middleware.js";
import { readNotificationsSchema } from "../../../validators/player-notifications.validator.js";

/**
 * PLAN-009 — a signed-in player's in-app notifications (the bell in the player
 * app), mounted at /api/v1/player/notifications. Only ever the caller's own.
 *
 *   GET  /        the latest 30 and how many are unread
 *   POST /read    mark these (`ids`) or all of them read
 */
const router = express.Router();
router.use(requirePlayer);

router.get(
  "/",
  catchAsync(async (req, res) => {
    const { playerId } = req.player;
    const rows = await req.db.query(
      `SELECT notificationId, kind, title, body, link, readAt, dateCreated
       FROM player_notifications WHERE playerId = ? AND status = 'Active'
       ORDER BY dateCreated DESC, id DESC LIMIT 30`,
      [playerId]
    );
    const [unread] = await req.db.query(
      `SELECT COUNT(*) AS n FROM player_notifications WHERE playerId = ? AND status = 'Active' AND readAt IS NULL`,
      [playerId]
    );
    return res.sendSuccess("Notifications", {
      notifications: rows.map((r) => ({
        id: r.notificationId,
        kind: r.kind,
        title: r.title,
        body: r.body,
        link: r.link,
        read: Boolean(r.readAt),
        at: r.dateCreated,
      })),
      unread: Number(unread.n),
    });
  })
);

router.post(
  "/read",
  validateBody(readNotificationsSchema),
  catchAsync(async (req, res) => {
    const now = getCurrentTimestampLocal();
    const ids = req.body.ids || [];
    await req.db.query(
      `UPDATE player_notifications SET readAt = ?, dateUpdated = ?
       WHERE playerId = ? AND status = 'Active' AND readAt IS NULL
       ${ids.length ? `AND notificationId IN (${ids.map(() => "?").join(", ")})` : ""}`,
      [now, now, req.player.playerId, ...ids]
    );
    return res.sendSuccess("Read", {});
  })
);

export default router;
