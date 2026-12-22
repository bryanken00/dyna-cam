import { logger } from "../../config/logger.js";
import * as payments from "../lib/payments/index.js";
import { getRefund } from "../lib/payments/xendit.js";
import {
  accountForPaidTo,
  paidToOf,
  paymentAccountForVenue,
  paymentMethodProblem,
  platformPaymentAccount,
} from "./companyPayments.js";
import { checkoutRecord, openProviderCheckout, readCheckout } from "./paymentCheckouts.js";
import { postToBilleroo } from "./billerooPosts.js";
import { getCurrentTimestampLocal, moment } from "./dateUtils.js";
import { bookingManageUrl } from "./clips.js";
import { findConflict } from "./courtTimeline.js";
import { sendBookingEmail, sendOrderConfirmedEmail } from "./bookingEmails.js";
import { settlePlayInvoice } from "./playPayments.js";
import { sendPlayEmail } from "./openPlayEmails.js";
import { notifyPlaySpot } from "./playerNotifications.js";
import { settleTeamInvoice } from "./tournamentPayments.js";

/**
 * PLAN-003 Phase F — paying a booking online, and giving the money back.
 * lib/payments/index.js talks to the company's provider (Xendit, or TLPE since
 * PLAN-012); this file decides what a payment means for a booking.
 *
 *   openCheckout()     a hosted checkout for an unpaid, held booking
 *   resumeCheckout()   the booking's open checkout, or a new one while the hold lasts
 *   settleInvoice()    a paid invoice (the webhook, or a player back from the
 *                      checkout) → a payment row, then Confirmed or refunded
 *   sendRefunds()      online payments queued for a refund → Xendit
 *   handleRefundEvent()  Xendit's refund.failed → the payment shows Refund failed
 *   runPaymentFollowUps()  after a cancel / move / desk payment commits: the
 *                      refunds to send and the checkouts to close
 *
 * Money is believed only from the provider's API (readCheckout), never from a
 * webhook body or a redirect, and the amount always comes from bookings.price.
 * PLAN-012: a confirmed TLPE payment is then posted to Billeroo (utils/billerooPosts.js).
 *
 * A refund is two steps so a crash in between can't lose it: inside the
 * cancel's transaction the payment is flagged REFUND_QUEUED; after commit
 * sendRefunds() claims it, calls Xendit, and marks it Refunded — or keeps
 * refundError set, which Admin shows as "Refund failed".
 */

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";
const FORMAT = "YYYY-MM-DD HH:mm:ss";

/** payments.refundError while a refund is on its way (both read as "Refund failed" if stuck). */
export const REFUND_QUEUED = "Refund not sent yet";
export const REFUND_SENDING = "Refund being sent";
/** A refund "being sent" this long ago crashed mid-way; it may be claimed again. */
const STALE_SENDING_MINUTES = 5;

/** A checkout must stay payable at least this long, or it isn't worth opening. */
export const MIN_CHECKOUT_SECONDS = 120;

const fail = (status, message, code) => ({ ok: false, status, message, code });

/** A checkout couldn't be opened (the provider refused or is down). CR-046: no desk to send them to. */
export const CHECKOUT_DOWN =
  "Online payment isn't working right now — try again in a minute, or pick another way to pay";

/** BUG-054: what the player reads when their payment failed — with the provider's reason. */
export const paymentFailedMessage = (reason) =>
  `Your payment didn't go through${reason ? ` (${reason})` : ""} — nothing was charged. Pick a way to pay and try again.`;

/**
 * BUG-054: a checkout its provider says failed (TLPE ER.00.00 — a declined card): kept
 * on our record with its reason (payment_checkouts.failedAt / failureReason), and let
 * go by the booking(s), Open Play spot or tournament team still waiting on it, so
 * their page says it didn't go through and Pay opens a new one. Holds and pay-by times
 * stay. `companyId` (a company's own webhook): only a checkout of that company's venues.
 * `paidTo` (CR-066, the account that said so): only a checkout opened with that account.
 * @returns {Promise<boolean>} false when it isn't a checkout we opened (for that company / account)
 */
export const recordFailedCheckout = async (db, invoice, { companyId = null, paidTo = null } = {}) => {
  const now = getCurrentTimestampLocal();
  const ours = await db.query(
    `SELECT pc.paymentCheckoutId FROM payment_checkouts pc
     JOIN venues v ON v.venueId = pc.venueId
     WHERE pc.provider = ? AND pc.checkoutId = ? ${companyId ? "AND v.companyId = ?" : ""}
       ${paidTo ? "AND pc.paidTo = ?" : ""}
     ORDER BY pc.id DESC LIMIT 1`,
    [invoice.provider, invoice.id, ...(companyId ? [companyId] : []), ...(paidTo ? [paidTo] : [])]
  );
  if (ours.length === 0) return false;
  const reason = invoice.failureReason ? String(invoice.failureReason).slice(0, 255) : null;
  await db.query(
    `UPDATE payment_checkouts
     SET failedAt = COALESCE(failedAt, ?), failureReason = COALESCE(failureReason, ?), dateUpdated = ?
     WHERE paymentCheckoutId = ?`,
    [now, reason, now, ours[0].paymentCheckoutId]
  );
  // Fixed table names: everything that pays through one checkout
  for (const table of ["bookings", "play_signups", "tournament_teams"]) {
    await db.query(
      `UPDATE ${table} SET checkoutId = NULL, checkoutUrl = NULL, dateUpdated = ?
       WHERE checkoutId = ? AND paymentStatus = 'Unpaid'`,
      [now, invoice.id]
    );
  }
  logger.info("Payment: a checkout failed", { checkoutId: invoice.id, reason });
  return true;
};

/** BUG-054: the last checkout for these references failed → `{ reason, at }`, else null. */
export const lastCheckoutFailure = async (db, externalIds) => {
  const ids = externalIds.filter(Boolean);
  if (ids.length === 0) return null;
  const rows = await db.query(
    `SELECT failedAt, failureReason FROM payment_checkouts
     WHERE externalId IN (${ids.map(() => "?").join(", ")})
     ORDER BY id DESC LIMIT 1`,
    ids
  );
  return rows[0]?.failedAt ? { reason: rows[0].failureReason || null, at: rows[0].failedAt } : null;
};

