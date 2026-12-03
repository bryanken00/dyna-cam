import express from "express";
import { catchAsync, validateBody, validateParams, validateQuery } from "../../../utils/catchAsync.js";
import APIError, { ERROR_CODES } from "../../../utils/APIError.js";
import { dynamicLimiter, uploadLimiter } from "../../../middlewares/rateLimiter.js";
import { noIdempotencyCache } from "../../../middlewares/idempotency.middleware.js";
import { requirePlayer } from "../../../middlewares/playerAuth.middleware.js";
import { sessionReply } from "../../../utils/playerTokens.js";
import {
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
  trustedOrigin,
} from "../../../utils/refreshCookie.js";
import {
  gameLog,
  isAppRefreshToken,
  openHold,
  playerView,
  redeemSignInCode,
  revokeRefreshToken,
  rotateRefreshToken,
  saveProfile,
} from "../../../utils/players.js";
import {
  playerGamesQuerySchema,
  playerProfileSchema,
  playerRefreshSchema,
  playerSessionSchema,
  playerSportSchema,
  venueKeyParamsSchema,
} from "../../../validators/player.validator.js";
import { playerPhotoUpload, setPlayerPhoto, squarePhoto } from "../../../utils/playerPhotos.js";
import {
  findVenueByKey,
  followedVenues,
  playerSports,
  recentVenues,
  savePlayerSport,
  setFollow,
} from "../../../utils/playerProfile.js";
import { getClientKey } from "../../../utils/rateLimiterService.js";

/**
 * PLAN-006: a signed-in player — mounted at /api/v1/player.
 *
 *   POST /session            { code } → tokens (the code from the Google sign-in redirect)
 *   POST /session/refresh    a new pair (rotated)
 *   POST /session/logout     that session ends
 *
 * CR-056: a browser's refresh token is an HttpOnly cookie (utils/refreshCookie.js) —
 * never in a reply or a body — and a refresh / sign-out by cookie needs a trusted
 * Origin. Only the mobile app's session (its sign-in started with `?app=1`) gets the
 * token in the reply and sends it back as `{ refreshToken }`; a browser's token in a
 * body is refused.
 *   GET  /me                 Authorization: Player <token>
 *   PATCH /me                { firstName, middleName?, lastName, phone? } — the profile; asked on
 *                            the first sign-in (pre-filled from Google), booking needs it
 *   PUT  /me/photo           CR-052: multipart `photo` (JPG / PNG / WebP ≤ 5 MB) — the player's
 *                            own picture, stored as a 512 px square; replaces the old one
 *   DELETE /me/photo         CR-052: no picture (the pages show the initial)
 *   GET  /games?page&limit   the game log: upcoming bookings, then past ones, with their games
 *   GET  /sports             PLAN-009 phase B: the sport profile (level, DUPR — unverified)
 *   PUT  /sports             { sport, skillLevel?, duprId?, duprRating? } — one sport's answers
 *   GET  /follows            the venues the player follows
 *   POST /follows/:venueKey  follow a venue · DELETE unfollows it
 *   GET  /recent-venues      venues booked lately (Book again)
 *
 * The session routes take no token (they make or end one); the rest go
 * through requirePlayer and only ever read the caller's own data.
 */
const router = express.Router();

const sessionLimiter = dynamicLimiter({
  points: parseInt(process.env.RATE_LIMIT_PLAYER_SESSION_POINTS || "30", 10),
  duration: 60,
  keyGenerator: (req) => `player-session:${getClientKey(req)}`,
  message: "Too many tries — wait a minute and try again.",
});

router.post(
  "/session",
  sessionLimiter,
  validateBody(playerSessionSchema),
  catchAsync(async (req, res) => {
    const tokens = await redeemSignInCode(req.db, req.body.code, req.body.verifier || null);
    if (!tokens) {
      return res.sendError("This sign-in link has expired — sign in again", 400);
    }
    noIdempotencyCache(res);
    if (!tokens.app) setRefreshCookie(res, "player", tokens.refreshToken);
    return res.sendSuccess("Signed in", sessionReply(tokens, { app: tokens.app }));
  })
);

/**
 * CR-056: the refresh token of this request — the app's from the body (only a token
 * made for the app), else the browser's cookie (only from a trusted Origin).
 * @returns {{ token: string|null, fromBody: boolean }}
 */
const presentedRefreshToken = (req) => {
  const sent = req.body?.refreshToken;
  if (sent) return { token: isAppRefreshToken(sent) ? sent : null, fromBody: true };
  if (!trustedOrigin(req)) return { token: null, fromBody: false };
  return { token: readRefreshCookie(req, "player"), fromBody: false };
};

