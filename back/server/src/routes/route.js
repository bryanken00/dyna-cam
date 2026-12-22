// Importing Express framework
import { Router } from "express";

const router = Router();

// Importing route modules
import adminRoute from "./v1/admin/index.js";
import uploadRoute from "../controllers/v1/upload/upload.controller.js";
import { auditTrail } from "../middlewares/auditTrail.middleware.js";
import { idempotencyMiddleware } from "../middlewares/idempotency.middleware.js";

// Idempotent mutations: requests carrying an Idempotency-Key header get their
// successful response cached and replayed on retry (opt-in, Stripe-style)
router.use(idempotencyMiddleware());

// Mount the Admin portal routes
router.use("/v1/admin", adminRoute);

// Shared routes (accessible by all authenticated users)
import passport from "passport";
import { requirePasswordChanged } from "../middlewares/requirePasswordChanged.middleware.js";
// A valid JWT, and no pending forced password change
const requireAuth = [passport.authenticate("jwt", { session: false }), requirePasswordChanged];
router.use("/v1/upload", requireAuth, auditTrail("upload"), uploadRoute);

// Dyna Cam (PLAN-001)
// Recorder boxes — authenticated by their device token, not a user JWT
import deviceRoute from "../controllers/v1/device/device.controller.js";
import { requireDevice } from "../middlewares/deviceAuth.middleware.js";
// CR-006: a game's whole video, uploaded by the box in resumable chunks
import gameVideosRoute from "../controllers/v1/device/game-videos.controller.js";
router.use("/v1/device/game-videos", requireDevice, gameVideosRoute);
// CR-055: a box's own serious errors → the log and a Discord alert
import deviceErrorsRoute from "../controllers/v1/device/errors.controller.js";
router.use("/v1/device/errors", requireDevice, deviceErrorsRoute);
router.use("/v1/device", requireDevice, deviceRoute);

// Players — no login; the court QR code / clip share link is the credential
import publicRoute from "../controllers/v1/public/public.controller.js";
import streamSetupRoute from "../controllers/v1/public/stream-setup.controller.js";
import gameControlsRoute from "../controllers/v1/public/game-controls.controller.js";
router.use("/v1/public/stream-setup", streamSetupRoute); // PLAN-002 Phase G
router.use("/v1/public/sessions", gameControlsRoute); // CR-028: End game, delete a save, stream
// PLAN-003 Phase C: the booking pages — the venue's booking link / a booking's own link
import bookingPublicRoute from "../controllers/v1/public/booking.controller.js";
import paymentSandboxRoute from "../controllers/v1/public/payment-sandbox.controller.js";
import courtBoardRoute from "../controllers/v1/public/board.controller.js";
router.use("/v1/public/board", courtBoardRoute); // CR-038: a venue's TV court board (display link)
// PLAN-009 phase C: Open Play sessions anyone can see (no login)
import openPlayPublicRoute from "../controllers/v1/public/open-play.controller.js";
router.use("/v1/public/open-play", openPlayPublicRoute);
// PLAN-009 phase E: tournaments anyone can see (no login)
import tournamentsPublicRoute from "../controllers/v1/public/tournaments.controller.js";
router.use("/v1/public/tournaments", tournamentsPublicRoute);
// PLAN-009 phase F: clubs anyone can see (no login)
import clubsPublicRoute from "../controllers/v1/public/clubs.controller.js";
router.use("/v1/public/clubs", clubsPublicRoute);
router.use("/v1/public/payment-sandbox", paymentSandboxRoute); // CR-033: test checkout (PAYMENT_SANDBOX)
router.use("/v1/public", bookingPublicRoute);
router.use("/v1/public", publicRoute);

// CR-058: link previews — nginx sends only link-preview crawlers here for the player
// app's shared pages (/book/:token, /events/:key, /open-play/:token); HTML with OG tags
import ogRoute from "../controllers/v1/og/og.controller.js";
router.use("/v1/og", ogRoute);