/** Our reference on the Xendit invoice — the code the player already has, never an ID. */
export const invoiceExternalId = (bookingCode) => `booking-${bookingCode}`;
/** CR-047: an order's invoice pays several bookings at once. */
export const orderExternalId = (orderCode) => `order-${orderCode}`;
/**
 * → { kind: "booking"|"order"|"play"|"team", code } or null (not one of ours).
 * PLAN-009: play = an Open Play spot, team = a tournament entry.
 */
const invoiceRef = (externalId) => {
  const match = /^(booking|order|play|team)-([A-Z0-9]{4,12})$/.exec(externalId || "");
  return match ? { kind: match[1], code: match[2] } : null;
};

const cents = (amount) => Math.round(Number(amount) * 100);

const secondsUntil = (local, now) =>
  moment.tz(local, FORMAT, TIMEZONE).diff(moment.tz(now, FORMAT, TIMEZONE), "seconds");

const clock = (local) => moment.tz(local, FORMAT, TIMEZONE).format("h:mm A");

/**
 * How long an online booking's slot is held for its checkout: the venue's
 * onlineHoldMinutes, but never past the start — or, for the hour that's
 * already running (CR-047), never past the booking's end.
 */
export const onlineHoldUntil = ({ startLocal, endLocal, onlineHoldMinutes, now }) => {
  const until = moment.tz(now, FORMAT, TIMEZONE).add(onlineHoldMinutes, "minutes").format(FORMAT);
  const cap = startLocal > now || !endLocal ? startLocal : endLocal;
  return until < cap ? until : cap;
};

/**
 * The account a checkout (invoice) was opened with. CR-066: our record of it
 * (`payment_checkouts.paidTo`) says DGSports' or the company's own; a checkout with no
 * record predates that table and was opened with the venue's company's own account
 * (PLAN-008). A checkout we don't know at all has no account.
 */
export const accountForCheckout = async (db, checkoutId) => {
  const [record] = await db.query(
    `SELECT paidTo, venueId FROM payment_checkouts WHERE checkoutId = ? ORDER BY id DESC LIMIT 1`,
    [checkoutId]
  );
  if (record) return accountForPaidTo(db, record.paidTo, record.venueId);
  const rows = await db.query(
    `SELECT venueId FROM bookings WHERE checkoutId = ?
     UNION SELECT venueId FROM payments WHERE providerRef = ?
     UNION SELECT s.venueId FROM play_signups su
       JOIN play_sessions s ON s.playSessionId = su.playSessionId WHERE su.checkoutId = ?
     UNION SELECT t.venueId FROM tournament_teams tt
       JOIN tournament_divisions d ON d.divisionId = tt.divisionId
       JOIN tournaments t ON t.tournamentId = d.tournamentId WHERE tt.checkoutId = ?
     UNION SELECT venueId FROM payment_checkouts WHERE checkoutId = ?
     LIMIT 1`,
    [checkoutId, checkoutId, checkoutId, checkoutId, checkoutId]
  );
  return rows[0] ? accountForPaidTo(db, "Company", rows[0].venueId) : null;
};

/** Close a checkout so it can't be paid (with its company's account). Never throws: a failure is logged. */
export const expireCheckout = async (checkoutId, account) => {
  // PLAN-012: TLPE can't close a checkout — a late payment is refunded when it's settled
  if (!checkoutId || !payments.isOnlinePaymentOn(account)) return false;
  try {
    const result = await payments.expireInvoice(checkoutId, account);
    return result.expired;
  } catch (err) {
    logger.warn("Payment: could not expire a checkout", { checkoutId, error: err.message });
    return false;
  }
};

/**
 * Open a checkout for a held booking (Pending, Unpaid) and remember it on the
 * booking. Outside a transaction: it calls the provider. PLAN-012: `method` is the
 * player's pick (a TLPE company needs one; Xendit's page offers its own).
 *
 * @returns {Promise<{ ok: true, checkoutUrl: string } | { ok: false, status, message, code? }>}
 */
export const openCheckout = async (db, { bookingId, method = null }) => {
  const now = getCurrentTimestampLocal();
  const rows = await db.query(
    `SELECT b.bookingId, b.venueId, b.bookingCode, b.manageToken, b.startAt, b.endAt, b.price, b.email,
            b.playerName, b.phone,
            b.holdExpiresAt, b.status, b.paymentStatus, c.name AS courtName, v.name AS venueName
     FROM bookings b
     JOIN courts c ON c.courtId = b.courtId
     JOIN venues v ON v.venueId = b.venueId
     WHERE b.bookingId = ? LIMIT 1`,
    [bookingId]
  );
  const b = rows[0];
  if (!b || b.status !== "Pending" || b.paymentStatus !== "Unpaid") {
    return fail(409, "This booking isn't waiting for payment");
  }
  // CR-066: paid into DGSports' account, whatever the venue's company
  const account = await paymentAccountForVenue(db, b.venueId);
  if (!payments.isOnlinePaymentOn(account)) {
    return fail(409, "Online payment isn't available here — please call the venue");
  }
  const problem = await paymentMethodProblem(account, method);
  if (problem) return fail(problem.status, problem.message, problem.code);
  const seconds = b.holdExpiresAt ? secondsUntil(b.holdExpiresAt, now) : 0;
  if (seconds < MIN_CHECKOUT_SECONDS) {
    return fail(409, "The hold on this slot is running out — book it again");
  }

  let invoice;
  try {
    invoice = await openProviderCheckout(db, {
      account,
      venueId: b.venueId,
      externalId: invoiceExternalId(b.bookingCode),
      amount: Number(b.price),
      durationSeconds: seconds,
      returnUrl: `${bookingManageUrl(b.manageToken)}?checkout=done`,
      email: b.email,
      description: `${b.venueName} · ${b.courtName} · ${b.startAt.slice(0, 10)} ${clock(b.startAt)}–${clock(b.endAt)} · Booking ${b.bookingCode}`,
      method,
      customer: { name: b.playerName, email: b.email, phone: b.phone },
    });
  } catch (err) {
    // BUG-054: what the provider answered (TLPE: its status and body), to see why
    logger.error("Payment: could not open a checkout", {
      bookingId,
      method,
      error: err.message,
      code: err.code,
      reply: err.reply,
    });
    return fail(502, CHECKOUT_DOWN);
  }

  // Only while it's still waiting for payment (staff may have acted meanwhile)
  const updated = await db.query(
    `UPDATE bookings SET checkoutId = ?, checkoutUrl = ?, dateUpdated = ?
     WHERE bookingId = ? AND status = 'Pending' AND paymentStatus = 'Unpaid'`,
    [invoice.id, invoice.url, getCurrentTimestampLocal(), bookingId]
  );
  if (Number(updated?.affectedRows || 0) === 0) {
    await expireCheckout(invoice.id, account);
    return fail(409, "This booking isn't waiting for payment");
  }
  return { ok: true, checkoutUrl: invoice.url };
};

