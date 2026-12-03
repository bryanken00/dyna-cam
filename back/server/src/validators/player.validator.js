import { z } from "zod";
import { emptyToUndefined, optionalPhone, optionalString, queryInt } from "./_helpers.js";
import { SKILL_LEVELS, SPORTS } from "../utils/venueFacts.js";

/** PLAN-006: validators for player sign-in (controllers/v1/auth/google, controllers/v1/player). */

// BUG-032: a venue's booking page sends its picked hours along (~29 characters each)
const RETURN_PATH_MAX = 1000;

// GET /auth/google/start?return=<player page> — checked again by safeReturnPath()
export const googleStartQuerySchema = z
  .object({
    // BUG-032: never a 400 on this browser navigation — an over-long path is dropped (the
    // player lands on the default page), and safeReturnPath() checks the rest
    return: z
      .string()
      .optional()
      .transform((v) => (v && v.length > RETURN_PATH_MAX ? undefined : v)),
    // PLAN-009: the mobile app — back to dgsports://signed-in, with a PKCE-style challenge
    app: z.enum(["1"]).optional(),
    challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Invalid challenge").optional(),
    // BUG-018: the web page's per-tab secret — its hash binds the sign-in to this browser
    // (the code then redeems only with it), so nobody can sign a victim in to their account
    bind: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/, "Invalid sign-in").optional(),
  })
  .refine((q) => !q.app || q.challenge, { message: "The app sends a challenge", path: ["challenge"] });

// POST /player/session — the single-use code from the sign-in redirect (randomToken(32))
export const playerSessionSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/, "This sign-in link isn't valid"),
  // PLAN-009: the mobile app's secret for a code it started (RFC 7636 verifier characters)
  verifier: z
    .string()
    .regex(/^[A-Za-z0-9._~-]{43,128}$/, "This sign-in link isn't valid")
    .optional(),
});

// POST /player/session/refresh, /player/session/logout — CR-056: the mobile app sends its
// refresh token; a browser sends none (its token is the HttpOnly cookie), maybe no body at all
export const playerRefreshSchema = z
  .object({
    refreshToken: z.string().min(20).max(2048).optional(),
  })
  .default({});

// GET /player/games?page=&limit=
export const playerGamesQuerySchema = z.object({
  page: queryInt(1, { min: 1, max: 1000 }),
  limit: queryInt(10, { min: 1, max: 50 }),
});

// PATCH /player/me — the player's profile: first sign-in (pre-filled from Google) or later edits
const namePart = (label) =>
  z.string().trim().min(1, `Enter your ${label}`).max(50, `Keep your ${label} under 50 characters`);
export const playerProfileSchema = z.object({
  firstName: namePart("first name"),
  middleName: optionalString(50),
  lastName: namePart("last name"),
  phone: optionalPhone(),
});

// PLAN-009 phase B: PUT /player/sports — one sport's answers; omitted / "" = not said
export const playerSportSchema = z.object({
  sport: z.enum(SPORTS),
  skillLevel: emptyToUndefined(z.enum(SKILL_LEVELS).optional()),
  // A DUPR ID is letters and digits (e.g. "ABC12D")
  duprId: emptyToUndefined(
    z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,20}$/, "Enter your DUPR ID as it shows in the DUPR app").optional()
  ),
  // DUPR ratings run 2.000–8.000, three decimals
  duprRating: emptyToUndefined(
    z.coerce
      .number({ invalid_type_error: "Enter your rating as a number, like 3.512" })
      .min(2, "DUPR ratings start at 2.000")
      .max(8, "DUPR ratings go up to 8.000")
      .transform((v) => Math.round(v * 1000) / 1000)
      .optional()
  ),
});

// PLAN-009 phase B: /player/follows/:venueKey — a venue's public key (utils/venueFacts.js)
export const venueKeyParamsSchema = z.object({
  venueKey: z.string().regex(/^[0-9a-f]{16}$/, "Venue not found"),
});
