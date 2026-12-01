import express from "express";
import { catchAsync, validateBody, validateQuery } from "../../../utils/catchAsync.js";
import { getCurrentTimestampLocal, getTodayDateLocal, moment } from "../../../utils/dateUtils.js";
import { checkPermission } from "../../../middlewares/checkPermission.middleware.js";
import { minutesToTime, quote } from "../../../utils/bookingPrice.js";
import { DAY_MINUTES, findConflict, loadVenueHours } from "../../../utils/courtTimeline.js";
import { bookingManageUrl } from "../../../utils/clips.js";
import { checkInBooking } from "../../../utils/bookingCheckIn.js";
import { advanceSessions } from "../../../utils/sessions.js";
import { runPaymentFollowUps } from "../../../utils/bookingPayments.js";
import { isOnlinePaymentOn } from "../../../lib/payments/xendit.js";
import { paymentAccountForCompany } from "../../../utils/companyPayments.js";
import { callerCompany, courtInCompany, inCompanyVenues } from "../../../utils/companyScope.js";
import {
  describeSlot,
  sendBookingEmail,
  sendCreatedEmail,
} from "../../../utils/bookingEmails.js";
import {
  addMinutesTo,
  cancelBooking,
  conflictMessage,
  createBooking,
  expireHolds,
  markNoShow,
  moveBooking,
  toStartLocal,
} from "../../../utils/bookings.js";
import {
  cancelBookingSchema,
  createBookingSchema,
  dayQuerySchema,
  listBookingsQuerySchema,
  moveBookingSchema,
  quoteQuerySchema,
} from "../../../validators/bookings.validator.js";

/**
 * PLAN-003 Phase B — court bookings at the desk (Admin → Dyna Cam → Bookings).
 * Permission: bookings. Taking money (Paid now, Record payment) also needs
 * payments write, like every other payment.
 *
 * The writes live in utils/bookings.js (shared with the player's booking page
 * from Phase C); each runs in a transaction that locks the court row first.
 *
 * PLAN-008: everything is the caller's company's — a booking of another company's
 * venue is 404 (router.param below), and a court sent in a body must be the company's.
 */
const router = express.Router();

/** PLAN-008: a :bookingId of another company's venue answers 404, like a missing one. */
router.param("bookingId", async (req, res, next, bookingId) => {
  try {
    const rows = await req.db.query(
      `SELECT 1 FROM bookings b JOIN venues v ON v.venueId = b.venueId
       WHERE b.bookingId = ? AND v.companyId = ? LIMIT 1`,
      [bookingId, callerCompany(req)]
    );
    if (rows.length === 0) return res.sendError("Booking not found", 404);
    return next();
  } catch (err) {
    return next(err);
  }
});

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";
const FORMAT = "YYYY-MM-DD HH:mm:ss";

const BOOKING_COLUMNS = `b.bookingId, b.venueId, v.name AS venueName, b.courtId, c.name AS courtName,
  b.startAt, b.endAt, b.playerName, b.phone, b.email, b.price, b.paymentStatus, b.payMethod,
  b.source, b.bookingCode, b.holdExpiresAt, b.sessionId, b.rescheduledCount, b.cancelledAt,
  b.cancelledBy, b.cancelReason, b.confirmationSentAt, b.reminderSentAt, b.cancelledEmailSentAt, b.status, b.dateCreated,
  b.dateUpdated, CONCAT(u.firstName, ' ', u.lastName) AS createdBy`;

const BOOKING_FROM = `bookings b
  JOIN venues v ON v.venueId = b.venueId AND v.status != 'Deleted'
  JOIN courts c ON c.courtId = b.courtId
  LEFT JOIN users u ON u.accountId = b.createdByAccountId`;

const toBooking = (row) => ({
  ...row,
  price: Number(row.price),
  durationMinutes: moment
    .tz(row.endAt, FORMAT, TIMEZONE)
    .diff(moment.tz(row.startAt, FORMAT, TIMEZONE), "minutes"),
});

/** Only "Paid now (cash)" takes money — that also needs payments write. */
const peso = (amount) => `₱${amount.toLocaleString("en-PH")}`;