/** CR-047: an order's bookings still waiting for this checkout (Pending, Unpaid, hold not run out). */
export const unpaidOrderBookings = (db, orderId, now) =>
  db.query(
    `SELECT b.bookingId, b.bookingCode, b.manageToken, b.startAt, b.endAt, b.price, b.email,
            b.playerName, b.phone, b.holdExpiresAt, b.checkoutId, c.name AS courtName, v.name AS venueName
     FROM bookings b
     JOIN courts c ON c.courtId = b.courtId
     JOIN venues v ON v.venueId = b.venueId
     WHERE b.orderId = ? AND b.status = 'Pending' AND b.paymentStatus = 'Unpaid'
       AND b.holdExpiresAt > ?
     ORDER BY b.startAt ASC, c.name ASC`,
    [orderId, now]
  );

/**
 * CR-047: one Xendit checkout for every booking of an order still waiting for
 * payment — their total, open until the earliest of their holds — remembered
 * on each of them. Outside a transaction: it calls Xendit.
 *
 * @returns {Promise<{ ok: true, checkoutUrl: string } | { ok: false, status, message, code? }>}
 */
export const openOrderCheckout = async (db, { orderId, method = null }) => {
  const now = getCurrentTimestampLocal();
  const [order] = await db.query(
    `SELECT orderId, orderCode, venueId FROM booking_orders WHERE orderId = ? AND status = 'Active' LIMIT 1`,
    [orderId]
  );
  // CR-066: paid into DGSports' account, whatever the venue's company
  const account = order ? await paymentAccountForVenue(db, order.venueId) : null;
  if (!account || !payments.isOnlinePaymentOn(account)) {
    return fail(409, "Online payment isn't available right now — please call the venue");
  }
  const problem = await paymentMethodProblem(account, method);
  if (problem) return fail(problem.status, problem.message, problem.code);
  const items = order ? await unpaidOrderBookings(db, orderId, now) : [];
  if (items.length === 0) return fail(409, "Nothing here is waiting for payment");
  const holdUntil = items.reduce((min, b) => (b.holdExpiresAt < min ? b.holdExpiresAt : min), items[0].holdExpiresAt);
  const seconds = secondsUntil(holdUntil, now);
  if (seconds < MIN_CHECKOUT_SECONDS) {
    return fail(409, "The hold on these courts is running out — book them again");
  }
  const amount = items.reduce((total, b) => total + Number(b.price), 0);
  const lines = items.map((b) => `${b.courtName} ${clock(b.startAt)}–${clock(b.endAt)}`);

  let invoice;
  try {
    invoice = await openProviderCheckout(db, {
      account,
      venueId: order.venueId,
      externalId: orderExternalId(order.orderCode),
      amount,
      durationSeconds: seconds,
      returnUrl: `${bookingManageUrl(items[0].manageToken)}?checkout=done`,
      email: items[0].email,
      description: `${items[0].venueName} · ${items[0].startAt.slice(0, 10)} · ${lines.join(", ")}`.slice(0, 250),
      method,
      customer: { name: items[0].playerName, email: items[0].email, phone: items[0].phone },
    });
  } catch (err) {
    logger.error("Payment: could not open an order checkout", {
      orderId,
      method,
      error: err.message,
      code: err.code,
      reply: err.reply,
    });
    return fail(502, "Online payment isn't working right now — try again in a minute");
  }

  const ids = items.map((b) => b.bookingId);
  const updated = await db.query(
    `UPDATE bookings SET checkoutId = ?, checkoutUrl = ?, dateUpdated = ?
     WHERE bookingId IN (${ids.map(() => "?").join(", ")}) AND status = 'Pending' AND paymentStatus = 'Unpaid'`,
    [invoice.id, invoice.url, getCurrentTimestampLocal(), ...ids]
  );
  if (Number(updated?.affectedRows || 0) !== ids.length) {
    // Something changed meanwhile (staff, a cancel): this total is wrong — don't let it be paid
    await expireCheckout(invoice.id, account);
    await db.query(
      `UPDATE bookings SET checkoutId = NULL, checkoutUrl = NULL WHERE checkoutId = ?`,
      [invoice.id]
    );
    return fail(409, "Something changed in this booking — open it again to pay");
  }
  return { ok: true, checkoutUrl: invoice.url };
};

/**
 * The player's "Pay": reopen the open checkout (same invoice, same page), or
 * open a new one if it expired or no longer matches the price — while the hold lasts.
 * A checkout that turns out to be paid is settled right here. PLAN-012: a TLPE
 * checkout is reopened only for the same payment method.
 *
 * @returns {Promise<{ ok: true, checkoutUrl?: string, paid?: boolean } | { ok: false, ... }>}
 */
