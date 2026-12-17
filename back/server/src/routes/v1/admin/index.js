import { Router } from "express";
import passport from "passport";

import authController from "../../../controllers/v1/auth/auth.controller.js";
import usersController from "../../../controllers/v1/admin/users.controller.js";
import rolesController from "../../../controllers/v1/admin/roles.controller.js";
import permissionsController from "../../../controllers/v1/admin/permissions.controller.js";
import userPermissionsController from "../../../controllers/v1/admin/user-permissions.controller.js";
import auditTrailController from "../../../controllers/v1/admin/audit-trail.controller.js";
import settingsController from "../../../controllers/v1/admin/settings.controller.js";
import dashboardController from "../../../controllers/v1/admin/dashboard.controller.js";
import venuesController from "../../../controllers/v1/admin/venues.controller.js";
import courtsController from "../../../controllers/v1/admin/courts.controller.js";
import clipsController from "../../../controllers/v1/admin/clips.controller.js";
import sessionsController from "../../../controllers/v1/admin/sessions.controller.js";
import paymentsController from "../../../controllers/v1/admin/payments.controller.js";
import bookingSettingsController from "../../../controllers/v1/admin/booking-settings.controller.js";
import closuresController from "../../../controllers/v1/admin/closures.controller.js";
import bookingsController from "../../../controllers/v1/admin/bookings.controller.js";
import companyPaymentsController from "../../../controllers/v1/admin/company-payments.controller.js";
import openPlayController from "../../../controllers/v1/admin/open-play.controller.js";
import tournamentsController from "../../../controllers/v1/admin/tournaments.controller.js";
import clubsController from "../../../controllers/v1/admin/clubs.controller.js";
import watermarkController from "../../../controllers/v1/admin/watermark.controller.js";
import { auditTrail } from "../../../middlewares/auditTrail.middleware.js";
import { requirePasswordChanged } from "../../../middlewares/requirePasswordChanged.middleware.js";

const router = Router();
// A valid JWT
const requireJwt = passport.authenticate("jwt", { session: false });
// ...and no pending forced password change
const requireAuth = [requireJwt, requirePasswordChanged];

// Public routes (no auth required)
router.use("/auth", authController);

// Protected routes (JWT required + auto audit logging)
router.use("/users", requireAuth, auditTrail("users"), usersController);
router.use("/roles", requireAuth, auditTrail("roles"), rolesController);
// JWT only: the layout loads the caller's own permissions to draw the sidebar,
// which must still work while a password change is pending. Read-only data.
router.use("/permissions", requireJwt, permissionsController);
router.use(
  "/user-permissions",
  requireAuth,
  auditTrail("user-permissions"),
  userPermissionsController
);
router.use("/audit-trail", requireAuth, auditTrailController);
router.use("/settings", requireAuth, auditTrail("settings"), settingsController);
router.use("/dashboard", requireAuth, dashboardController);

// Dyna Cam (PLAN-001)
router.use("/venues", requireAuth, auditTrail("venues"), venuesController);
router.use("/courts", requireAuth, auditTrail("courts"), courtsController);
router.use("/clips", requireAuth, auditTrail("clips"), clipsController);
router.use("/sessions", requireAuth, auditTrail("sessions"), sessionsController);
router.use("/payments", requireAuth, auditTrail("payments"), paymentsController);

// Court booking (PLAN-003)
router.use(
  "/booking-settings",
  requireAuth,
  auditTrail("booking_settings"),
  bookingSettingsController
);
router.use("/closures", requireAuth, auditTrail("closures"), closuresController);
router.use("/bookings", requireAuth, auditTrail("bookings"), bookingsController);
// PLAN-008 phase C: the company's own Xendit account (write-only keys)
router.use("/company-payments", requireAuth, auditTrail("company-payments"), companyPaymentsController);
// PLAN-009 phase C: Open Play sessions, their spots and weekly series
router.use("/open-play", requireAuth, auditTrail("open_play"), openPlayController);
// PLAN-009 phase E: tournaments — divisions, teams, the draw, matches
router.use("/tournaments", requireAuth, auditTrail("tournaments"), tournamentsController);
// PLAN-009 phase F: clubs and their members
router.use("/clubs", requireAuth, auditTrail("clubs"), clubsController);
// CR-066 (standalone): the video watermark (main's back office Settings, CR-065)
router.use("/watermark", requireAuth, auditTrail("watermark"), watermarkController);


export default router;
