import { randomPayCode } from "./crypto/tokens.js";
import { getCurrentTimestampLocal, moment } from "./dateUtils.js";

/**
 * PLAN-015 phase B: what DGSports owes each company for the online payments it collected
 * into its own account (CR-066, `payments.paidTo = 'Platform'`), one statement per company
 * per calendar month (Manila), and the transfers it records against it with Paid.
 *
 * A statement **claims** its lines: every unclaimed platform payment of the company's
 * venues dated before the month ends (`payments.payoutStatementId`) and every unclaimed
 * refund of one done before then (`payoutRefundStatementId`). So a refund counts in the
 * month it happens (a paid statement never changes), and a payment that settles after its
 * own month's statement was made lands on the next statement instead of being missed.
 *
 *   commission = round((gross − refunds) × commissionPercent / 100)   (a refund gives it back)
 *   netDue     = gross − refunds − commission + carried               (carried ≤ 0)
 *   netDue ≤ 0 → NothingDue; a negative one is carried into the next statement made.
 *
 * Money is worked in centavos and the commission is rounded once per statement.
 * Writers lock the company row first (making / recalculating), then the statement, so two
 * super admins never claim the same payment twice or pay more than is due.
 */

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const PAYOUT_STATUSES = ["Unpaid", "PartlyPaid", "Paid", "NothingDue"];

// ── Pure helpers ────────────────────────────────────────────────────────────

/** A DECIMAL (string or number) → whole centavos. */
export const toCents = (value) => Math.round(Number(value || 0) * 100);

/** Centavos → a DECIMAL(12,2) string ("1234.50"). */
export const fromCents = (cents) => {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
};

/** Rounds half away from zero, so a refund's commission comes back exactly as it was taken. */
const roundHalfAway = (value) => Math.sign(value) * Math.round(Math.abs(value));

/**
 * The statement's amounts, all in centavos.
 * @param {{ grossCents: number, refundCents: number, commissionPercent: number|string, carriedCents?: number }} input
 * @returns {{ grossCents, refundCents, commissionCents, carriedCents, netDueCents }}
 */
export const statementAmounts = ({ grossCents, refundCents, commissionPercent, carriedCents = 0 }) => {
  const net = grossCents - refundCents;
  // The percentage has 2 decimals: work in hundredths of a percent, so 7.5% is exact
  const basisPoints = Math.round(Number(commissionPercent || 0) * 100);
  const commissionCents = roundHalfAway((net * basisPoints) / 10000);
  return {
    grossCents,
    refundCents,
    commissionCents,
    carriedCents: Math.min(0, carriedCents),
    netDueCents: net - commissionCents + Math.min(0, carriedCents),
  };
};

/** A statement's status from what's due and what's been paid (centavos). */
export const payoutStatus = (netDueCents, paidCents) => {
  if (netDueCents <= 0) return "NothingDue";
  if (paidCents <= 0) return "Unpaid";
  return paidCents >= netDueCents ? "Paid" : "PartlyPaid";
};

/** "2026-11" → { periodStart: "2026-11-01", periodEnd: "2026-11-30", endsBefore: "2026-12-01 00:00:00" } */
export const monthPeriod = (month) => {
  if (!MONTH.test(String(month))) throw new Error(`Not a YYYY-MM month: ${month}`);
  const start = moment.tz(`${month}-01`, "YYYY-MM-DD", TIMEZONE);
  return {
    month,
    periodStart: start.format("YYYY-MM-DD"),
    periodEnd: start.clone().endOf("month").format("YYYY-MM-DD"),
    endsBefore: start.clone().add(1, "month").format("YYYY-MM-DD HH:mm:ss"),
  };
};

/** Last calendar month in Manila ("YYYY-MM"), relative to `now` (a moment; default now). */
export const lastMonth = (now = moment().tz(TIMEZONE)) =>
  now.clone().tz(TIMEZONE).startOf("month").subtract(1, "month").format("YYYY-MM");

