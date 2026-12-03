import express from "express";
import { catchAsync, validateParams } from "../../../utils/catchAsync.js";
import { getCurrentTimestampLocal, moment } from "../../../utils/dateUtils.js";
import { dynamicLimiter } from "../../../middlewares/rateLimiter.js";
import { getClientKey } from "../../../utils/rateLimiterService.js";
import { bookingPageUrl, openPlayUrl, playerAppUrl, tournamentUrl } from "../../../utils/clips.js";
import { LIVE_SIGNUP, sessionState } from "../../../utils/openPlay.js";
import {
  APP_NAME,
  clip,
  genericPreview,
  previewImageUrl,
  renderPreviewPage,
} from "../../../utils/linkPreview.js";
import { findVenue } from "../public/booking.controller.js";
import {
  ogBookParamsSchema,
  ogEventParamsSchema,
  ogOpenPlayParamsSchema,
} from "../../../validators/og.validator.js";

/**
 * CR-058 — link previews, no login (mounted at /api/v1/og). nginx sends only
 * link-preview crawlers (Messenger / Facebook, Viber, WhatsApp, X, Slack, Telegram,
 * Discord, LinkedIn, …) here for the player app's shared pages; people get the app.
 *
 *   GET /book/:bookingToken     a venue's booking link → the venue's name, address, logo
 *   GET /events/:publicToken    a tournament → its name, dates, venue, the venue's logo
 *   GET /open-play/:playToken   an Open Play session → its title, time, venue, spots, fee
 *
 * Each answers a small HTML page with og:* and twitter:* tags (utils/linkPreview.js,
 * every value escaped). Only what the public page shows: no business IDs, no names of
 * players. An unknown, turned-off or malformed link gets the generic DGSports tags,
 * still 200 — the reply never says whether a link exists.
 */
const router = express.Router();

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";
const FORMAT = "YYYY-MM-DD HH:mm:ss";

// Per IP: a crawler reads a page once per share (and caches it); a person never comes here
const previewLimiter = dynamicLimiter({
  points: parseInt(process.env.RATE_LIMIT_OG_POINTS || "60", 10),
  duration: 60,
  keyGenerator: (req) => `og:${getClientKey(req)}`,
  message: "Too many requests — try again in a minute.",
});

const send = (res, preview) => {
  res.set("Cache-Control", "public, max-age=600");
  res.type("html");
  return res.status(200).send(renderPreviewPage(preview));
};

const peso = (amount) => `₱${Number(amount).toLocaleString("en-PH")}`;

/** "Sat, Dec 6" / "Sat, Dec 6 – Sun, Dec 7" from DATE strings. */
const dateRange = (start, end) => {
  const a = moment.tz(String(start).slice(0, 10), "YYYY-MM-DD", TIMEZONE);
  const b = moment.tz(String(end).slice(0, 10), "YYYY-MM-DD", TIMEZONE);
  if (!a.isValid()) return "";
  if (!b.isValid() || a.isSame(b, "day")) return a.format("ddd, MMM D, YYYY");
  return `${a.format("ddd, MMM D")} – ${b.format("ddd, MMM D, YYYY")}`;
};

/** "Sat, Dec 6, 6:00 PM – 9:00 PM" from DATETIME strings. */
const timeRange = (startAt, endAt) => {
  const a = moment.tz(startAt, FORMAT, TIMEZONE);
  const b = moment.tz(endAt, FORMAT, TIMEZONE);
  return `${a.format("ddd, MMM D, h:mm A")} – ${b.format("h:mm A")}`;
};

const sentence = (...parts) => parts.filter(Boolean).join(" · ");

router.get(
  "/book/:bookingToken",
  previewLimiter,
  validateParams(ogBookParamsSchema),
  catchAsync(async (req, res) => {
    const { bookingToken } = req.params;
    const venue = bookingToken ? await findVenue(req.db, bookingToken) : null;
    if (!venue) return send(res, genericPreview());
    const name = clip(venue.name, 100);
    return send(res, {
      title: `Book a court at ${name}`,
      description: sentence(
        venue.address ? clip(venue.address, 140) : "",
        `Book a pickleball court at ${name} and pay online on ${APP_NAME}.`
      ),
      url: bookingPageUrl(bookingToken),
      image: previewImageUrl(venue.logoUrl),
    });
  })
);

