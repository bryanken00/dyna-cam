import express from "express";
import { catchAsync, validateBody, validateQuery } from "../../../utils/catchAsync.js";
import { getCurrentTimestampLocal, getTodayDateLocal } from "../../../utils/dateUtils.js";
import { checkPermission } from "../../../middlewares/checkPermission.middleware.js";
import { listPaymentsQuerySchema, refundPaymentSchema } from "../../../validators/payments.validator.js";
import { REFUND_SENDING } from "../../../utils/bookingPayments.js";
import { callerCompany, inCompanyVenues } from "../../../utils/companyScope.js";

/**
 * Payments — every payment recorded (permission: payments): online booking
 * payments, and the cash taken for clips, games and bookings before CR-046.
 *
 *   GET  /                      the list, with totals
 *   GET  /options               venues for the filter
 *   POST /:paymentId/refund     an old cash payment refunded, or a failed online
 *                               refund repaid by hand
 *
 * CR-046 (no payment at the counter) removed Take payment (GET /lookup,
 * POST /) and the online settlement report (GET /settlement).
 *
 * PLAN-008: only the caller's company's venues' payments; another company's
 * :paymentId answers 404.
 */
const router = express.Router();

/** What a payment is for — the list and its count share it (CR-059: search reads them). */
const PAYMENT_JOINS = `FROM payments p
         JOIN venues v ON v.venueId = p.venueId
         LEFT JOIN clips cl ON cl.clipId = p.clipId
         LEFT JOIN recording_sessions s ON s.sessionId = p.sessionId
         LEFT JOIN bookings bk ON bk.bookingId = p.bookingId
         -- PLAN-009: an Open Play spot's payment names its session, not one court
         LEFT JOIN play_signups psu ON psu.playSignupId = p.playSignupId
         LEFT JOIN players psp ON psp.playerId = psu.playerId
         LEFT JOIN play_sessions pss ON pss.playSessionId = psu.playSessionId
         -- …and a tournament entry's, its tournament
         LEFT JOIN tournament_teams tt ON tt.tournamentTeamId = p.tournamentTeamId
         LEFT JOIN tournament_divisions tdv ON tdv.divisionId = tt.divisionId
         LEFT JOIN tournaments trn ON trn.tournamentId = tdv.tournamentId
         LEFT JOIN courts c ON c.courtId = COALESCE(cl.courtId, s.courtId, bk.courtId)
         LEFT JOIN users u ON u.accountId = p.receivedByAccountId
         LEFT JOIN paired_apps pa ON pa.pairedAppId = p.pairedAppId`;