/** Whether `month` has ended (only an ended month gets a statement). */
export const monthHasEnded = (month, now = moment().tz(TIMEZONE)) =>
  monthPeriod(month).endsBefore <= now.clone().tz(TIMEZONE).format("YYYY-MM-DD HH:mm:ss");

/** The job makes last month's statements from the 2nd at 02:00 Manila (late webhooks settle first). */
export const statementsDue = (now = moment().tz(TIMEZONE)) => {
  const local = now.clone().tz(TIMEZONE);
  return local.date() > 2 || (local.date() === 2 && local.hour() >= 2);
};

// ── Database ────────────────────────────────────────────────────────────────

/** Platform payments of the company's venues, as a SQL fragment (alias p, venues v). */
const LINE_SCOPE = `p.method = 'ONLINE' AND p.paidTo = 'Platform' AND v.companyId = ?`;

const selectRows = async (conn, sql, params) => {
  const [rows] = await conn.execute(sql, params);
  return rows;
};

const lockCompany = async (conn, companyId) =>
  (
    await selectRows(
      conn,
      `SELECT companyId, name, commissionPercent FROM companies
       WHERE companyId = ? AND status != 'Deleted' LIMIT 1 FOR UPDATE`,
      [companyId]
    )
  )[0] || null;

/** The statement just before `periodStart` (not Deleted), for the carry. */
const previousStatement = async (conn, companyId, periodStart) =>
  (
    await selectRows(
      conn,
      `SELECT payoutStatementId, netDue FROM payout_statements
       WHERE companyId = ? AND periodStart < ? AND status != 'Deleted'
       ORDER BY periodStart DESC LIMIT 1`,
      [companyId, periodStart]
    )
  )[0] || null;

const laterStatementExists = async (conn, companyId, periodStart) =>
  (
    await selectRows(
      conn,
      `SELECT 1 FROM payout_statements
       WHERE companyId = ? AND periodStart > ? AND status != 'Deleted' LIMIT 1`,
      [companyId, periodStart]
    )
  ).length > 0;

/** Whether anything is waiting to be claimed for a month ending before `endsBefore`. */
const hasUnclaimed = async (conn, companyId, endsBefore) => {
  const rows = await selectRows(
    conn,
    `SELECT 1 FROM payments p INNER JOIN venues v ON v.venueId = p.venueId
     WHERE ${LINE_SCOPE}
       AND ((p.payoutStatementId IS NULL AND p.paidAt < ?)
         OR (p.status = 'Refunded' AND p.payoutRefundStatementId IS NULL AND p.refundedAt < ?))
     LIMIT 1`,
    [companyId, endsBefore, endsBefore]
  );
  return rows.length > 0;
};

/**
 * Claim the month's lines for the statement and write its amounts (inside the caller's
 * transaction, with the company row locked). Keeps `paidAmount` as it is.
 */
const fillStatement = async (conn, { statementId, company, period, paidCents = 0 }) => {
  await conn.execute(
    `UPDATE payments p INNER JOIN venues v ON v.venueId = p.venueId
     SET p.payoutStatementId = ?
     WHERE ${LINE_SCOPE} AND p.payoutStatementId IS NULL AND p.paidAt < ?`,
    [statementId, company.companyId, period.endsBefore]
  );
  await conn.execute(
    `UPDATE payments p INNER JOIN venues v ON v.venueId = p.venueId
     SET p.payoutRefundStatementId = ?
     WHERE ${LINE_SCOPE} AND p.status = 'Refunded' AND p.payoutRefundStatementId IS NULL AND p.refundedAt < ?`,
    [statementId, company.companyId, period.endsBefore]
  );
  const [[gross], [refunds]] = await Promise.all([
    selectRows(conn, `SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE payoutStatementId = ?`, [
      statementId,
    ]),
    selectRows(conn, `SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE payoutRefundStatementId = ?`, [
      statementId,
    ]),
  ]);
  const previous = await previousStatement(conn, company.companyId, period.periodStart);
  const amounts = statementAmounts({
    grossCents: toCents(gross.total),
    refundCents: toCents(refunds.total),
    commissionPercent: company.commissionPercent,
    carriedCents: previous ? toCents(previous.netDue) : 0,
  });
  await conn.execute(
    `UPDATE payout_statements
     SET grossAmount = ?, refundAmount = ?, commissionPercent = ?, commissionAmount = ?, carriedAmount = ?,
         netDue = ?, status = ?, dateUpdated = ?
     WHERE payoutStatementId = ?`,
    [
      fromCents(amounts.grossCents),
      fromCents(amounts.refundCents),
      company.commissionPercent,
      fromCents(amounts.commissionCents),
      fromCents(amounts.carriedCents),
      fromCents(amounts.netDueCents),
      payoutStatus(amounts.netDueCents, paidCents),
      getCurrentTimestampLocal(),
      statementId,
    ]
  );
  return amounts;
};