export const resumeCheckout = async (db, booking, { method = null } = {}) => {
  // CR-047: a booking made with others is paid with them, in one checkout
  const order = booking.orderId ? { orderId: booking.orderId } : null;
  let expected = Number(booking.price);
  if (order) {
    const items = await unpaidOrderBookings(db, order.orderId, getCurrentTimestampLocal());
    expected = items.reduce((total, b) => total + Number(b.price), 0);
  }
  if (booking.checkoutId) {
    let invoice = null;
    // CR-066: read with the account it was opened with (an older one: the company's own)
    const account = (await accountForCheckout(db, booking.checkoutId)) || (await platformPaymentAccount(db));
    try {
      invoice = await readCheckout(db, booking.checkoutId, account);
    } catch (err) {
      logger.warn("Payment: could not read a checkout", {
        checkoutId: booking.checkoutId,
        error: err.message,
      });
      if (err.transient) {
        return fail(502, "Online payment isn't working right now — try again in a minute");
      }
    }
    if (invoice?.paid) {
      const settled = await settleInvoice(db, invoice.id, { invoice, account });
      if (settled.outcome === "CONFIRMED" || settled.outcome === "ALREADY_RECORDED") {
        return { ok: true, paid: true };
      }
      return fail(409, "That payment couldn't be kept for this booking — it's being refunded");
    }
    if (invoice?.status === "PROCESSING") {
      return fail(409, "Your payment is still being processed — check again in a minute");
    }
    // BUG-054: it failed — remembered (the page says why), and Pay opens a new one
    if (invoice?.status === "FAILED") await recordFailedCheckout(db, invoice);
    if (canReopen(invoice, { method, amount: expected })) return { ok: true, checkoutUrl: invoice.url };
    if (invoice?.status === "PENDING") await expireCheckout(invoice.id, account);
  }
  return order
    ? openOrderCheckout(db, { ...order, method })
    : openCheckout(db, { bookingId: booking.bookingId, method });
};

/**
 * Can the player go back to this open checkout? Still waiting, for the amount owed now,
 * and (PLAN-012, TLPE) opened for the method they picked this time.
 */
const canReopen = (invoice, { method, amount }) =>
  invoice?.status === "PENDING" &&
  Boolean(invoice.url) &&
  (invoice.provider !== "tlpe" || !method || invoice.method === method) &&
  cents(invoice.amount) === cents(amount);

/** Lock a booking by its code — any status, Deleted too (a payment for it still needs a home). */
const lockBookingByCode = async (conn, bookingCode) => {
  const [peek] = await conn.execute(`SELECT courtId FROM bookings WHERE bookingCode = ? LIMIT 1`, [
    bookingCode,
  ]);
  if (peek.length === 0) return null;
  // Court first, then the booking — the lock order every booking writer uses
  await conn.execute(`SELECT courtId FROM courts WHERE courtId = ? LIMIT 1 FOR UPDATE`, [
    peek[0].courtId,
  ]);
  const [rows] = await conn.execute(
    `SELECT * FROM bookings WHERE bookingCode = ? LIMIT 1 FOR UPDATE`,
    [bookingCode]
  );
  return rows[0] || null;
};

/**
 * Should this paid invoice confirm its booking? Otherwise the money goes back.
 * @returns {Promise<{ keep: true } | { keep: false, reason: string, why: string }>}
 */
const decide = async (conn, booking, invoice, now) => {
  if (cents(invoice.amount) !== cents(booking.price)) {
    // An old checkout from before the booking was repriced
    return { keep: false, reason: "OTHERS", why: "AMOUNT_MISMATCH" };
  }
  if (booking.paymentStatus !== "Unpaid") {
    return { keep: false, reason: "DUPLICATE", why: "ALREADY_PAID" };
  }
  if (booking.status === "Pending" && (!booking.holdExpiresAt || booking.holdExpiresAt > now)) {
    return { keep: true };
  }
  // Paid after the hold ran out: still theirs if nobody took the slot meanwhile
  if (["Pending", "Expired"].includes(booking.status) && booking.endAt > now) {
    const conflict = await findConflict(conn, {
      courtId: booking.courtId,
      startLocal: booking.startAt,
      endLocal: booking.endAt,
      ignoreBookingId: booking.bookingId,
      checkHours: true,
      now,
    });
    if (!conflict) return { keep: true };
    return { keep: false, reason: "CANCELLATION", why: "SLOT_TAKEN" };
  }
  return {
    keep: false,
    reason: "CANCELLATION",
    why: `BOOKING_${String(booking.status).toUpperCase()}`,
  };
};

/**
 * A paid Xendit invoice → one payment row (unique providerRef, so a retried
 * webhook records nothing twice), then the booking Paid + Confirmed in the
 * same transaction — or, when the booking can't have it (the slot was lost,
 * it was cancelled or already paid, the price changed), a full refund.
 *
 * @param db - req.db
 * @param {string} invoiceId
 * @param {{ invoice?: object, account?: object, companyId?: string }} [options] - an invoice
 *   already read from Xendit; the account to read it with (default: its booking's venue's
 *   company's — PLAN-008); `companyId` (a company's own webhook): the booking must be a venue
 *   of that company, or nothing changes (WRONG_COMPANY)
 * BUG-054: a checkout the provider says failed is recorded (recordFailedCheckout) → FAILED.
 *
 * @returns {Promise<{ outcome: "NOT_PAID"|"FAILED"|"UNKNOWN_BOOKING"|"ALREADY_RECORDED"|"CONFIRMED"
 *   |"REFUNDED"|"REFUND_FAILED", why?: string, reason?: string|null }>}
 * @throws {PaymentError} when the provider can't be asked (the webhook answers 503, it retries)
 */
