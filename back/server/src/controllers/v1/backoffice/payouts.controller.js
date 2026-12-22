import express from "express";

import { catchAsync, validateBody, validateParams, validateQuery } from "../../../utils/catchAsync.js";
import { sendCsv, toCsv } from "../../../utils/csv.js";
import { moment } from "../../../utils/dateUtils.js";
import {
  fromCents,
  lastMonth,
  makeStatements,
  monthHasEnded,
  monthPeriod,
  recalculateStatement,
  recordPayout,
  removePayout,
  toCents,
} from "../../../utils/payouts.js";
import { companyAudit, recordPlatformAudit } from "../../../utils/platformAudit.js";
import {
  makePayoutsSchema,
  payoutListQuerySchema,
  payoutPaymentParamsSchema,
  payoutStatementParamsSchema,
  recordPayoutSchema,
  removePayoutSchema,
} from "../../../validators/backoffice.validator.js";

/**
 * PLAN-015 phase B — payouts: what DGSports owes each company for the online payments it
 * collected (CR-066), one statement per company per month (utils/payouts.js; made by the
 * payoutStatements job from the 2nd, or Make statements now), and the transfers recorded
 * against it. The money itself is sent outside the system. Mounted at
 * /api/v1/backoffice/payouts behind requirePlatformAdmin + requirePlatformPasswordChanged.
 *
 *   GET    /                               statements (month, company, status) + totals
 *   POST   /make                           last month's (or an ended month's) statements now
 *   GET    /:id                            one statement: breakdown, payouts, lines
 *   GET    /:id/lines.csv                  its lines as CSV
 *   POST   /:id/payments                   Paid (may be less than the balance)
 *   DELETE /:id/payments/:paymentId        remove a payout recorded by mistake (with a reason)
 *   POST   /:id/recalculate                redo its lines and amounts while nothing is paid
 *
 * A Deleted statement or payout, or an unknown ID, is a 404. Every change is in the back
 * office's Activity and (for one company) in that company's own audit trail as DGSports.
 */
const router = express.Router();