const insertStatement = async (conn, { companyId, period, madeBy, now }) => {
  const [[{ id }]] = await conn.execute(`SELECT UUID() AS id`);
  const prefix = `PO-${period.month.replace("-", "")}-`;
  for (let attempt = 0; ; attempt += 1) {
    const statementCode = `${prefix}${randomPayCode(4)}`;
    try {
      await conn.execute(
        `INSERT INTO payout_statements
           (payoutStatementId, statementCode, companyId, periodStart, periodEnd, status, madeAt, madeBy,
            dateCreated, dateUpdated)
         VALUES (?, ?, ?, ?, ?, 'Unpaid', ?, ?, ?, ?)`,
        [id, statementCode, companyId, period.periodStart, period.periodEnd, now, madeBy || null, now, now]
      );
      return { payoutStatementId: id, statementCode };
    } catch (err) {
      // Only a statement code collision is retried; the (company, month) one means it exists
      if (err.code !== "ER_DUP_ENTRY" || !String(err.message).includes("statementCode") || attempt >= 4) throw err;
    }
  }
};

/**
 * Insert a company's statement for `month` and claim its lines, on a connection already in
 * a transaction with the company row locked (`makeStatement` does both; the demo seed calls
 * it directly). `company` is { companyId, commissionPercent }.
 */
export const claimStatement = async (conn, { company, month, madeBy = null, now = getCurrentTimestampLocal() }) => {
  const period = monthPeriod(month);
  const { payoutStatementId, statementCode } = await insertStatement(conn, {
    companyId: company.companyId,
    period,
    madeBy,
    now,
  });
  const amounts = await fillStatement(conn, { statementId: payoutStatementId, company, period });
  return { payoutStatementId, statementCode, amounts };
};

/**
 * Make one company's statement for `month` (YYYY-MM, ended). Idempotent: an existing
 * statement for the month, a later one, or nothing to claim and nothing carried → none.
 * @returns {Promise<{ made: boolean, reason?: "NO_COMPANY"|"EXISTS"|"LATER_EXISTS"|"NOTHING", payoutStatementId?, statementCode?, netDueCents? }>}
 */
export const makeStatement = async (db, { companyId, month, madeBy = null }) => {
  const period = monthPeriod(month);
  let conn;
  try {
    conn = await db.beginTransaction();
    const company = await lockCompany(conn, companyId);
    if (!company) {
      await db.rollback(conn);
      return { made: false, reason: "NO_COMPANY" };
    }
    const existing = await selectRows(
      conn,
      `SELECT payoutStatementId FROM payout_statements WHERE companyId = ? AND periodStart = ? LIMIT 1`,
      [companyId, period.periodStart]
    );
    if (existing.length > 0) {
      await db.rollback(conn);
      return { made: false, reason: "EXISTS", payoutStatementId: existing[0].payoutStatementId };
    }
    if (await laterStatementExists(conn, companyId, period.periodStart)) {
      await db.rollback(conn);
      return { made: false, reason: "LATER_EXISTS" };
    }
    const previous = await previousStatement(conn, companyId, period.periodStart);
    const carried = previous ? Math.min(0, toCents(previous.netDue)) : 0;
    if (carried === 0 && !(await hasUnclaimed(conn, companyId, period.endsBefore))) {
      await db.rollback(conn);
      return { made: false, reason: "NOTHING" };
    }
    const { payoutStatementId, statementCode, amounts } = await claimStatement(conn, { company, month, madeBy });
    await db.commit(conn);
    return { made: true, payoutStatementId, statementCode, netDueCents: amounts.netDueCents };
  } catch (err) {
    if (conn) await db.rollback(conn).catch(() => {});
    throw err;
  }
};