export const settleInvoice = async (db, invoiceId, { invoice: known, account, companyId = null } = {}) => {
  const readWith = account || (await accountForCheckout(db, invoiceId));
  let invoice = known;
  if (!invoice) {
    if (!readWith) {
      logger.warn("Payment: a checkout we never opened", { invoiceId });
      return { outcome: "UNKNOWN_BOOKING" };
    }
    invoice = await readCheckout(db, invoiceId, readWith);
  }
  // CR-066: the payment row records whose account the money is in (refunds and
  // payouts follow it) — the account the checkout was confirmed with
  invoice = { ...invoice, paidTo: paidToOf(readWith) };
  if (invoice.status === "FAILED") {
    // CR-066: a failed result changes no money, so it isn't read back — it may only close
    // a checkout of the account that reported it (a webhook's or a Pay's own)
    const recorded = await recordFailedCheckout(db, invoice, {
      companyId,
      paidTo: account ? invoice.paidTo : null,
    });
    return recorded ? { outcome: "FAILED", reason: invoice.failureReason || null } : { outcome: "UNKNOWN_BOOKING" };
  }
  if (!invoice.paid) return { outcome: "NOT_PAID" };
  const ref = invoiceRef(invoice.externalId);
  if (!ref) {
    logger.warn("Payment: a paid checkout that isn't a booking", { invoiceId: invoice.id });
    return { outcome: "UNKNOWN_BOOKING" };
  }
  let result;
  if (ref.kind === "order") result = await settleOrderInvoice(db, invoice, ref.code, companyId);
  else if (ref.kind === "play") result = await settlePlayInvoice(db, invoice, ref.code, companyId);
  else if (ref.kind === "team") result = await settleTeamInvoice(db, invoice, ref.code, companyId);
  else result = await settleBookingInvoice(db, invoice, ref.code, companyId);
  // PLAN-012: every TLPE payment recorded goes to Billeroo — kept or refunded, the money
  // went through TLPE (queued once; never fails the settle)
  if (invoice.provider === "tlpe" && RECORDED.includes(result.outcome)) await postToBilleroo(db, invoice.id);
  return result;
};

const RECORDED = ["CONFIRMED", "REFUNDED", "REFUND_FAILED", "ALREADY_RECORDED"];

/** PLAN-012: TLPE checkouts are polled this long after they open (its notifications may be lost). */
const POLL_TLPE_MINUTES = 120;

/**
 * PLAN-012, every minute (jobs/bookingMaintenance.js): TLPE's notification retries
 * aren't documented, so its checkouts opened in the last two hours that nothing has
 * paid yet are read back with /sync and settled when paid — not one already known to
 * have failed (BUG-054: TLPE limits how often /sync is called). Never throws.
 * @returns {Promise<number>} how many were settled
 */
export const pollTlpeCheckouts = async (db, { now = getCurrentTimestampLocal(), limit = 20 } = {}) => {
  const since = moment.tz(now, FORMAT, TIMEZONE).subtract(POLL_TLPE_MINUTES, "minutes").format(FORMAT);
  const open = await db.query(
    `SELECT pc.checkoutId FROM payment_checkouts pc
     WHERE pc.provider = 'tlpe' AND pc.dateCreated >= ? AND pc.failedAt IS NULL
       AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.providerRef = pc.checkoutId)
     ORDER BY pc.id DESC LIMIT ${Math.max(1, Math.min(100, Number(limit) || 20))}`,
    [since]
  );
  let settled = 0;
  for (const { checkoutId } of open) {
    try {
      const result = await settleInvoice(db, checkoutId);
      if (RECORDED.includes(result.outcome) && result.outcome !== "ALREADY_RECORDED") settled += 1;
    } catch (err) {
      logger.warn("TLPE: could not poll a checkout", { checkoutId, error: err.message });
    }
  }
  return settled;
};

/** A paid `booking-<code>` checkout → one payment row, then Confirmed — or refunded. */
const settleBookingInvoice = async (db, invoice, bookingCode, companyId = null) => {
  const now = getCurrentTimestampLocal();
  let conn;
  let paymentId;
  let decision;
  let bookingId;
  try {
    conn = await db.beginTransaction();
    const booking = await lockBookingByCode(conn, bookingCode);
    if (!booking) {
      await db.rollback(conn);
      logger.warn("Xendit: a paid invoice for no booking", { invoiceId: invoice.id, bookingCode });
      return { outcome: "UNKNOWN_BOOKING" };
    }
    // PLAN-008: a company's webhook settles only its own venues' bookings (another
    // company's Xendit can't pay — or confirm — this booking)
    if (companyId && !(await bookingInCompany(conn, booking.venueId, companyId))) {
      await db.rollback(conn);
      logger.warn("Xendit: a company's invoice names another company's booking", {
        invoiceId: invoice.id,
        bookingCode,
      });
      return { outcome: "WRONG_COMPANY" };
    }
    const [existing] = await conn.execute(
      `SELECT paymentId FROM payments WHERE providerRef = ? LIMIT 1`,
      [invoice.id]
    );
    if (existing.length > 0) {
      await db.rollback(conn);
      return { outcome: "ALREADY_RECORDED" };
    }

    bookingId = booking.bookingId;
    decision = await decide(conn, booking, invoice, now);
    const [uuidRow] = await conn.execute(`SELECT UUID() as id`);
    paymentId = uuidRow[0].id;
    await conn.execute(
      `INSERT INTO payments
         (paymentId, bookingId, venueId, amount, method, provider, paidTo, providerRef, refundError, note,
          status, paidAt, dateCreated, dateUpdated)
       VALUES (?, ?, ?, ?, 'ONLINE', ?, ?, ?, ?, ?, 'Paid', ?, ?, ?)`,
      [
        paymentId,
        booking.bookingId,
        booking.venueId,
        invoice.amount,
        invoice.provider || "xendit",
        invoice.paidTo || "Company",
        invoice.id,
        decision.keep ? null : REFUND_QUEUED,
        decision.keep ? null : `Paid online but not kept (${decision.why}) — refunded`,
        now,
        now,
        now,
      ]
    );

    if (decision.keep) {
      await conn.execute(
        `UPDATE bookings
         SET status = 'Confirmed', paymentStatus = 'Paid', payMethod = 'Online', holdExpiresAt = NULL,
             checkoutId = NULL, checkoutUrl = NULL, dateUpdated = ?
         WHERE bookingId = ?`,
        [now, booking.bookingId]
      );
    } else {
      // Not kept: a hold that ran out reads Expired now; its checkout is spent
      await conn.execute(
        `UPDATE bookings
         SET status = IF(status = 'Pending' AND holdExpiresAt IS NOT NULL AND holdExpiresAt <= ?,
                         'Expired', status),
             checkoutId = IF(checkoutId = ?, NULL, checkoutId),
             checkoutUrl = IF(checkoutId IS NULL, NULL, checkoutUrl),
             dateUpdated = ?
         WHERE bookingId = ?`,
        [now, invoice.id, now, booking.bookingId]
      );
    }
    await db.commit(conn);
  } catch (err) {
    await db.rollback(conn);
    // Two deliveries of the same webhook at once: the other one recorded it
    if (err.code === "ER_DUP_ENTRY") return { outcome: "ALREADY_RECORDED" };
    throw err;
  }

  if (decision.keep) {
    await sendBookingEmail(db, bookingId, "Confirmed");
    return { outcome: "CONFIRMED" };
  }
  logger.warn("Xendit: refunding a payment the booking can't keep", {
    paymentId,
    bookingCode,
    why: decision.why,
  });
  const [sent] = await sendRefunds(db, { paymentIds: [paymentId], reason: decision.reason });
  // Phase G: tell the player why, and that the money is on its way back
  await sendBookingEmail(db, bookingId, "PaymentRefunded", {
    why: decision.why,
    amount: Number(invoice.amount),
    refunded: Boolean(sent?.ok),
  });
  return { outcome: sent?.ok ? "REFUNDED" : "REFUND_FAILED", why: decision.why };
};

