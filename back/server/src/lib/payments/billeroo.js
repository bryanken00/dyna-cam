import { moment } from "../../utils/dateUtils.js";
import { PaymentError, readJson } from "./errors.js";

/**
 * PLAN-012 — Billeroo (AltPayNet's fulfillment platform, developers.billeroo.com):
 * every payment TLPE confirms is posted here so AltPayNet can reconcile and settle
 * it. One call, Post Transaction:
 *
 *   POST /transaction/post   Authorization: <integrator token> (no Bearer, no signing)
 *   { payment: { merchantReference, gatewayReference, sku, billAmount, serviceFee,
 *                paymentDate, postingDate, option }, customParameters }
 *   200 → data { reference, statusCode "OK.00.05", statusDescription "Payment Posted" }
 *   400 / 401 / 422 (messages) → refused
 *
 * BUG-055: Billeroo reads its dates as UTC (a Manila time looks 8 hours ahead and is
 * refused, "Must be a date in the past or in the present."), so the Manila times we
 * keep are sent in UTC.
 *
 * jobs/billerooPosts.js queues and retries; this file only makes the call.
 * BILLEROO_API_URL points it at a fake server in tests.
 */

const API_URL = () => (process.env.BILLEROO_API_URL || "https://fs-api.billeroo.com").replace(/\/+$/, "");
const REQUEST_TIMEOUT_MS = 15000;
const FORMAT = "YYYY-MM-DD HH:mm:ss";

/** "2026-12-09 13:48:50" (Manila) → "2026-12-09 05:48:50" (UTC), as Billeroo reads it. */
export const billerooDate = (manila) => moment.tz(manila, FORMAT, "Asia/Manila").utc().format(FORMAT);
const POSTED = "OK.00.05";

export class BillerooError extends PaymentError {
  constructor(message, details = {}) {
    super(message, details);
    this.name = "BillerooError";
  }
}

const messagesOf = (json) => {
  const list = json?.messages || json?.data?.messages || json?.errors;
  if (Array.isArray(list)) return list.map((m) => (typeof m === "string" ? m : m?.message || JSON.stringify(m))).join("; ");
  if (list && typeof list === "object") return Object.values(list).flat().join("; ");
  return json?.message || json?.data?.statusDescription || null;
};

/**
 * Post one confirmed payment.
 *
 * @param {Object} payment
 * @param {string} payment.merchantReference - ours ("booking-K7QM2P")
 * @param {string} payment.gatewayReference - TLPE's transaction_id
 * @param {string} payment.sku
 * @param {number} payment.billAmount
 * @param {number} payment.serviceFee
 * @param {string} payment.paymentDate - "YYYY-MM-DD HH:mm:ss" (Manila)
 * @param {string} payment.postingDate - "YYYY-MM-DD HH:mm:ss" (Manila)
 * @param {string|null} payment.option - the payment method's code
 * @param {{ token: string }} account
 * @returns {Promise<{ reference: string|null }>}
 */
export const postTransaction = async (payment, account) => {
  if (!account?.token) throw new BillerooError("Billeroo is not set up", { code: "NOT_CONFIGURED" });
  let res;
  try {
    res = await fetch(`${API_URL()}/transaction/post`, {
      method: "POST",
      headers: { Authorization: account.token, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        payment: {
          merchantReference: payment.merchantReference,
          gatewayReference: payment.gatewayReference,
          sku: payment.sku || "",
          billAmount: payment.billAmount,
          serviceFee: payment.serviceFee || 0,
          paymentDate: billerooDate(payment.paymentDate),
          postingDate: billerooDate(payment.postingDate),
          option: payment.option || "",
        },
        customParameters: {},
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new BillerooError(`Billeroo could not be reached (${err.name || "network error"})`, { transient: true });
  }
  const json = await readJson(res);
  if (res.status < 200 || res.status >= 300) {
    throw new BillerooError(messagesOf(json) || `Billeroo answered ${res.status}`, {
      status: res.status,
      code: res.status === 401 ? "UNAUTHORIZED" : json?.data?.statusCode || null,
      transient: res.status >= 500 || res.status === 429,
    });
  }
  const data = json?.data || json || {};
  if (data.statusCode && data.statusCode !== POSTED) {
    throw new BillerooError(data.statusDescription || `Billeroo answered ${data.statusCode}`, {
      status: res.status,
      code: data.statusCode,
    });
  }
  return { reference: data.reference ? String(data.reference) : null };
};