/**
 * Last month's (or `month`'s) statements for every company that has something to claim or
 * a negative balance to carry. → { month, made: [{ companyId, payoutStatementId, statementCode }] }
 */
export const makeStatements = async (db, { month = lastMonth(), madeBy = null } = {}) => {
  const period = monthPeriod(month);
  const companies = await db.query(
    `SELECT c.companyId FROM companies c
     WHERE c.status != 'Deleted'
       AND NOT EXISTS (SELECT 1 FROM payout_statements s WHERE s.companyId = c.companyId AND s.periodStart >= ?)
     ORDER BY c.id`,
    [period.periodStart]
  );
  const made = [];
  for (const { companyId } of companies) {
    const result = await makeStatement(db, { companyId, month, madeBy });
    if (result.made) made.push({ companyId, payoutStatementId: result.payoutStatementId, statementCode: result.statementCode });
  }
  return { month, made };
};

/** A failure the caller turns into an HTTP reply. */
const refuse = (status, code, message) => ({ ok: false, status, code, message });

const lockStatement = async (conn, payoutStatementId) =>
  (
    await selectRows(
      conn,
      `SELECT * FROM payout_statements WHERE payoutStatementId = ? AND status != 'Deleted' LIMIT 1 FOR UPDATE`,
      [payoutStatementId]
    )
  )[0] || null;

/**
 * Redo a statement's lines and amounts (a payment that settled late, a commission
 * fixed) — only while nothing is paid on it and no later statement exists.
 */
export const recalculateStatement = async (db, { payoutStatementId }) => {
  let conn;
  try {
    conn = await db.beginTransaction();
    const [peek] = await conn.execute(
      `SELECT companyId FROM payout_statements WHERE payoutStatementId = ? AND status != 'Deleted' LIMIT 1`,
      [payoutStatementId]
    );
    if (peek.length === 0) {
      await db.rollback(conn);
      return refuse(404, "NOT_FOUND", "Statement not found");
    }
    const company = await lockCompany(conn, peek[0].companyId);
    const statement = await lockStatement(conn, payoutStatementId);
    if (!company || !statement) {
      await db.rollback(conn);
      return refuse(404, "NOT_FOUND", "Statement not found");
    }
    if (toCents(statement.paidAmount) > 0) {
      await db.rollback(conn);
      return refuse(409, "PAYOUT_ALREADY_PAID", "Part of this statement is paid — it can't be recalculated");
    }
    const periodStart = String(statement.periodStart).slice(0, 10); // DATE comes back as a string (dateStrings)
    if (await laterStatementExists(conn, company.companyId, periodStart)) {
      await db.rollback(conn);
      return refuse(409, "PAYOUT_LATER_STATEMENT", "A later month's statement exists — this one can't be recalculated");
    }
    await conn.execute(`UPDATE payments SET payoutStatementId = NULL WHERE payoutStatementId = ?`, [payoutStatementId]);
    await conn.execute(`UPDATE payments SET payoutRefundStatementId = NULL WHERE payoutRefundStatementId = ?`, [
      payoutStatementId,
    ]);
    const before = {
      netDue: statement.netDue,
      grossAmount: statement.grossAmount,
      refundAmount: statement.refundAmount,
      commissionPercent: statement.commissionPercent,
    };
    const amounts = await fillStatement(conn, {
      statementId: payoutStatementId,
      company,
      period: monthPeriod(periodStart.slice(0, 7)),
    });
    await db.commit(conn);
    return { ok: true, companyId: company.companyId, statementCode: statement.statementCode, before, amounts };
  } catch (err) {
    if (conn) await db.rollback(conn).catch(() => {});
    throw err;
  }
};