const money = (value) => Number(fromCents(toCents(value)));
const monthOf = (periodStart) => String(periodStart).slice(0, 7);
const monthLabel = (periodStart) => moment(String(periodStart).slice(0, 10), "YYYY-MM-DD").format("MMMM YYYY");
const peso = (value) => `₱${Number(value).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const statementView = (s) => {
  const netDue = money(s.netDue);
  const paidAmount = money(s.paidAmount);
  return {
    payoutStatementId: s.payoutStatementId,
    statementCode: s.statementCode,
    company: { companyId: s.companyId, name: s.companyName },
    month: monthOf(s.periodStart),
    periodStart: String(s.periodStart).slice(0, 10),
    periodEnd: String(s.periodEnd).slice(0, 10),
    grossAmount: money(s.grossAmount),
    refundAmount: money(s.refundAmount),
    commissionPercent: Number(s.commissionPercent || 0),
    commissionAmount: money(s.commissionAmount),
    carriedAmount: money(s.carriedAmount),
    netDue,
    paidAmount,
    balance: Math.max(0, Number(fromCents(toCents(netDue) - toCents(paidAmount)))),
    status: s.status,
    madeAt: s.madeAt,
  };
};

const STATEMENT_COLUMNS = `s.payoutStatementId, s.statementCode, s.companyId, c.name AS companyName, s.periodStart,
  s.periodEnd, s.grossAmount, s.refundAmount, s.commissionPercent, s.commissionAmount, s.carriedAmount, s.netDue,
  s.paidAmount, s.status, s.madeAt`;

/** The statement (not Deleted) with its company's name, or null. */
const findStatement = async (db, payoutStatementId) =>
  (
    await db.query(
      `SELECT ${STATEMENT_COLUMNS} FROM payout_statements s
       INNER JOIN companies c ON c.companyId = s.companyId
       WHERE s.payoutStatementId = ? AND s.status != 'Deleted' LIMIT 1`,
      [payoutStatementId]
    )
  )[0] || null;

/**
 * The statement's lines: each payment it counted as collected, and each refund it took off
 * (a negative amount), oldest first.
 */
const statementLines = async (db, payoutStatementId) => {
  const rows = await db.query(
    `SELECT p.paymentId, p.amount, p.paidAt, p.refundedAt, p.provider, p.payoutStatementId,
            p.payoutRefundStatementId, v.name AS venueName, b.bookingCode, ps.signupCode, tt.teamCode
     FROM payments p
     INNER JOIN venues v ON v.venueId = p.venueId
     LEFT JOIN bookings b ON b.bookingId = p.bookingId
     LEFT JOIN play_signups ps ON ps.playSignupId = p.playSignupId
     LEFT JOIN tournament_teams tt ON tt.tournamentTeamId = p.tournamentTeamId
     WHERE p.payoutStatementId = ? OR p.payoutRefundStatementId = ?`,
    [payoutStatementId, payoutStatementId]
  );
  const forLabel = (p) => {
    if (p.bookingCode) return `Booking ${p.bookingCode}`;
    if (p.signupCode) return `Open Play spot ${p.signupCode}`;
    if (p.teamCode) return `Tournament entry ${p.teamCode}`;
    return "Online payment";
  };
  const lines = [];
  for (const p of rows) {
    const base = { paymentId: p.paymentId, venueName: p.venueName, for: forLabel(p), provider: p.provider };
    if (p.payoutStatementId === payoutStatementId) {
      lines.push({ ...base, kind: "Payment", at: p.paidAt, amount: money(p.amount) });
    }
    if (p.payoutRefundStatementId === payoutStatementId) {
      lines.push({ ...base, kind: "Refund", at: p.refundedAt, amount: -money(p.amount) });
    }
  }
  return lines.sort((a, b) => String(a.at).localeCompare(String(b.at)));
};

/** GET / — statements, newest month first, with the filtered totals. */
router.get(
  "/",
  validateQuery(payoutListQuerySchema),
  catchAsync(async (req, res) => {
    const { month, companyId, status, page, pageSize } = req.query;
    const where = ["s.status != 'Deleted'"];
    const params = [];
    if (month) {
      where.push("s.periodStart = ?");
      params.push(monthPeriod(month).periodStart);
    }
    if (companyId) {
      where.push("s.companyId = ?");
      params.push(companyId);
    }
    if (status) {
      where.push("s.status = ?");
      params.push(status);
    }
    const whereSql = where.join(" AND ");
    const [rows, [totals], [latest]] = await Promise.all([
      req.db.query(
        `SELECT ${STATEMENT_COLUMNS} FROM payout_statements s
         INNER JOIN companies c ON c.companyId = s.companyId
         WHERE ${whereSql}
         ORDER BY s.periodStart DESC, c.name ASC
         LIMIT ${Number(pageSize)} OFFSET ${(Number(page) - 1) * Number(pageSize)}`,
        params
      ),
      req.db.query(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(GREATEST(s.netDue, 0)), 0) AS netDue,
                COALESCE(SUM(s.paidAmount), 0) AS paid,
                COALESCE(SUM(GREATEST(s.netDue - s.paidAmount, 0)), 0) AS balance
         FROM payout_statements s WHERE ${whereSql}`,
        params
      ),
      req.db.query(`SELECT MAX(periodStart) AS periodStart FROM payout_statements WHERE status != 'Deleted'`),
    ]);
    return res.sendSuccess("Payouts retrieved successfully", {
      statements: rows.map(statementView),
      totals: { netDue: money(totals.netDue), paid: money(totals.paid), balance: money(totals.balance) },
      // The month the page opens on: the latest with statements, else last month
      latestMonth: latest?.periodStart ? monthOf(latest.periodStart) : lastMonth(),
      pagination: { page: Number(page), pageSize: Number(pageSize), total: Number(totals.total) },
    });
  })
);