/** One online payment row for a booking (inside the caller's transaction). */
const insertOnlinePayment = async (conn, { booking, amount, invoiceId, provider, paidTo, keep, why, now }) => {
  const [uuidRow] = await conn.execute(`SELECT UUID() as id`);
  const paymentId = uuidRow[0].id;
  await conn.execute(
    `INSERT INTO payments
       (paymentId, bookingId, venueId, amount, method, provider, paidTo, providerRef, refundError, note,
        status, paidAt, dateCreated, dateUpdated)
     VALUES (?, ?, ?, ?, 'ONLINE', ?, ?, ?, ?, ?, 'Paid', ?, ?, ?)`,
    [
      paymentId,
      booking.bookingId,
      booking.venueId,
      amount,
      provider || "xendit",
      paidTo || "Company",
      invoiceId,
      keep ? null : REFUND_QUEUED,
      keep ? null : `Paid online but not kept (${why}) — refunded`,
      now,
      now,
      now,
    ]
  );
  return paymentId;
};

/**
 * CR-047: a paid order invoice. Its courts are locked (sorted), then its
 * bookings. The amount must be the sum of the order's unpaid bookings (what the
 * checkout was opened for); then each booking is decided on its own — kept and
 * Confirmed with a payment row of its own price, or that share refunded. A
 * different amount (an old checkout) is refunded whole.
 */
/** PLAN-008: is this venue the company's? (inside the settling transaction) */
const bookingInCompany = async (conn, venueId, companyId) => {
  const [rows] = await conn.execute(`SELECT 1 FROM venues WHERE venueId = ? AND companyId = ? LIMIT 1`, [
    venueId,
    companyId,
  ]);
  return rows.length > 0;
};

const settleOrderInvoice = async (db, invoice, orderCode, companyId = null) => {
  const now = getCurrentTimestampLocal();
  const { provider } = invoice;
  let conn;
  const kept = [];
  const refunds = [];
  try {
    conn = await db.beginTransaction();
    const [orders] = await conn.execute(
      `SELECT orderId, venueId FROM booking_orders WHERE orderCode = ? LIMIT 1`,
      [orderCode]
    );
    if (orders.length === 0) {
      await db.rollback(conn);
      logger.warn("Xendit: a paid invoice for no order", { invoiceId: invoice.id, orderCode });
      return { outcome: "UNKNOWN_BOOKING" };
    }
    if (companyId && !(await bookingInCompany(conn, orders[0].venueId, companyId))) {
      await db.rollback(conn);
      logger.warn("Xendit: a company's invoice names another company's order", {
        invoiceId: invoice.id,
        orderCode,
      });
      return { outcome: "WRONG_COMPANY" };
    }
    const [peek] = await conn.execute(
      `SELECT DISTINCT courtId FROM bookings WHERE orderId = ? ORDER BY courtId`,
      [orders[0].orderId]
    );
    for (const { courtId } of peek) {
      await conn.execute(`SELECT courtId FROM courts WHERE courtId = ? LIMIT 1 FOR UPDATE`, [courtId]);
    }
    const [bookings] = await conn.execute(
      `SELECT * FROM bookings WHERE orderId = ? ORDER BY startAt ASC, courtId ASC FOR UPDATE`,
      [orders[0].orderId]
    );
    const [existing] = await conn.execute(
      `SELECT paymentId FROM payments WHERE providerRef = ? LIMIT 1`,
      [invoice.id]
    );
    if (existing.length > 0 || bookings.length === 0) {
      await db.rollback(conn);
      return existing.length > 0 ? { outcome: "ALREADY_RECORDED" } : { outcome: "UNKNOWN_BOOKING" };
    }

    const unpaid = bookings.filter(
      (b) => b.paymentStatus === "Unpaid" && ["Pending", "Expired"].includes(b.status)
    );
    const expected = unpaid.reduce((total, b) => total + Number(b.price), 0);
    if (unpaid.length === 0 || cents(invoice.amount) !== cents(expected)) {
      // Not what this order owes now (an old checkout): the whole payment goes back
      const home = unpaid[0] || bookings[0];
      const paymentId = await insertOnlinePayment(conn, {
        booking: home,
        amount: invoice.amount,
        invoiceId: invoice.id,
        provider,
        paidTo: invoice.paidTo,
        keep: false,
        why: "AMOUNT_MISMATCH",
        now,
      });
      refunds.push({ paymentId, bookingId: home.bookingId, amount: Number(invoice.amount), why: "AMOUNT_MISMATCH" });
    } else {
      for (const booking of unpaid) {
        const decision = await decide(conn, booking, { amount: booking.price }, now);
        const paymentId = await insertOnlinePayment(conn, {
          booking,
          amount: booking.price,
          invoiceId: invoice.id,
          provider,
          paidTo: invoice.paidTo,
          keep: decision.keep,
          why: decision.why,
          now,
        });
        if (decision.keep) {
          await conn.execute(
            `UPDATE bookings
             SET status = 'Confirmed', paymentStatus = 'Paid', payMethod = 'Online', holdExpiresAt = NULL,
                 checkoutId = NULL, checkoutUrl = NULL, dateUpdated = ?
             WHERE bookingId = ?`,
            [now, booking.bookingId]
          );
          kept.push(booking.bookingId);
        } else {
          await conn.execute(
            `UPDATE bookings
             SET status = IF(status = 'Pending' AND holdExpiresAt IS NOT NULL AND holdExpiresAt <= ?,
                             'Expired', status),
                 checkoutId = IF(checkoutId = ?, NULL, checkoutId),
                 checkoutUrl = IF(checkoutId IS NULL, NULL, checkoutUrl),
                 dateUpdated = ?
             WHERE bookingId = ?`,
            [now, invoice.id, now, booking.bookingId]
          );
          refunds.push({
            paymentId,
            bookingId: booking.bookingId,
            amount: Number(booking.price),
            why: decision.why,
            reason: decision.reason,
          });
        }
      }
    }
    await db.commit(conn);
  } catch (err) {
    await db.rollback(conn);
    if (err.code === "ER_DUP_ENTRY") return { outcome: "ALREADY_RECORDED" };
    throw err;
  }

  // One email for everything kept (CR-047), then each refund on its own
  if (kept.length > 0) await sendOrderConfirmedEmail(db, kept);
  let allSent = true;
  for (const r of refunds) {
    logger.warn("Xendit: refunding an order payment a booking can't keep", r);
    const [sent] = await sendRefunds(db, { paymentIds: [r.paymentId], reason: r.reason || "OTHERS" });
    allSent = allSent && Boolean(sent?.ok);
    await sendBookingEmail(db, r.bookingId, "PaymentRefunded", {
      why: r.why,
      amount: r.amount,
      refunded: Boolean(sent?.ok),
    });
  }
  if (kept.length > 0) return { outcome: "CONFIRMED", kept: kept.length, refunded: refunds.length };
  return { outcome: allSent ? "REFUNDED" : "REFUND_FAILED", why: refunds[0]?.why };
};