/** What a cancel did with the money: cash to hand back, online refunds sent or failed. */
const cancelMessage = (cash, online) => {
  const parts = [];
  if (cash > 0) parts.push(`refund ${peso(cash)} cash to the player`);
  if (online.refunded > 0) parts.push(`${peso(online.refunded)} refunded online through Xendit`);
  if (online.failed > 0) {
    parts.push(`the online refund of ${peso(online.failed)} failed — try it again or repay by hand`);
  }
  return parts.length ? `Booking cancelled — ${parts.join("; ")}` : "Booking cancelled";
};

/** Run one utils/bookings.js write in a transaction and answer with its result. */
const inTransaction = async (req, write) => {
  let conn;
  try {
    conn = await req.db.beginTransaction();
    const result = await write(conn);
    if (result.ok) await req.db.commit(conn);
    else await req.db.rollback(conn);
    return result;
  } catch (err) {
    await req.db.rollback(conn);
    throw err;
  }
};

/**
 * GET /options
 * Venues and their courts for the Bookings filters and the New booking drawer.
 */
router.get(
  "/options",
  checkPermission("bookings", null, "read"),
  catchAsync(async (req, res) => {
    const companyId = callerCompany(req);
    const [venues, courts] = await Promise.all([
      req.db.query(
        `SELECT venueId, name, status FROM venues
         WHERE status != 'Deleted' AND companyId = ? ORDER BY name ASC`,
        [companyId]
      ),
      req.db.query(
        `SELECT c.courtId, c.venueId, c.name, c.status
         FROM courts c JOIN venues v ON v.venueId = c.venueId AND v.status != 'Deleted'
         WHERE c.status != 'Deleted' AND v.companyId = ?
         ORDER BY c.name ASC`,
        [companyId]
      ),
    ]);
    return res.sendSuccess("Booking options", { venues, courts });
  })
);

/**
 * GET /?venueId&courtId&status&dateFrom&dateTo&search
 * Bookings (soonest first by default) and the venue's numbers for today.
 */