router.get(
  "/events/:publicToken",
  previewLimiter,
  validateParams(ogEventParamsSchema),
  catchAsync(async (req, res) => {
    const { publicToken } = req.params;
    // The same rule as GET /public/tournaments/:publicToken: not a Draft, at an Active
    // venue of an Active company
    const rows = publicToken
      ? await req.db.query(
          `SELECT t.name, t.description, t.startDate, t.endDate, t.status, t.registrationClosesAt,
                  v.name AS venueName, v.address, v.logoUrl
           FROM tournaments t
           JOIN venues v ON v.venueId = t.venueId AND v.status = 'Active'
           JOIN companies co ON co.companyId = v.companyId AND co.status = 'Active'
           WHERE t.publicToken = ? AND t.status NOT IN ('Draft', 'Deleted') LIMIT 1`,
          [publicToken]
        )
      : [];
    if (!rows.length) return send(res, genericPreview(`${playerAppUrl()}/events`));
    const t = rows[0];
    const now = getCurrentTimestampLocal();
    const registering = t.status === "Open" && t.registrationClosesAt > now;
    return send(res, {
      title: clip(t.name, 110),
      description: sentence(
        t.status === "Cancelled" ? "Cancelled" : "",
        dateRange(t.startDate, t.endDate),
        clip(t.venueName, 80),
        registering ? "Registration open — register your team" : "",
        t.description ? clip(t.description, 160) : ""
      ),
      url: tournamentUrl(publicToken),
      image: previewImageUrl(t.logoUrl),
    });
  })
);

router.get(
  "/open-play/:playToken",
  previewLimiter,
  validateParams(ogOpenPlayParamsSchema),
  catchAsync(async (req, res) => {
    const { playToken } = req.params;
    const now = getCurrentTimestampLocal();
    // The same rule as GET /public/open-play/:playToken (Active venue and company, not Deleted)
    const rows = playToken
      ? await req.db.query(
          `SELECT s.kind, s.title, s.startAt, s.endAt, s.status, s.capacity, s.pricePerHead,
                  s.minLevel, s.maxLevel, v.name AS venueName, v.logoUrl,
                  (SELECT COUNT(*) FROM play_signups ps
                   WHERE ps.playSessionId = s.playSessionId AND ${LIVE_SIGNUP}) AS taken
           FROM play_sessions s
           JOIN venues v ON v.venueId = s.venueId AND v.status = 'Active'
           JOIN companies co ON co.companyId = v.companyId AND co.status = 'Active'
           WHERE s.playToken = ? AND s.status != 'Deleted' LIMIT 1`,
          [now, playToken]
        )
      : [];
    if (!rows.length) return send(res, genericPreview(`${playerAppUrl()}/open-play`));
    const s = rows[0];
    const state = s.status === "Cancelled" ? "Cancelled" : sessionState(s, now);
    const left = Math.max(0, Number(s.capacity) - Number(s.taken));
    const levels =
      s.minLevel && s.maxLevel
        ? s.minLevel === s.maxLevel
          ? `Level ${s.minLevel}`
          : `Levels ${s.minLevel}–${s.maxLevel}`
        : s.minLevel
          ? `Level ${s.minLevel}+`
          : s.maxLevel
            ? `Up to level ${s.maxLevel}`
            : "";
    return send(res, {
      title: `${clip(s.title, 90)} · ${s.kind === "Clinic" ? "Clinic" : "Open Play"} at ${clip(s.venueName, 60)}`,
      description: sentence(
        state === "Cancelled" ? "Cancelled" : state === "Live" ? "On now" : "",
        timeRange(s.startAt, s.endAt),
        levels,
        state === "Scheduled" || state === "Live" ? (left > 0 ? `${left} of ${s.capacity} spots left` : "Full") : "",
        Number(s.pricePerHead) > 0 ? `${peso(s.pricePerHead)} per player` : "Free"
      ),
      url: openPlayUrl(playToken),
      image: previewImageUrl(s.logoUrl),
    });
  })
);

export default router;