/** POST /make — last month's statements now (or an ended month's); one per company, never twice. */
router.post(
  "/make",
  validateBody(makePayoutsSchema),
  catchAsync(async (req, res) => {
    const month = req.body.month || lastMonth();
    if (!monthHasEnded(month)) return res.sendError("That month hasn't ended yet", 400);
    const result = await makeStatements(req.db, { month, madeBy: req.platformAdmin.platformAdminId });
    await recordPlatformAudit(req, {
      action: "PAYOUT_MAKE",
      description: `Made ${result.made.length} payout statement${result.made.length === 1 ? "" : "s"} for ${monthLabel(`${month}-01`)}`,
      metadata: { month, made: result.made.map((m) => m.statementCode) },
    });
    return res.sendSuccess(
      result.made.length > 0 ? "Statements made" : "No new statements — every company with payments has one",
      result
    );
  })
);

/** GET /:id — the breakdown, its payouts (removed ones too), its lines, and what can be done. */
router.get(
  "/:payoutStatementId",
  validateParams(payoutStatementParamsSchema),
  catchAsync(async (req, res) => {
    const statement = await findStatement(req.db, req.params.payoutStatementId);
    if (!statement) return res.sendError("Statement not found", 404);
    const period = monthPeriod(monthOf(statement.periodStart));
    const [payouts, lines, [later], [late]] = await Promise.all([
      req.db.query(
        `SELECT pp.payoutPaymentId, pp.amount, pp.paidOn, pp.method, pp.reference, pp.note, pp.status,
                pp.removedAt, pp.removeReason, pp.dateCreated,
                CONCAT_WS(' ', ra.firstName, ra.lastName) AS recordedByName,
                CONCAT_WS(' ', da.firstName, da.lastName) AS removedByName
         FROM payout_payments pp
         LEFT JOIN platform_admins ra ON ra.platformAdminId = pp.recordedBy
         LEFT JOIN platform_admins da ON da.platformAdminId = pp.removedBy
         WHERE pp.payoutStatementId = ?
         ORDER BY pp.paidOn ASC, pp.id ASC`,
        [statement.payoutStatementId]
      ),
      statementLines(req.db, statement.payoutStatementId),
      req.db.query(
        `SELECT COUNT(*) AS n FROM payout_statements
         WHERE companyId = ? AND periodStart > ? AND status != 'Deleted'`,
        [statement.companyId, period.periodStart]
      ),
      // Payments dated in this month that settled after the statement was made: they're
      // on the next statement (or this one, if it's recalculated)
      req.db.query(
        `SELECT COUNT(*) AS n, COALESCE(SUM(p.amount), 0) AS amount
         FROM payments p INNER JOIN venues v ON v.venueId = p.venueId
         WHERE p.method = 'ONLINE' AND p.paidTo = 'Platform' AND v.companyId = ?
           AND p.payoutStatementId IS NULL AND p.paidAt >= ? AND p.paidAt < ?`,
        [statement.companyId, `${period.periodStart} 00:00:00`, period.endsBefore]
      ),
    ]);
    const view = statementView(statement);
    return res.sendSuccess("Statement retrieved successfully", {
      statement: {
        ...view,
        canRecalculate: view.paidAmount === 0 && Number(later.n) === 0,
        canPay: view.balance > 0,
        lateArrivals: { count: Number(late.n), amount: money(late.amount) },
        payouts: payouts.map((p) => ({
          payoutPaymentId: p.payoutPaymentId,
          amount: money(p.amount),
          paidOn: String(p.paidOn).slice(0, 10),
          method: p.method,
          reference: p.reference,
          note: p.note,
          status: p.status,
          recordedBy: p.recordedByName || null,
          recordedAt: p.dateCreated,
          removedBy: p.removedByName || null,
          removedAt: p.removedAt,
          removeReason: p.removeReason,
        })),
        lines,
      },
    });
  })
);

/** GET /:id/lines.csv — the lines, for reconciling with the company. */
router.get(
  "/:payoutStatementId/lines.csv",
  validateParams(payoutStatementParamsSchema),
  catchAsync(async (req, res) => {
    const statement = await findStatement(req.db, req.params.payoutStatementId);
    if (!statement) return res.sendError("Statement not found", 404);
    const lines = await statementLines(req.db, statement.payoutStatementId);
    const csv = toCsv(
      ["Date", "Type", "Venue", "For", "Provider", "Amount"],
      lines.map((l) => [l.at, l.kind, l.venueName, l.for, l.provider, l.amount])
    );
    return sendCsv(res, `payout-${statement.statementCode}.csv`, csv);
  })
);