router.get(
  "/",
  checkPermission("bookings", null, "read"),
  validateQuery(listBookingsQuerySchema),
  catchAsync(async (req, res) => {
    const { page, pageSize, search, venueId, courtId, status, dateFrom, dateTo, sortOrder } =
      req.query;
    await expireHolds(req.db, { venueId });
    const offset = (page - 1) * pageSize;
    const companyId = callerCompany(req);
    const params = [];

    // No status filter → hide soft-deleted. Explicit ?status=Deleted → show them.
    let whereClause = status ? "WHERE b.status = ?" : "WHERE b.status != 'Deleted'";
    if (status) params.push(status);
    // PLAN-008: only the caller's company's venues
    whereClause += " AND v.companyId = ?";
    params.push(companyId);
    if (venueId) {
      whereClause += " AND b.venueId = ?";
      params.push(venueId);
    }
    if (courtId) {
      whereClause += " AND b.courtId = ?";
      params.push(courtId);
    }
    if (dateFrom) {
      whereClause += " AND b.startAt >= ?";
      params.push(`${dateFrom} 00:00:00`);
    }
    if (dateTo) {
      whereClause += " AND b.startAt <= ?";
      params.push(`${dateTo} 23:59:59`);
    }
    if (search) {
      // BUG-026: a phone typed without (or with other) spaces still matches the stored
      // `0912 3456 789` — compare digits only
      const digits = search.replace(/\D/g, "");
      const phoneDigits = digits.length >= 3 ? " OR REPLACE(b.phone, ' ', '') LIKE ?" : "";
      whereClause +=
        ` AND (b.playerName LIKE ? OR b.phone LIKE ?${phoneDigits} OR b.email LIKE ? OR b.bookingCode LIKE ?)`;
      const like = `%${search}%`;
      params.push(like, like);
      if (phoneDigits) params.push(`%${digits}%`);
      params.push(like, like.replace(/\s+/g, "").toUpperCase());
    }
    const safeSortOrder = sortOrder === "DESC" ? "DESC" : "ASC";

    const today = getTodayDateLocal();
    const now = getCurrentTimestampLocal();
    const weekAgo = moment().tz(TIMEZONE).subtract(7, "days").format(FORMAT);
    // PLAN-008: the numbers are the company's (and the venue's, when one is picked)
    const scope = (table) => `${venueId ? " AND venueId = ?" : ""} AND ${inCompanyVenues(table)}`;
    const scopeParams = venueId ? [venueId, companyId] : [companyId];

    const [countRows, bookings, stats, revenue] = await Promise.all([
      req.db.query(`SELECT COUNT(*) AS total FROM ${BOOKING_FROM} ${whereClause}`, params),
      req.db.query(
        `SELECT ${BOOKING_COLUMNS} FROM ${BOOKING_FROM}
         ${whereClause}
         ORDER BY b.startAt ${safeSortOrder}
         LIMIT ? OFFSET ?`,
        [...params, Number(pageSize), Number(offset)]
      ),
      req.db.query(
        `SELECT
           SUM(startAt >= ? AND startAt < ? AND status NOT IN ('Cancelled', 'Expired', 'Deleted'))
             AS today,
           SUM(status = 'Pending' AND holdExpiresAt > ?) AS unpaid,
           SUM(status = 'NoShow' AND startAt >= ?) AS noShowsThisWeek
         FROM bookings
         WHERE 1 = 1${scope("bookings")}`,
        [
          `${today} 00:00:00`,
          moment.tz(today, "YYYY-MM-DD", TIMEZONE).add(1, "day").format(FORMAT),
          now,
          weekAgo,
          ...scopeParams,
        ]
      ),
      req.db.query(
        `SELECT COALESCE(SUM(amount), 0) AS revenueToday
         FROM payments
         WHERE bookingId IS NOT NULL AND status = 'Paid' AND paidAt >= ?${scope("payments")}`,
        [`${today} 00:00:00`, ...scopeParams]
      ),
    ]);

    const total = countRows[0]?.total || 0;
    return res.sendSuccess("Bookings retrieved successfully", {
      bookings: bookings.map(toBooking),
      stats: {
        today: Number(stats[0].today || 0),
        unpaid: Number(stats[0].unpaid || 0),
        noShowsThisWeek: Number(stats[0].noShowsThisWeek || 0),
        revenueToday: Number(revenue[0].revenueToday || 0),
      },
      pagination: {
        page: Number(page),
        pageSize: Number(pageSize),
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  })
);

/**
 * GET /day?venueId&date
 * One day at a venue for the courts × hours grid: its opening hours, courts,
 * bookings (not cancelled or expired), games and closures.
 */
router.get(
  "/day",
  checkPermission("bookings", null, "read"),
  validateQuery(dayQuerySchema),
  catchAsync(async (req, res) => {
    const { venueId, date } = req.query;
    const venues = await req.db.query(
      `SELECT venueId, name FROM venues
       WHERE venueId = ? AND status != 'Deleted' AND companyId = ? LIMIT 1`,
      [venueId, callerCompany(req)]
    );
    if (venues.length === 0) {
      return res.sendError("Venue not found", 404);
    }
    await expireHolds(req.db, { venueId });

    // CR-049: the day runs to its closing — the next morning when it closes late
    const hours = await loadVenueHours(req.db, venueId);
    const day = hours.get(moment.tz(date, "YYYY-MM-DD", TIMEZONE).day());
    const dayStart = `${date} 00:00:00`;
    const dayEnd = moment
      .tz(dayStart, FORMAT, TIMEZONE)
      .add(Math.max(day?.closesAt || 0, DAY_MINUTES), "minutes")
      .format(FORMAT);
    const window = [dayEnd, dayStart];

    const [courts, bookings, games, closures] = await Promise.all([
      req.db.query(
        `SELECT courtId, name, status FROM courts
         WHERE venueId = ? AND status != 'Deleted'
         ORDER BY name ASC`,
        [venueId]
      ),
      req.db.query(
        `SELECT ${BOOKING_COLUMNS} FROM ${BOOKING_FROM}
         WHERE b.venueId = ? AND b.status NOT IN ('Cancelled', 'Expired', 'Deleted')
           AND b.startAt < ? AND b.endAt > ?
         ORDER BY b.startAt ASC`,
        [venueId, ...window]
      ),
      req.db.query(
        `SELECT s.sessionId, s.courtId, s.bookingId, s.playerName, s.status, s.startAt, s.endAt,
                s.openEnded
         FROM recording_sessions s
         WHERE s.venueId = ? AND s.status NOT IN ('Cancelled', 'Failed')
           AND s.startAt < ? AND s.endAt > ?
         ORDER BY s.startAt ASC`,
        [venueId, ...window]
      ),
      req.db.query(
        `SELECT closureId, courtId, startAt, endAt, reason FROM court_closures
         WHERE venueId = ? AND status = 'Active' AND startAt < ? AND endAt > ?
         ORDER BY startAt ASC`,
        [venueId, ...window]
      ),
    ]);

    return res.sendSuccess("Day retrieved successfully", {
      date,
      venueName: venues[0].name,
      hours: day ? { opensAt: minutesToTime(day.opensAt), closesAt: minutesToTime(day.closesAt) } : null,
      courts,
      bookings: bookings.map(toBooking),
      games: games.map(({ openEnded, ...g }) => ({ ...g, openEnded: Number(openEnded) === 1 })),
      closures,
    });
  })
);

/**
 * GET /quote?courtId&date&startTime&durationMinutes&bookingId?
 * The price of a slot and whether it's free, for the New booking / Move drawers.
 */
router.get(
  "/quote",
  checkPermission("bookings", null, "read"),
  validateQuery(quoteQuerySchema),
  catchAsync(async (req, res) => {
    const { courtId, date, startTime, durationMinutes, bookingId } = req.query;
    const courts = await req.db.query(
      `SELECT c.courtId, c.venueId FROM courts c
       JOIN venues v ON v.venueId = c.venueId AND v.status != 'Deleted'
       WHERE c.courtId = ? AND c.status != 'Deleted' AND v.companyId = ? LIMIT 1`,
      [courtId, callerCompany(req)]
    );
    if (courts.length === 0) {
      return res.sendError("Court not found", 404);
    }
    const startLocal = toStartLocal(date, startTime);
    const endLocal = addMinutesTo(startLocal, durationMinutes);
    const [q, conflict] = await Promise.all([
      quote(req.db, { venueId: courts[0].venueId, courtId, startLocal, durationMinutes }),
      findConflict(req.db, {
        courtId,
        startLocal,
        endLocal,
        ignoreBookingId: bookingId || null,
        checkHours: true,
      }),
    ]);
    return res.sendSuccess("Quote", {
      quote: {
        startAt: startLocal,
        endAt: endLocal,
        bookable: q.bookable,
        price: q.bookable ? q.price : null,
        noRateAt: q.bookable ? null : q.at || null,
        // Outside opening hours is allowed at the desk (ignoreHours); the rest isn't
        outsideHours: conflict?.type === "CLOSED",
        conflict: conflict && conflict.type !== "CLOSED" ? conflictMessage(conflict) : null,
        hasPassed: endLocal <= getCurrentTimestampLocal(),
      },
    });
  })
);

/**
 * GET /:bookingId
 * One booking with its payments and its game (once checked in).
 */
router.get(
  "/:bookingId",
  checkPermission("bookings", null, "read"),
  catchAsync(async (req, res) => {
    await expireHolds(req.db);
    const rows = await req.db.query(
      `SELECT ${BOOKING_COLUMNS} FROM ${BOOKING_FROM}
       WHERE b.bookingId = ? AND b.status != 'Deleted'
       LIMIT 1`,
      [req.params.bookingId]
    );
    if (rows.length === 0) {
      return res.sendError("Booking not found", 404);
    }
    const booking = rows[0];

    const [payments, games, tokens] = await Promise.all([
      req.db.query(
        `SELECT p.paymentId, p.amount, p.method, p.status, p.note, p.paidAt, p.refundedAt,
                p.refundError, CONCAT(u.firstName, ' ', u.lastName) AS receivedBy
         FROM payments p
         LEFT JOIN users u ON u.accountId = p.receivedByAccountId
         WHERE p.bookingId = ?
         ORDER BY p.paidAt ASC`,
        [booking.bookingId]
      ),
      booking.sessionId
        ? req.db.query(
            `SELECT sessionId, status, startAt, endAt FROM recording_sessions WHERE sessionId = ?`,
            [booking.sessionId]
          )
        : Promise.resolve([]),
      req.db.query(
        `SELECT b.manageToken, b.orderId, v.checkInEarlyMinutes FROM bookings b
         JOIN venues v ON v.venueId = b.venueId
         WHERE b.bookingId = ?`,
        [booking.bookingId]
      ),
    ]);
    // CR-047: the other bookings paid together with this one
    const paidTogether = tokens[0].orderId
      ? await req.db.query(
          `SELECT b.bookingId, b.bookingCode, b.startAt, b.endAt, b.status, c.name AS courtName
           FROM bookings b JOIN courts c ON c.courtId = b.courtId
           WHERE b.orderId = ? AND b.bookingId != ? AND b.status != 'Deleted'
           ORDER BY b.startAt ASC, c.name ASC`,
          [tokens[0].orderId, booking.bookingId]
        )
      : [];

    return res.sendSuccess("Booking retrieved successfully", {
      booking: {
        ...toBooking(booking),
        // The player's own booking page, for the desk to share
        manageUrl: bookingManageUrl(tokens[0].manageToken),
        // Phase D: Check in is open from then until the booking ends
        checkInFrom: moment
          .tz(booking.startAt, FORMAT, TIMEZONE)
          .subtract(tokens[0].checkInEarlyMinutes, "minutes")
          .format(FORMAT),
        payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
        game: games[0] || null,
        paidTogether,
      },
    });
  })
);

/**
 * POST /
 * A desk booking. CR-046: no payment at the counter — payment: Hold (a pay link:
 * the player pays online by the venue's pay-by time; 409 while online payment is
 * off) · Free (a comp).
 */
router.post(
  "/",
  checkPermission("bookings", null, "write"),
  validateBody(createBookingSchema),
  catchAsync(async (req, res) => {
    const { courtId, date, startTime, durationMinutes, playerName, phone, email, payment } = req.body;
    // PLAN-008: only a court of the caller's company
    if (!(await courtInCompany(req.db, courtId, callerCompany(req)))) {
      return res.sendError("Court not found or not active", 404);
    }
    // PLAN-008: the company's own Xendit pays the link
    if (payment === "Hold" && !isOnlinePaymentOn(await paymentAccountForCompany(req.db, callerCompany(req)))) {
      return res.sendError(
        "Online payment isn't connected, so the player can't pay a link — make it Free, or connect Xendit (Payments → Online payment)",
        409
      );
    }
    const result = await inTransaction(req, (conn) =>
      createBooking(conn, {
        courtId,
        startLocal: toStartLocal(date, startTime),
        durationMinutes,
        playerName,
        phone,
        email,
        payment,
        source: "Desk",
        ignoreHours: req.body.ignoreHours,
        accountId: req.user.accountId,
      })
    );
    if (!result.ok) {
      return res.sendError(result.message, result.status);
    }
    await sendCreatedEmail(req.db, result);
    return res.sendSuccess(
      result.status === "Pending"
        ? "Booking held — the player pays online with the link we sent"
        : "Booking confirmed",
      {
        bookingId: result.bookingId,
        bookingCode: result.bookingCode,
        status: result.status,
        price: result.price,
      },
      201
    );
  })
);

/**
 * PUT /:bookingId/move
 * Another time and/or court at the same venue, same length.
 */
router.put(
  "/:bookingId/move",
  checkPermission("bookings", null, "write"),
  validateBody(moveBookingSchema),
  catchAsync(async (req, res) => {
    const { courtId, date, startTime, reprice, ignoreHours } = req.body;
    // PLAN-008: the booking is the company's (router.param); the new court must be too
    if (courtId && !(await courtInCompany(req.db, courtId, callerCompany(req)))) {
      return res.sendError("Court not found or not active", 404);
    }
    const result = await inTransaction(req, (conn) =>
      moveBooking(conn, {
        bookingId: req.params.bookingId,
        courtId,
        startLocal: toStartLocal(date, startTime),
        reprice,
        ignoreHours,
      })
    );
    if (!result.ok) {
      return res.sendError(result.message, result.status);
    }
    await runPaymentFollowUps(req.db, result.followUp);
    await sendBookingEmail(req.db, req.params.bookingId, "Moved", {
      previous: await describeSlot(req.db, result.from),
    });
    return res.sendSuccess("Booking moved", {
      startAt: result.startAt,
      endAt: result.endAt,
      price: result.price,
    });
  })
);

/**
 * POST /:bookingId/cancel
 * Any time before it's played. refund (default on) refunds what was paid.
 */
router.post(
  "/:bookingId/cancel",
  checkPermission("bookings", null, "write"),
  validateBody(cancelBookingSchema),
  catchAsync(async (req, res) => {
    const { reason, refund } = req.body;
    const result = await inTransaction(req, (conn) =>
      cancelBooking(conn, {
        bookingId: req.params.bookingId,
        by: "Staff",
        reason,
        refund,
        accountId: req.user.accountId,
      })
    );
    if (!result.ok) {
      return res.sendError(result.message, result.status);
    }
    const online = await runPaymentFollowUps(req.db, result.followUp, {
      accountId: req.user.accountId,
      reason: "CANCELLATION",
    });
    // Phase G: after the refunds, so the email says what happened to the money
    await sendBookingEmail(req.db, req.params.bookingId, "Cancelled");
    return res.sendSuccess(cancelMessage(result.refunded, online), {
      refunded: result.refunded,
      refundedOnline: online.refunded,
      refundFailed: online.failed,
    });
  })
);

/**
 * POST /:bookingId/retry-refund
 * Phase F: send a cancelled booking's failed online refunds to Xendit again.
 * Taking money back is a payments action, like refunds everywhere else.
 */
router.post(
  "/:bookingId/retry-refund",
  checkPermission("payments", null, "write"),
  catchAsync(async (req, res) => {
    const rows = await req.db.query(
      `SELECT b.bookingId FROM bookings b
       JOIN venues v ON v.venueId = b.venueId AND v.status != 'Deleted'
       WHERE b.bookingId = ? AND b.status != 'Deleted' LIMIT 1`,
      [req.params.bookingId]
    );
    if (rows.length === 0) {
      return res.sendError("Booking not found", 404);
    }
    const failed = await req.db.query(
      `SELECT paymentId FROM payments
       WHERE bookingId = ? AND status = 'Paid' AND method = 'ONLINE' AND refundError IS NOT NULL`,
      [rows[0].bookingId]
    );
    if (failed.length === 0) {
      return res.sendError("No refund of this booking is waiting to be sent", 409);
    }
    // sendRefunds() claims each one, so a refund being sent right now is left to finish
    const online = await runPaymentFollowUps(
      req.db,
      { refundPaymentIds: failed.map((p) => p.paymentId) },
      { accountId: req.user.accountId, reason: "CANCELLATION" }
    );
    if (online.refunded === 0) {
      const error = online.refunds.find((r) => !r.ok)?.error || "The refund didn't go through";
      return res.sendError(`Refund failed again — ${error}. Repay the player by hand.`, 502);
    }
    return res.sendSuccess(cancelMessage(0, online), {
      refundedOnline: online.refunded,
      refundFailed: online.failed,
    });
  })
);

/**
 * POST /:bookingId/check-in
 * Phase D: staff start the booking's recorded game (the player has no phone,
 * the QR is damaged…). CR-041: after the game was ended early, this resumes
 * the rest of the booked time as a new game. Same window and payment rules as the player's check-in;
 * the recorder box needn't have reported in (like New game).
 */
router.post(
  "/:bookingId/check-in",
  checkPermission("bookings", null, "write"),
  catchAsync(async (req, res) => {
    await advanceSessions(req.db);
    const result = await inTransaction(req, (conn) =>
      checkInBooking(conn, {
        bookingId: req.params.bookingId,
        accountId: req.user.accountId,
      })
    );
    if (!result.ok) {
      return res.sendError(result.message, null, result.status, result.code);
    }
    if (!result.alreadyCheckedIn) await sendBookingEmail(req.db, req.params.bookingId, "GameStarted");
    return res.sendSuccess(
      result.alreadyCheckedIn
        ? "Already checked in"
        : result.resumed
          ? "Recording resumed for the rest of the booking"
          : result.status === "Scheduled"
          ? "Checked in — recording starts at the booked time"
          : "Checked in — recording now",
      { sessionId: result.sessionId, shareUrl: result.shareUrl },
      result.alreadyCheckedIn ? 200 : 201
    );
  })
);

/** What Resend sends: the email that fits where the booking is now. */
const RESEND_KIND = { Pending: "PayAtDesk", Confirmed: "Confirmed", CheckedIn: "GameStarted" };

/**
 * POST /:bookingId/resend
 * Phase G: email the player again — the confirmation (Confirmed), the pay-by
 * email (a desk hold) or the game link (checked in).
 */
router.post(
  "/:bookingId/resend",
  checkPermission("bookings", null, "write"),
  catchAsync(async (req, res) => {
    await expireHolds(req.db);
    const rows = await req.db.query(
      `SELECT b.bookingId, b.email, b.status, b.payMethod FROM bookings b
       JOIN venues v ON v.venueId = b.venueId AND v.status != 'Deleted'
       WHERE b.bookingId = ? AND b.status != 'Deleted' LIMIT 1`,
      [req.params.bookingId]
    );
    if (rows.length === 0) {
      return res.sendError("Booking not found", 404);
    }
    const booking = rows[0];
    if (!booking.email) {
      return res.sendError("This booking has no email — add one by booking again, or share the player's link", 409);
    }
    const kind = RESEND_KIND[booking.status];
    if (!kind || (booking.status === "Pending" && booking.payMethod !== "Desk")) {
      return res.sendError(
        booking.status === "Pending"
          ? "It's waiting for an online payment — share the player's link instead"
          : `There's nothing to resend for a booking that's ${booking.status === "NoShow" ? "a no-show" : booking.status.toLowerCase()}`,
        409
      );
    }

    const result = await sendBookingEmail(req.db, booking.bookingId, kind, { force: true });
    if (result.reason === "NOT_SET_UP") {
      return res.sendError("Email isn't set up on this server (SENDGRID_API_KEY) — nothing was sent", 503);
    }
    if (!result.sent) {
      return res.sendError("The email couldn't be sent — check the address and try again", 502);
    }
    return res.sendSuccess(`Email sent to ${booking.email}`, { kind, to: result.to });
  })
);

/**
 * POST /:bookingId/no-show
 */
router.post(
  "/:bookingId/no-show",
  checkPermission("bookings", null, "write"),
  catchAsync(async (req, res) => {
    const result = await inTransaction(req, (conn) =>
      markNoShow(conn, { bookingId: req.params.bookingId })
    );
    if (!result.ok) {
      return res.sendError(result.message, result.status);
    }
    return res.sendSuccess("Marked as a no-show");
  })
);

/**
 * DELETE /:bookingId
 * Soft delete — for a booking made by mistake. One with payments is cancelled
 * instead, so the money stays accounted for.
 */
router.delete(
  "/:bookingId",
  checkPermission("bookings", null, "write"),
  catchAsync(async (req, res) => {
    const { bookingId } = req.params;
    const now = getCurrentTimestampLocal();
    let conn;
    try {
      conn = await req.db.beginTransaction();
      const [rows] = await conn.execute(
        `SELECT b.bookingId, b.status FROM bookings b
         JOIN venues v ON v.venueId = b.venueId AND v.status != 'Deleted'
         WHERE b.bookingId = ? AND b.status != 'Deleted'
         LIMIT 1 FOR UPDATE`,
        [bookingId]
      );
      if (rows.length === 0) {
        await req.db.rollback(conn);
        return res.sendError("Booking not found", 404);
      }
      if (["CheckedIn", "Completed"].includes(rows[0].status)) {
        await req.db.rollback(conn);
        return res.sendError("This booking has been played — it can't be deleted", 409);
      }
      const [payments] = await conn.execute(
        `SELECT 1 FROM payments WHERE bookingId = ? LIMIT 1`,
        [bookingId]
      );
      if (payments.length > 0) {
        await req.db.rollback(conn);
        return res.sendError("This booking has payments — cancel it instead", 409);
      }
      await conn.execute(
        `UPDATE bookings SET status = 'Deleted', holdExpiresAt = NULL, dateUpdated = ?
         WHERE bookingId = ?`,
        [now, bookingId]
      );
      await req.db.commit(conn);
      return res.sendSuccess("Booking deleted");
    } catch (err) {
      await req.db.rollback(conn);
      throw err;
    }
  })
);

export default router;