/** Recount an (already locked) statement's paid amount from its Active payouts and set its status. */
export const settlePaid = async (conn, statement, now) => {
  const [[{ total }]] = await conn.execute(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM payout_payments WHERE payoutStatementId = ? AND status = 'Active'`,
    [statement.payoutStatementId]
  );
  const paidCents = toCents(total);
  const status = payoutStatus(toCents(statement.netDue), paidCents);
  await conn.execute(
    `UPDATE payout_statements SET paidAmount = ?, status = ?, dateUpdated = ? WHERE payoutStatementId = ?`,
    [fromCents(paidCents), status, now, statement.payoutStatementId]
  );
  return { paidCents, status, balanceCents: Math.max(0, toCents(statement.netDue) - paidCents) };
};

/**
 * Paid: record a transfer against a statement. It may be less than the balance (the
 * status becomes PartlyPaid), never more (409 PAYOUT_OVERPAID). The statement row is
 * locked, so two at once never pay more than is due.
 */
export const recordPayout = async (
  db,
  { payoutStatementId, amount, paidOn, method, reference = null, note = null, recordedBy = null }
) => {
  const amountCents = toCents(amount);
  let conn;
  try {
    conn = await db.beginTransaction();
    const statement = await lockStatement(conn, payoutStatementId);
    if (!statement) {
      await db.rollback(conn);
      return refuse(404, "NOT_FOUND", "Statement not found");
    }
    const netDueCents = toCents(statement.netDue);
    const balanceCents = netDueCents - toCents(statement.paidAmount);
    if (netDueCents <= 0) {
      await db.rollback(conn);
      return refuse(409, "PAYOUT_NOTHING_DUE", "Nothing is due on this statement");
    }
    if (amountCents > balanceCents) {
      await db.rollback(conn);
      return refuse(
        409,
        "PAYOUT_OVERPAID",
        balanceCents <= 0
          ? "This statement is already fully paid"
          : `That's more than the balance of ₱${fromCents(balanceCents)}`
      );
    }
    const now = getCurrentTimestampLocal();
    const [[{ id }]] = await conn.execute(`SELECT UUID() AS id`);
    await conn.execute(
      `INSERT INTO payout_payments
         (payoutPaymentId, payoutStatementId, amount, paidOn, method, reference, note, recordedBy, status,
          dateCreated, dateUpdated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)`,
      [id, payoutStatementId, fromCents(amountCents), paidOn, method, reference, note, recordedBy, now, now]
    );
    const settled = await settlePaid(conn, statement, now);
    await db.commit(conn);
    return { ok: true, payoutPaymentId: id, statement, ...settled };
  } catch (err) {
    if (conn) await db.rollback(conn).catch(() => {});
    throw err;
  }
};

/** Remove a payout recorded by mistake (soft delete, with who and why); the paid amount is recounted. */
export const removePayout = async (db, { payoutStatementId, payoutPaymentId, reason, removedBy = null }) => {
  let conn;
  try {
    conn = await db.beginTransaction();
    const statement = await lockStatement(conn, payoutStatementId);
    const [payouts] = statement
      ? await conn.execute(
          `SELECT * FROM payout_payments
           WHERE payoutPaymentId = ? AND payoutStatementId = ? AND status = 'Active' LIMIT 1 FOR UPDATE`,
          [payoutPaymentId, payoutStatementId]
        )
      : [[]];
    if (!statement || payouts.length === 0) {
      await db.rollback(conn);
      return refuse(404, "NOT_FOUND", "Payout not found");
    }
    const now = getCurrentTimestampLocal();
    await conn.execute(
      `UPDATE payout_payments
       SET status = 'Deleted', removedBy = ?, removedAt = ?, removeReason = ?, dateUpdated = ?
       WHERE payoutPaymentId = ?`,
      [removedBy, now, reason, now, payoutPaymentId]
    );
    const settled = await settlePaid(conn, statement, now);
    await db.commit(conn);
    return { ok: true, statement, payout: payouts[0], ...settled };
  } catch (err) {
    if (conn) await db.rollback(conn).catch(() => {});
    throw err;
  }
};