router.post(
  "/session/refresh",
  sessionLimiter,
  validateBody(playerRefreshSchema),
  catchAsync(async (req, res) => {
    const { token, fromBody } = presentedRefreshToken(req);
    const tokens = token ? await rotateRefreshToken(req.db, token) : null;
    if (!tokens) {
      if (!fromBody) clearRefreshCookie(res, "player");
      return res.sendError("Sign in again", null, 401, ERROR_CODES.TOKEN_INVALID);
    }
    noIdempotencyCache(res);
    if (!tokens.app) setRefreshCookie(res, "player", tokens.refreshToken);
    return res.sendSuccess("Signed in", sessionReply(tokens, { app: tokens.app }));
  })
);

router.post(
  "/session/logout",
  sessionLimiter,
  validateBody(playerRefreshSchema),
  catchAsync(async (req, res) => {
    const { token, fromBody } = presentedRefreshToken(req);
    if (token) await revokeRefreshToken(req.db, token);
    if (!fromBody) clearRefreshCookie(res, "player");
    return res.sendSuccess("Signed out", {});
  })
);

router.get(
  "/me",
  requirePlayer,
  catchAsync((req, res) => res.sendSuccess("Player", { player: playerView(req.player) }))
);

router.patch(
  "/me",
  requirePlayer,
  validateBody(playerProfileSchema),
  catchAsync(async (req, res) => {
    const player = await saveProfile(req.db, req.player.playerId, req.body);
    return res.sendSuccess("Profile saved", { player: playerView(player) });
  })
);

// CR-052: the player's own picture — Google's photo is never used
router.put(
  "/me/photo",
  requirePlayer,
  uploadLimiter,
  playerPhotoUpload.single("photo"),
  catchAsync(async (req, res) => {
    if (!req.file) throw new APIError("Pick a picture to upload", 400, ERROR_CODES.VALIDATION_FAILED);
    const storedPath = await squarePhoto(req.file);
    const player = await setPlayerPhoto(req.db, req.player.playerId, storedPath);
    return res.sendSuccess("Picture saved", { player: playerView(player) });
  })
);

router.delete(
  "/me/photo",
  requirePlayer,
  catchAsync(async (req, res) => {
    const player = await setPlayerPhoto(req.db, req.player.playerId, null);
    return res.sendSuccess("Picture removed", { player: playerView(player) });
  })
);

router.get(
  "/games",
  requirePlayer,
  validateQuery(playerGamesQuerySchema),
  catchAsync(async (req, res) => {
    const log = await gameLog(req.db, req.player, req.query);
    return res.sendSuccess("Game log", log);
  })
);

/**
 * GET /bookings/open-hold — CR-057: the player's booking still waiting for payment (one
 * order at most, BUG-042), for the "pay by h:mm" banner on every venue's Book page.
 * → { hold: { venueName, startAt, bookingUrl, total, payBy, bookings, manageToken } | null }
 */
router.get(
  "/bookings/open-hold",
  requirePlayer,
  catchAsync(async (req, res) => {
    const hold = await openHold(req.db, req.player.playerId);
    return res.sendSuccess(hold ? "Waiting for payment" : "Nothing waiting for payment", { hold });
  })
);

// ── PLAN-009 phase B: sport profile, follows, Book again ─────────────────────

router.get(
  "/sports",
  requirePlayer,
  catchAsync(async (req, res) =>
    res.sendSuccess("Sports", { sports: await playerSports(req.db, req.player.playerId) })
  )
);

router.put(
  "/sports",
  requirePlayer,
  validateBody(playerSportSchema),
  catchAsync(async (req, res) => {
    const sports = await savePlayerSport(req.db, req.player.playerId, req.body);
    return res.sendSuccess("Saved", { sports });
  })
);

router.get(
  "/follows",
  requirePlayer,
  catchAsync(async (req, res) =>
    res.sendSuccess("Following", { venues: await followedVenues(req.db, req.player.playerId) })
  )
);

/** Follow / unfollow: an unknown, Deleted or Inactive venue's key is a 404. */
const follow = (on) =>
  catchAsync(async (req, res) => {
    const venueId = await findVenueByKey(req.db, req.params.venueKey);
    if (!venueId) return res.sendError("Venue not found", 404);
    await setFollow(req.db, req.player.playerId, venueId, on);
    return res.sendSuccess(on ? "Following" : "Unfollowed", { following: on });
  });

router.post("/follows/:venueKey", requirePlayer, validateParams(venueKeyParamsSchema), follow(true));
router.delete("/follows/:venueKey", requirePlayer, validateParams(venueKeyParamsSchema), follow(false));

router.get(
  "/recent-venues",
  requirePlayer,
  catchAsync(async (req, res) =>
    res.sendSuccess("Booked lately", { venues: await recentVenues(req.db, req.player.playerId) })
  )
);

export default router;