/** POST /:id/payments — Paid: a transfer DGSports sent, which may be less than the balance. */
router.post(
  "/:payoutStatementId/payments",
  validateParams(payoutStatementParamsSchema),
  validateBody(recordPayoutSchema),
  catchAsync(async (req, res) => {
    const { amount, paidOn, method, reference, note } = req.body;
    const result = await recordPayout(req.db, {
      payoutStatementId: req.params.payoutStatementId,
      amount,
      paidOn,
      method,
      reference: reference || null,
      note: note || null,
      recordedBy: req.platformAdmin.platformAdminId,
    });
    if (!result.ok) return res.sendError(result.message, null, result.status, result.code);
    await companyAudit(req, {
      action: "PAYOUT_PAYMENT_RECORD",
      companyId: result.statement.companyId,
      description: `Recorded a payout of ${peso(amount)} for ${monthLabel(result.statement.periodStart)} (${method}${reference ? `, ref ${reference}` : ""})`,
      metadata: {
        statementCode: result.statement.statementCode,
        amount,
        paidOn,
        method,
        reference: reference || null,
        status: result.status,
        balance: Number(fromCents(result.balanceCents)),
      },
    });
    const statement = await findStatement(req.db, req.params.payoutStatementId);
    return res.sendSuccess(
      result.status === "Paid" ? "Payout recorded — the statement is paid" : "Payout recorded — partly paid",
      { payoutPaymentId: result.payoutPaymentId, statement: statementView(statement) },
      201
    );
  })
);

/** DELETE /:id/payments/:paymentId — a payout recorded by mistake; kept, marked removed. */
router.delete(
  "/:payoutStatementId/payments/:payoutPaymentId",
  validateParams(payoutPaymentParamsSchema),
  validateBody(removePayoutSchema),
  catchAsync(async (req, res) => {
    const result = await removePayout(req.db, {
      payoutStatementId: req.params.payoutStatementId,
      payoutPaymentId: req.params.payoutPaymentId,
      reason: req.body.reason,
      removedBy: req.platformAdmin.platformAdminId,
    });
    if (!result.ok) return res.sendError(result.message, null, result.status, result.code);
    await companyAudit(req, {
      action: "PAYOUT_PAYMENT_REMOVE",
      companyId: result.statement.companyId,
      description: `Removed a payout of ${peso(result.payout.amount)} for ${monthLabel(result.statement.periodStart)}: ${req.body.reason}`,
      metadata: {
        statementCode: result.statement.statementCode,
        amount: money(result.payout.amount),
        reason: req.body.reason,
        status: result.status,
      },
    });
    const statement = await findStatement(req.db, req.params.payoutStatementId);
    return res.sendSuccess("Payout removed", { statement: statementView(statement) });
  })
);

/** POST /:id/recalculate — redo the lines and amounts (nothing paid, no later statement). */
router.post(
  "/:payoutStatementId/recalculate",
  validateParams(payoutStatementParamsSchema),
  catchAsync(async (req, res) => {
    const result = await recalculateStatement(req.db, { payoutStatementId: req.params.payoutStatementId });
    if (!result.ok) return res.sendError(result.message, null, result.status, result.code);
    const statement = await findStatement(req.db, req.params.payoutStatementId);
    await companyAudit(req, {
      action: "PAYOUT_RECALCULATE",
      companyId: result.companyId,
      description: `Recalculated the payout statement for ${monthLabel(statement.periodStart)}: net due ${peso(money(result.before.netDue))} → ${peso(money(statement.netDue))}`,
      metadata: {
        statementCode: result.statementCode,
        before: { netDue: money(result.before.netDue), commissionPercent: Number(result.before.commissionPercent) },
        after: { netDue: money(statement.netDue), commissionPercent: Number(statement.commissionPercent) },
      },
    });
    return res.sendSuccess("Statement recalculated", { statement: statementView(statement) });
  })
);

export default router;
