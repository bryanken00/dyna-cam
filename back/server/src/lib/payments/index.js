import { PaymentError } from "./errors.js";
import * as tlpe from "./tlpe.js";
import * as xendit from "./xendit.js";

/**
 * PLAN-012 — one payment API over a company's provider. Each account
 * (utils/companyPayments.js) names its `provider`: "xendit" (the default, PLAN-008
 * phase C) or "tlpe". The payment utils (bookingPayments, playPayments,
 * tournamentPayments) call these and never a provider's client directly, so both
 * work the same way. Every invoice carries `provider`, which the payment row keeps.
 *
 * The CR-033 sandbox stands in for Xendit only; a company connected to TLPE uses
 * TLPE (its test host in test mode).
 */

export { PaymentError };

/** "tlpe" or "xendit" (anything without a TLPE account is Xendit, as before). */
export const providerOf = (account) => (account?.provider === "tlpe" ? "tlpe" : "xendit");

const usesTlpe = (account) => providerOf(account) === "tlpe";

/** What staff and players read: "TLPE" or "Xendit". */
export const providerLabel = (account) => (usesTlpe(account) ? "TLPE" : "Xendit");

/** Is online payment on for this account (its credentials, or for Xendit the sandbox)? */
export const isOnlinePaymentOn = (account) =>
  usesTlpe(account) ? tlpe.isConnected(account) : xendit.isOnlinePaymentOn(account || undefined);

/**
 * The methods a player picks from on our page, `[{ code, label, image }]` — TLPE's
 * options. Empty for Xendit, whose own page offers them.
 */
export const paymentMethods = (account) => (usesTlpe(account) ? tlpe.paymentMethods(account) : []);

/**
 * A hosted checkout. Xendit uses `durationSeconds`; TLPE uses `method` and
 * `customer` (and never expires).
 */
export const createInvoice = async (checkout, account) => {
  if (usesTlpe(account)) return tlpe.createInvoice(checkout, account);
  return { ...(await xendit.createInvoice(checkout, account || undefined)), provider: "xendit" };
};

/** The checkout as the provider has it — the only source a payment is believed from. */
export const getInvoice = async (checkoutId, account) => {
  if (usesTlpe(account)) return tlpe.getInvoice(checkoutId, account);
  return { ...(await xendit.getInvoice(checkoutId, account || undefined)), provider: "xendit" };
};

/** Close an unpaid checkout. TLPE can't: reported as `{ expired: false, unsupported: true }`. */
export const expireInvoice = (checkoutId, account) => {
  if (usesTlpe(account)) return Promise.resolve({ expired: false, unsupported: true });
  return xendit.expireInvoice(checkoutId, account || undefined);
};

/** TLPE takes a reason as text; Xendit one of its codes. */
const REASON_TEXT = {
  CANCELLATION: "Booking cancelled",
  REQUESTED_BY_CUSTOMER: "Requested by the player",
  DUPLICATE: "Paid twice",
  OTHERS: "Payment not kept",
};

/**
 * Give a paid checkout's money back.
 *
 * @param {{ invoiceId: string, amount: number, referenceId: string, reason?: string,
 *   fullAmount?: number|null }} refund - fullAmount: what the checkout took (TLPE: less
 *   than that is a partial refund)
 * @returns {Promise<{ id, status: "PENDING"|"SUCCEEDED"|"FAILED", failureCode }>}
 */
export const refund = ({ invoiceId, amount, referenceId, reason = "CANCELLATION", fullAmount = null }, account) => {
  if (usesTlpe(account)) {
    const partial = fullAmount !== null && Math.round(Number(amount) * 100) < Math.round(Number(fullAmount) * 100);
    return tlpe.refund(
      { transactionId: invoiceId, amount, partial, reason: REASON_TEXT[reason] || REASON_TEXT.OTHERS },
      account
    );
  }
  return xendit.refund({ invoiceId, amount, referenceId, reason }, account || undefined);
};

/** Prove an account's credentials work before saving them. */
export const testConnection = (account) => {
  if (usesTlpe(account)) return tlpe.testConnection(account);
  return xendit.getBalance(account);
};