/** The booking reads Refunded once every one of its payments is back (cancelled bookings only). */
const markBookingRefunded = (db, bookingId, now) =>
  db.query(
    `UPDATE bookings SET paymentStatus = 'Refunded', dateUpdated = ?
     WHERE bookingId = ? AND paymentStatus = 'Paid' AND status = 'Cancelled'
       AND NOT EXISTS (SELECT 1 FROM payments WHERE bookingId = ? AND status = 'Paid')`,
    [now, bookingId, bookingId]
  );

/** PLAN-009: an Open Play spot reads Refunded once its payments are back (cancelled / expired spots only). */
const markSpotRefunded = (db, playSignupId, now) =>
  db.query(
    `UPDATE play_signups SET paymentStatus = 'Refunded', dateUpdated = ?
     WHERE playSignupId = ? AND paymentStatus = 'Paid' AND status IN ('Cancelled', 'Expired')
       AND NOT EXISTS (SELECT 1 FROM payments WHERE playSignupId = ? AND status = 'Paid')`,
    [now, playSignupId, playSignupId]
  );

/** PLAN-009 phase E: a withdrawn / expired tournament entry reads Refunded once its payments are back. */
const markTeamRefunded = (db, tournamentTeamId, now) =>
  db.query(
    `UPDATE tournament_teams SET paymentStatus = 'Refunded', dateUpdated = ?
     WHERE tournamentTeamId = ? AND paymentStatus = 'Paid' AND status IN ('Withdrawn', 'Expired')
       AND NOT EXISTS (SELECT 1 FROM payments WHERE tournamentTeamId = ? AND status = 'Paid')`,
    [now, tournamentTeamId, tournamentTeamId]
  );

/**
 * Send the refunds of online payments queued for one (refundError set,
 * still Paid). Each is claimed first, so two senders never refund twice.
 * Outside a transaction: it calls the provider. Never throws.
 *
 * @param db - req.db
 * @param {Object} options
 * @param {string[]} options.paymentIds
 * @param {string} [options.reason] - a refund reason (Xendit's codes; TLPE gets them as text)
 * @param {string|null} [options.accountId] - the staff member who asked
 * @returns {Promise<Array<{ paymentId, ok: boolean, amount?: number, error?: string }>>}
 */
export const sendRefunds = async (
  db,
  { paymentIds, reason = "CANCELLATION", accountId = null }
) => {
  const results = [];
  for (const paymentId of paymentIds) {
    const now = getCurrentTimestampLocal();
    const staleBefore = moment
      .tz(now, FORMAT, TIMEZONE)
      .subtract(STALE_SENDING_MINUTES, "minutes")
      .format(FORMAT);
    const claimed = await db.query(
      `UPDATE payments SET refundError = ?, dateUpdated = ?
       WHERE paymentId = ? AND status = 'Paid' AND method = 'ONLINE'
         AND refundError IS NOT NULL AND (refundError != ? OR dateUpdated < ?)`,
      [REFUND_SENDING, now, paymentId, REFUND_SENDING, staleBefore]
    );
    if (Number(claimed?.affectedRows || 0) === 0) {
      results.push({ paymentId, ok: false, error: "Not waiting for a refund" });
      continue;
    }
    const [payment] = await db.query(
      `SELECT paymentId, bookingId, playSignupId, tournamentTeamId, venueId, amount, provider, paidTo, providerRef
       FROM payments WHERE paymentId = ?`,
      [paymentId]
    );
    // CR-066: refunded from the account it was paid into — DGSports', or (paid before
    // CR-066) the company's own
    const account = await accountForPaidTo(db, payment.paidTo, payment.venueId);
    const label = payments.providerLabel(account);

    let error = null;
    let refundId = null;
    if (!payments.isOnlinePaymentOn(account)) {
      error =
        payment.paidTo === "Platform"
          ? "DGSports' online payment account isn't connected"
          : "Paid into the company's own payment account, which isn't connected any more — refund it there";
    } else if (payments.providerOf(account) !== (payment.provider || "xendit")) {
      // PLAN-012: the account changed provider since — the money is in the other one
      error = `Paid through ${payment.provider === "tlpe" ? "TLPE" : "Xendit"}, which isn't connected any more — refund it there`;
    } else {
      try {
        // PLAN-012: TLPE refunds part of a checkout (one booking of an order) with an amount
        const record = payment.provider === "tlpe" ? await checkoutRecord(db, payment.providerRef) : null;
        const sent = await payments.refund(
          {
            invoiceId: payment.providerRef,
            amount: Number(payment.amount),
            referenceId: payment.paymentId,
            reason,
            fullAmount: record ? Number(record.amount) : null,
          },
          account
        );
        if (sent.status === "FAILED") error = `${label} refused it (${sent.failureCode || "FAILED"})`;
        else refundId = sent.id;
      } catch (err) {
        error = `${label} refused it: ${err.code ? `${err.code} — ` : ""}${err.message}`;
      }
    }

    const done = getCurrentTimestampLocal();
    if (error) {
      logger.error("Payment: refund failed", { paymentId, error });
      await db.query(`UPDATE payments SET refundError = ?, dateUpdated = ? WHERE paymentId = ?`, [
        error.slice(0, 255),
        done,
        paymentId,
      ]);
      results.push({ paymentId, ok: false, amount: Number(payment.amount), error });
      continue;
    }
    await db.query(
      `UPDATE payments
       SET status = 'Refunded', refundedAt = ?, refundedByAccountId = ?, providerRefundRef = ?,
           refundError = NULL, dateUpdated = ?
       WHERE paymentId = ?`,
      [done, accountId, refundId, done, paymentId]
    );
    await markBookingRefunded(db, payment.bookingId, done);
    if (payment.playSignupId) await markSpotRefunded(db, payment.playSignupId, done);
    if (payment.tournamentTeamId) await markTeamRefunded(db, payment.tournamentTeamId, done);
    results.push({ paymentId, ok: true, amount: Number(payment.amount) });
  }
  return results;
};