// PLAN-006: players sign in with Google — Google redirects the browser here; the
// encrypted `state` links the callback to its start (no login)
import playerGoogleRoute from "../controllers/v1/auth/google.controller.js";
router.use("/v1/auth/google", playerGoogleRoute);
// PLAN-006: a signed-in player — Authorization: Player <token> (the session routes make one)
import playerRoute from "../controllers/v1/player/player.controller.js";
// PLAN-009 phase C: a signed-in player's Open Play spots
import playerOpenPlayRoute from "../controllers/v1/player/open-play.controller.js";
router.use("/v1/player/play", playerOpenPlayRoute);
// PLAN-009 phase E: a signed-in player's tournament teams
import playerTournamentsRoute from "../controllers/v1/player/tournaments.controller.js";
router.use("/v1/player/tournaments", playerTournamentsRoute);
// PLAN-009 phase F: a signed-in player's clubs
import playerClubsRoute from "../controllers/v1/player/clubs.controller.js";
router.use("/v1/player/clubs", playerClubsRoute);
// PLAN-009: a signed-in player's in-app notifications
import playerNotificationsRoute from "../controllers/v1/player/notifications.controller.js";
router.use("/v1/player/notifications", playerNotificationsRoute);
router.use("/v1/player", playerRoute);

// PLAN-002 pairing — a 6-digit key is the credential, once (no login)
import pairingRoute from "../controllers/v1/pairing/pairing.controller.js";
router.use("/v1/pair", pairingRoute);

// PLAN-002 paired staff phones — Authorization: App <token>, scoped to one venue
import appRoute from "../controllers/v1/app/app.controller.js";
import { requirePairedApp } from "../middlewares/pairedAppAuth.middleware.js";
router.use("/v1/app", requirePairedApp, appRoute);

// CR-001 Google Drive per court — Google redirects the staff browser here after
// its consent screen; the signed `state` is the credential (no login)
import googleOAuthRoute from "../controllers/v1/oauth/google.controller.js";
router.use("/v1/oauth/google", googleOAuthRoute);

// PLAN-003 Phase F: Xendit's payment webhooks — its x-callback-token is the
// credential (no login); the invoice is then read back from Xendit's API
import xenditWebhookRoute from "../controllers/v1/webhooks/xendit.controller.js";
router.use("/v1/webhooks/xendit", xenditWebhookRoute);

// PLAN-012: TLPE's payment notifications — a JWT signed with the company's Secret is
// the credential (no login); the transaction is then read back from TLPE's API
import tlpeWebhookRoute from "../controllers/v1/webhooks/tlpe.controller.js";
router.use("/v1/webhooks/tlpe", tlpeWebhookRoute);

// PLAN-008 phase B: the back office — DGSports' super admins onboard and manage
// companies. Its own sign-in and token audience (utils/platformTokens.js): a staff
// token never passes here, and a back-office token never passes the staff check.
import backofficeAuthRoute from "../controllers/v1/backoffice/auth.controller.js";
import backofficeCompaniesRoute from "../controllers/v1/backoffice/companies.controller.js";
import {
  requirePlatformAdmin,
  requirePlatformPasswordChanged,
} from "../middlewares/platformAuth.middleware.js";
router.use("/v1/backoffice/auth", backofficeAuthRoute);
router.use(
  "/v1/backoffice/companies",
  requirePlatformAdmin,
  requirePlatformPasswordChanged,
  backofficeCompaniesRoute
);
// PLAN-008 phase E: super admins, and the back office's own audit trail
import backofficeAdminsRoute from "../controllers/v1/backoffice/admins.controller.js";
import backofficeActivityRoute from "../controllers/v1/backoffice/activity.controller.js";
router.use("/v1/backoffice/admins", requirePlatformAdmin, requirePlatformPasswordChanged, backofficeAdminsRoute);
router.use("/v1/backoffice/activity", requirePlatformAdmin, requirePlatformPasswordChanged, backofficeActivityRoute);
// CR-065: DGSports-wide settings (the video watermark)
import backofficeSettingsRoute from "../controllers/v1/backoffice/settings.controller.js";
router.use("/v1/backoffice/settings", requirePlatformAdmin, requirePlatformPasswordChanged, backofficeSettingsRoute);
// CR-066: DGSports' own online payment account (every company's players pay into it)
import backofficePaymentsRoute from "../controllers/v1/backoffice/payments.controller.js";
router.use("/v1/backoffice/payments", requirePlatformAdmin, requirePlatformPasswordChanged, backofficePaymentsRoute);
// PLAN-015 phase B: what DGSports owes each company, month by month, and the payouts sent
import backofficePayoutsRoute from "../controllers/v1/backoffice/payouts.controller.js";
router.use("/v1/backoffice/payouts", requirePlatformAdmin, requirePlatformPasswordChanged, backofficePayoutsRoute);

// Exporting the router to be used in the main app
export default router;