/** `%text%` for LIKE, with the user's own % and _ taken literally. */
const likeOf = (text) => `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;

/**
 * GET /
 * Payments, newest first, with totals for the filter and for today.
 */
router.get(
  "/",
  checkPermission("payments", null, "read"),
  validateQuery(listPaymentsQuerySchema),
  catchAsync(async (req, res) => {
    const { page = 1, pageSize = 20, venueId, status, dateFrom, dateTo, search } = req.query;
    const offset = (page - 1) * pageSize;
    const companyId = callerCompany(req);
    // PLAN-008: only the caller's company's venues
    const params = [companyId];
    let whereClause = `WHERE ${inCompanyVenues("p")}`;
    if (venueId) {
      whereClause += " AND p.venueId = ?";
      params.push(venueId);
    }
    if (status) {
      whereClause += " AND p.status = ?";
      params.push(status);
    }
    if (dateFrom) {
      whereClause += " AND p.paidAt >= ?";
      params.push(`${dateFrom} 00:00:00`);
    }
    if (dateTo) {
      whereClause += " AND p.paidAt <= ?";
      params.push(`${dateTo} 23:59:59`);
    }
    if (search) {
      // CR-059: any payment's code (spaces ignored, any case), or who it was for
      const code = `%${search.replace(/[^A-Za-z0-9]/g, "").toUpperCase()}%`;
      const like = likeOf(search);
      whereClause += ` AND (
        COALESCE(cl.payCode, s.payCode, bk.bookingCode, psu.signupCode, tt.teamCode) LIKE ?
        OR bk.playerName LIKE ? OR bk.email LIKE ?
        OR psu.walkInName LIKE ? OR psu.email LIKE ? OR psp.name LIKE ? OR psp.email LIKE ?
        OR tt.name LIKE ? OR tt.email LIKE ?
      )`;
      params.push(code.length > 2 ? code : like, like, like, like, like, like, like, like, like);
    }

    const today = getTodayDateLocal();
    const venueScope = `${venueId ? " AND venueId = ?" : ""} AND ${inCompanyVenues("payments")}`;
    const venueParams = venueId ? [venueId, companyId] : [companyId];

    const [countRows, payments, totals] = await Promise.all([
      req.db.query(`SELECT COUNT(*) AS total ${PAYMENT_JOINS} ${whereClause}`, params),
      req.db.query(
        `SELECT p.paymentId, p.clipId, p.sessionId, p.bookingId, p.playSignupId, p.tournamentTeamId,
                CASE WHEN p.sessionId IS NOT NULL THEN 'Game'
                     WHEN p.bookingId IS NOT NULL THEN 'Booking'
                     WHEN p.playSignupId IS NOT NULL THEN 'Open Play'
                     WHEN p.tournamentTeamId IS NOT NULL THEN 'Tournament'
                     ELSE 'Clip' END AS kind,
                p.venueId, v.name AS venueName,
                COALESCE(c.name, CONCAT('Open Play: ', pss.title), CONCAT('Tournament: ', trn.name)) AS courtName,
                COALESCE(cl.payCode, s.payCode, bk.bookingCode, psu.signupCode, tt.teamCode) AS payCode,
                COALESCE(cl.requestedAt, s.startAt, bk.startAt, pss.startAt, CONCAT(trn.startDate, ' 00:00:00')) AS requestedAt,
                p.amount, p.method, p.status, p.note, p.paidAt, p.refundedAt, p.refundError,
                COALESCE(CONCAT(u.firstName, ' ', u.lastName), CONCAT(pa.name, ' (phone)'))
                  AS receivedBy
         ${PAYMENT_JOINS}
         ${whereClause}
         ORDER BY p.paidAt DESC, p.id DESC
         LIMIT ? OFFSET ?`,
        [...params, Number(pageSize), Number(offset)]
      ),
      req.db.query(
        `SELECT
           COALESCE(SUM(CASE WHEN paidAt >= ? THEN amount END), 0) AS today,
           COALESCE(SUM(CASE WHEN paidAt >= ? THEN amount END), 0) AS thisMonth,
           SUM(paidAt >= ?) AS countToday
         FROM payments
         WHERE status = 'Paid'${venueScope}`,
        [
          `${today} 00:00:00`,
          `${today.slice(0, 8)}01 00:00:00`,
          `${today} 00:00:00`,
          ...venueParams,
        ]
      ),
    ]);

    const total = countRows[0]?.total || 0;
    return res.sendSuccess("Payments retrieved successfully", {
      payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
      totals: {
        today: Number(totals[0].today),
        thisMonth: Number(totals[0].thisMonth),
        countToday: Number(totals[0].countToday || 0),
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
 * GET /options
 * Venues for the Payments filter — under the payments permission.
 */
router.get(
  "/options",
  checkPermission("payments", null, "read"),
  catchAsync(async (req, res) => {
    const venues = await req.db.query(
      `SELECT venueId, name, status FROM venues
       WHERE status != 'Deleted' AND companyId = ? ORDER BY name ASC`,
      [callerCompany(req)]
    );
    return res.sendSuccess("Payment filter options", { venues });
  })
);

/**
 * POST /:paymentId/refund — the clip (or the game, CR-015) is locked again
 */
router.post(
  "/:paymentId/refund",
  checkPermission("payments", null, "write"),
  validateBody(refundPaymentSchema),
  catchAsync(async (req, res) => {
    const now = getCurrentTimestampLocal();

    let conn;
    try {
      conn = await req.db.beginTransaction();
      const [rows] = await conn.execute(
        `SELECT p.paymentId, p.clipId, p.sessionId, p.bookingId, p.playSignupId, p.tournamentTeamId, p.status,
                p.refundError
         FROM payments p
         WHERE p.paymentId = ? AND ${inCompanyVenues("p")} LIMIT 1 FOR UPDATE`,
        [req.params.paymentId, callerCompany(req)]
      );
      if (rows.length === 0) {
        await req.db.rollback(conn);
        return res.sendError("Payment not found", 404);
      }
      // Phase F: an online refund Xendit refused — staff repaid the player by hand
      if (
        (rows[0].bookingId || rows[0].playSignupId || rows[0].tournamentTeamId) &&
        rows[0].status === "Paid" &&
        rows[0].refundError
      ) {
        if (rows[0].refundError === REFUND_SENDING) {
          await req.db.rollback(conn);
          return res.sendError(
            "The online refund is being sent right now — check again in a minute",
            409
          );
        }
        await conn.execute(
          `UPDATE payments
           SET status = 'Refunded', refundedAt = ?, refundedByAccountId = ?, refundError = NULL,
               note = ?, dateUpdated = ?
           WHERE paymentId = ?`,
          [
            now,
            req.user.accountId,
            (
              req.body.note || `Repaid by hand — online refund failed: ${rows[0].refundError}`
            ).slice(0, 255),
            now,
            rows[0].paymentId,
          ]
        );
        await conn.execute(
          `UPDATE bookings SET paymentStatus = 'Refunded', dateUpdated = ?
           WHERE bookingId = ? AND paymentStatus = 'Paid' AND status = 'Cancelled'
             AND NOT EXISTS (SELECT 1 FROM payments WHERE bookingId = ? AND status = 'Paid')`,
          [now, rows[0].bookingId, rows[0].bookingId]
        );
        // PLAN-009: an Open Play spot the same way
        await conn.execute(
          `UPDATE play_signups SET paymentStatus = 'Refunded', dateUpdated = ?
           WHERE playSignupId = ? AND paymentStatus = 'Paid' AND status IN ('Cancelled', 'Expired')
             AND NOT EXISTS (SELECT 1 FROM payments WHERE playSignupId = ? AND status = 'Paid')`,
          [now, rows[0].playSignupId, rows[0].playSignupId]
        );
        // PLAN-009 phase E: a tournament entry the same way
        await conn.execute(
          `UPDATE tournament_teams SET paymentStatus = 'Refunded', dateUpdated = ?
           WHERE tournamentTeamId = ? AND paymentStatus = 'Paid' AND status IN ('Withdrawn', 'Expired')
             AND NOT EXISTS (SELECT 1 FROM payments WHERE tournamentTeamId = ? AND status = 'Paid')`,
          [now, rows[0].tournamentTeamId, rows[0].tournamentTeamId]
        );
        await req.db.commit(conn);
        return res.sendSuccess("Marked as repaid by hand");
      }
      if (rows[0].tournamentTeamId) {
        await req.db.rollback(conn);
        return res.sendError("This is a tournament entry — refund it by withdrawing the team in Tournaments", 409);
      }
      if (rows[0].playSignupId) {
        await req.db.rollback(conn);
        return res.sendError("This is an Open Play spot — refund it by cancelling the spot in Open Play", 409);
      }
      // PLAN-003: a booking is refunded by cancelling it, which frees its slot too
      if (rows[0].bookingId) {
        await req.db.rollback(conn);
        return res.sendError(
          "This is a court booking — refund it by cancelling the booking in Bookings",
          409
        );
      }
      if (rows[0].status !== "Paid") {
        await req.db.rollback(conn);
        return res.sendError("This payment is already refunded", 409);
      }

      await conn.execute(
        `UPDATE payments
         SET status = 'Refunded', refundedAt = ?, refundedByAccountId = ?,
             note = COALESCE(?, note), dateUpdated = ?
         WHERE paymentId = ?`,
        [now, req.user.accountId, req.body.note || null, now, rows[0].paymentId]
      );
      if (rows[0].sessionId) {
        await conn.execute(
          `UPDATE recording_sessions SET paymentStatus = 'Unpaid', dateUpdated = ?
           WHERE sessionId = ? AND paymentStatus = 'Paid'`,
          [now, rows[0].sessionId]
        );
      } else {
        await conn.execute(
          `UPDATE clips SET paymentStatus = 'Unpaid', dateUpdated = ?
           WHERE clipId = ? AND paymentStatus = 'Paid'`,
          [now, rows[0].clipId]
        );
      }

      await req.db.commit(conn);
      return res.sendSuccess(
        rows[0].sessionId
          ? "Payment refunded — the game's videos are locked again"
          : "Payment refunded — the clip is locked again"
      );
    } catch (err) {
      await req.db.rollback(conn);
      throw err;
    }
  })
);

export default router;