/**
 * Xendit's refund.succeeded / refund.failed: a refund it first accepted may
 * still fail at the e-wallet or bank. Believed only from Xendit's API.
 *
 * @returns {Promise<{ outcome: "UNKNOWN_REFUND"|"NO_CHANGE"|"REFUND_FAILED" }>}
 * @throws {PaymentError} when Xendit can't be asked
 */
export const handleRefundEvent = async (db, refundId, { companyId = null, paidTo = null } = {}) => {
  const rows = await db.query(
    `SELECT p.paymentId, p.bookingId, p.playSignupId, p.tournamentTeamId, p.status, p.venueId, p.paidTo,
            v.companyId
     FROM payments p JOIN venues v ON v.venueId = p.venueId
     WHERE p.providerRefundRef = ? LIMIT 1`,
    [refundId]
  );
  if (rows.length === 0) return { outcome: "UNKNOWN_REFUND" };
  // PLAN-008: a company's webhook speaks only for its own payments; CR-066: DGSports'
  // only for what it collected, a company's only for what it collected before
  if (companyId && rows[0].companyId !== companyId) return { outcome: "UNKNOWN_REFUND" };
  if (paidTo && rows[0].paidTo !== paidTo) return { outcome: "UNKNOWN_REFUND" };
  const found = await getRefund(refundId, await accountForPaidTo(db, rows[0].paidTo, rows[0].venueId));
  if (found.status !== "FAILED" || rows[0].status !== "Refunded") return { outcome: "NO_CHANGE" };

  const now = getCurrentTimestampLocal();
  await db.query(
    `UPDATE payments
     SET status = 'Paid', refundedAt = NULL, refundedByAccountId = NULL, refundError = ?, dateUpdated = ?
     WHERE paymentId = ? AND status = 'Refunded'`,
    [
      `Xendit couldn't complete the refund (${found.failureCode || "FAILED"})`.slice(0, 255),
      now,
      rows[0].paymentId,
    ]
  );
  await db.query(
    `UPDATE bookings SET paymentStatus = 'Paid', dateUpdated = ?
     WHERE bookingId = ? AND paymentStatus = 'Refunded'`,
    [now, rows[0].bookingId]
  );
  await db.query(
    `UPDATE play_signups SET paymentStatus = 'Paid', dateUpdated = ?
     WHERE playSignupId = ? AND paymentStatus = 'Refunded'`,
    [now, rows[0].playSignupId]
  );
  await db.query(
    `UPDATE tournament_teams SET paymentStatus = 'Paid', dateUpdated = ?
     WHERE tournamentTeamId = ? AND paymentStatus = 'Refunded'`,
    [now, rows[0].tournamentTeamId]
  );
  logger.error("Xendit: a refund failed after it was accepted", {
    paymentId: rows[0].paymentId,
    refundId,
  });
  return { outcome: "REFUND_FAILED" };
};

/**
 * What a booking write left for after its commit: close its open checkout
 * (cancelled, moved, paid at the desk) and send its queued online refunds.
 * Never throws.
 *
 * @param db - req.db
 * @param {{ closeCheckoutId?: string|null, venueId?: string, refundPaymentIds?: string[] }} followUp
 *   (venueId: kept for callers; CR-066 closes the checkout with the account it was opened with)
 * @param {{ accountId?: string|null, reason?: string }} [options]
 * @returns {Promise<{ refunded: number, failed: number, refunds: Array }>} refunded / failed in pesos
 */
export const runPaymentFollowUps = async (
  db,
  { closeCheckoutId = null, venueId = null, refundPaymentIds = [], cancelledPlaySignupIds = [] } = {},
  { accountId = null, reason = "CANCELLATION" } = {}
) => {
  if (closeCheckoutId) {
    const account =
      (await accountForCheckout(db, closeCheckoutId)) || (venueId ? await paymentAccountForVenue(db, venueId) : null);
    await expireCheckout(closeCheckoutId, account);
  }
  const refunds = refundPaymentIds.length
    ? await sendRefunds(db, { paymentIds: refundPaymentIds, reason, accountId })
    : [];
  // PLAN-009: a cancelled booking's hosted Open Play — tell its players
  for (const id of cancelledPlaySignupIds) {
    await sendPlayEmail(db, id, "Cancelled");
    await notifyPlaySpot(db, id, "Cancelled");
  }
  const sum = (list) => list.reduce((total, r) => total + (r.amount || 0), 0);
  return {
    refunded: sum(refunds.filter((r) => r.ok)),
    failed: sum(refunds.filter((r) => !r.ok)),
    refunds,
  };
};
