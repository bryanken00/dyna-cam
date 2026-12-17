import crypto from "node:crypto";
import jwt from "jsonwebtoken";

import { PaymentError, readBody } from "./errors.js";

/**
 * PLAN-012 — TLPE (AltPayNet's payment gateway, developers.tlpe.io), a company's
 * online-payment provider beside Xendit. This file is the only place that knows
 * TLPE's API; lib/payments/index.js picks it for a company whose provider is TLPE.
 *
 * An account is `{ provider: "tlpe", authorization, secret, mode, billing }`
 * (utils/companyPayments.js): every call sends `Authorization: <token>`, and the
 * checkout payload is a JWT signed HS256 with the Secret. AltPayNet must whitelist
 * the server's IP, or TLPE refuses every call.
 *
 *   GET  /options     the payment methods: { code, value, image } — `code` is a random JWT
 *                     to open a checkout with, so players pick a stable key made from the
 *                     method's name (methodKey) and the checkout fetches a fresh code
 *   POST /checkout    { payload: JWT } → transaction_id + payment_url (TLPE's page)
 *   POST /sync        { transaction_id } → its status. It does NOT return our reference
 *                     or the amount — utils/paymentCheckouts.js keeps those.
 *   GET  /report/:id  the whole transaction, with `result.message` — why it failed
 *                     (BUG-054: read once, only for a failed one)
 *   POST /refund      { transaction_id, reason[, amount] } — full, or partial with amount;
 *                     the refund is a transaction of its own: data.transaction_id (BUG-056)
 *   notifications     { payload: JWT } signed with the Secret, iss TLPE, aud
 *                     "TLPE Notification", data: the transaction with its `result`. A
 *                     paid one is only a hint: the webhook reads it back with /sync.
 *                     A failed one (BUG-054) is taken as it says — it changes no money.
 *
 * A TLPE checkout has no expiry and can't be cancelled; a payment after our hold ran
 * out is refunded by the settle logic. TLPE_API_URL points the client at a fake
 * server in tests; otherwise the account's mode picks the test or live host.
 * Only /checkout is signed: /sync, /report and /refund are plain JSON (TLPE's docs and
 * its test host — a signed-only /sync is refused with 422; BUG-054).
 */

const HOSTS = { test: "https://test-api.tlpe.io", live: "https://api.tlpe.io" };
const REQUEST_TIMEOUT_MS = 15000;
const OPTIONS_CACHE_MS = 5 * 60 * 1000;
const PAYLOAD_SECONDS = 180;

/** TLPE status codes (`status_code`) → ours. */
const PAID = "OK.00.00";
const PROCESSING = "OK.00.10";
const WAITING = "OK.01.00";
const REFUND_DONE = ["OK.02.00", "OK.04.00"];
const REFUND_PENDING = ["OK.02.10", "OK.03.00", "OK.04.10", "OK.05.00"];

export class TlpeError extends PaymentError {
  /** `reply`: what TLPE answered, `{ status, body }` (raw, cut to 2000 characters) — for diagnosing. */
  constructor(message, { reply = null, ...details } = {}) {
    super(message, details);
    this.name = "TlpeError";
    this.reply = reply;
  }
}

const baseUrl = (account) =>
  (process.env.TLPE_API_URL || HOSTS[account?.mode === "live" ? "live" : "test"]).replace(/\/+$/, "");

/** Are this account's credentials set? */
export const isConnected = (account) =>
  account?.provider === "tlpe" && Boolean(account.authorization) && Boolean(account.secret);

/** A JWT for one call, signed HS256 with the account's Secret (180 seconds to live). */
export const signPayload = (path, method, data, account) =>
  jwt.sign({ path, method, data }, account.secret, {
    algorithm: "HS256",
    expiresIn: PAYLOAD_SECONDS,
    jwtid: crypto.randomUUID(),
  });

/** TLPE puts its status code in a few shapes across endpoints; find it. */
const statusCodeOf = (json) =>
  json?.status_code ||
  json?.data?.status_code ||
  json?.status?.code ||
  (typeof json?.status === "string" ? json.status : null) ||
  json?.code ||
  null;

const messageOf = (json) =>
  json?.status_message ||
  json?.data?.status_message ||
  json?.status?.message ||
  json?.message ||
  (typeof json?.error === "string" ? json.error : null) ||
  null;

/** One call to TLPE → its JSON body, or a TlpeError (HTTP errors only — callers read the status code). */
const request = async (method, path, body, account) => {
  if (!isConnected(account)) throw new TlpeError("TLPE is not set up", { code: "NOT_CONFIGURED" });
  let res;
  try {
    res = await fetch(`${baseUrl(account)}${path}`, {
      method,
      headers: {
        Authorization: account.authorization,
        Accept: "application/json",
        // TLPE's samples send it on every call, GET included
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new TlpeError(`TLPE could not be reached (${err.name || "network error"})`, { transient: true });
  }
  const { text, json } = await readBody(res);
  if (res.status < 200 || res.status >= 300) {
    throw new TlpeError(messageOf(json) || `TLPE answered ${res.status}`, {
      status: res.status,
      code: statusCodeOf(json) || (res.status === 401 || res.status === 403 ? "UNAUTHORIZED" : null),
      transient: res.status >= 500 || res.status === 429,
      // TLPE's JSON as it sent it, or its raw text (cut short)
      reply: { status: res.status, body: json ?? (text || "").slice(0, 2000) },
    });
  }
  return json || {};
};

// ── payment methods ──────────────────────────────────────────────────────────

const optionsCache = new Map();
const cacheKey = (account) =>
  crypto.createHash("sha256").update(`${baseUrl(account)}|${account.authorization}`).digest("hex");

/** A method's stable key from its name: "GCash" → "GCASH", "Credit / Debit Card" → "CREDIT_DEBIT_CARD". */
export const methodKey = (name) =>
  String(name || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);

/** TLPE's options as it sent them, `[{ code, value, image }]` (cached a few minutes; `fresh` skips it). */
const listOptions = async (account, { fresh = false } = {}) => {
  const key = cacheKey(account);
  const hit = optionsCache.get(key);
  if (!fresh && hit && hit.until > Date.now()) return hit.options;
  const json = await request("GET", "/options", undefined, account);
  const list = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : [];
  const options = list.filter((o) => o && o.code && methodKey(o.value || o.name));
  optionsCache.set(key, { options, until: Date.now() + OPTIONS_CACHE_MS });
  return options;
};

/**
 * The methods the player picks from, `[{ code, label, image }]` — `code` is our stable
 * key (methodKey), never TLPE's per-request JWT.
 */
export const paymentMethods = async (account, { fresh = false } = {}) => {
  const seen = new Set();
  const methods = [];
  for (const o of await listOptions(account, { fresh })) {
    const label = String(o.value || o.name);
    const code = methodKey(label);
    if (seen.has(code)) continue;
    seen.add(code);
    methods.push({ code, label, image: o.image || null });
  }
  return methods;
};

/** TLPE's current code for a method key, fetched fresh (its codes are generated per request). */
const optionCodeFor = async (method, account) => {
  const option = (await listOptions(account, { fresh: true })).find((o) => methodKey(o.value || o.name) === method);
  if (!option) throw new TlpeError("That payment method isn't offered by TLPE any more", { code: "UNKNOWN_METHOD" });
  return String(option.code);
};

// ── checkout ─────────────────────────────────────────────────────────────────

/**
 * Our reference on a TLPE transaction: TLPE takes 1–45 letters and digits, and a
 * reopened checkout needs a new one — "booking-K7QM2P" → "BOOKINGK7QM2PT" + time.
 */
export const tlpeReference = (externalId, now = Date.now()) =>
  `${String(externalId).replace(/[^A-Za-z0-9]/g, "").toUpperCase()}T${now.toString(36).toUpperCase()}`.slice(0, 45);

/** "Juan dela Cruz" → { first: "Juan dela", last: "Cruz" }; one word is both. */
export const splitName = (name) => {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { first: "Player", last: "Player" };
  if (words.length === 1) return { first: words[0], last: words[0] };
  return { first: words.slice(0, -1).join(" "), last: words[words.length - 1] };
};

/** "0912 3456 789" → "09123456789" (TLPE's mobile field). */
const mobileOf = (phone) => (phone ? String(phone).replace(/\D/g, "") : "");

const money = (amount) => Math.round(Number(amount) * 100) / 100;

/**
 * Open a TLPE checkout.
 *
 * @param {Object} checkout
 * @param {string} checkout.externalId - ours: "booking-<code>", "order-<code>", …
 * @param {number} checkout.amount
 * @param {string} checkout.returnUrl - TLPE sends the player back here (it adds transaction_id)
 * @param {string} checkout.description
 * @param {string} checkout.method - a key from paymentMethods() (e.g. "GCASH")
 * @param {{ name?: string, email?: string|null, phone?: string|null }} [checkout.customer]
 * @returns {Promise<{ provider, id, externalId, reference, status, paid, amount, currency, url, expiresAt }>}
 */
export const createInvoice = async ({ externalId, amount, returnUrl, description, method, customer = {} }, account) => {
  const { first, last } = splitName(customer.name);
  const billing = account.billing || {};
  const reference = tlpeReference(externalId);
  const option = await optionCodeFor(method, account);
  const data = {
    customer: {
      first_name: first.slice(0, 50),
      last_name: last.slice(0, 50),
      billing_address: {
        line1: billing.line1 || "",
        line2: billing.line2 || "",
        city_municipality: billing.city || "",
        zip: billing.zip || "",
        state_province_region: billing.province || "",
        country_code: billing.country || "PH",
      },
      contact: { email: customer.email || "", mobile: mobileOf(customer.phone) },
    },
    payment: {
      description: String(description).slice(0, 200),
      amount: money(amount),
      currency: "PHP",
      option,
      merchant_reference_id: reference,
    },
    route: { callback_url: returnUrl, notify_user: "true" },
    time_offset: "+08:00",
  };
  const json = await request("POST", "/checkout", { payload: signPayload("/checkout", "POST", data, account) }, account);
  const body = json.data || json;
  const code = statusCodeOf(json);
  if (!body.transaction_id || !body.payment_url || (code && !String(code).startsWith("OK"))) {
    throw new TlpeError(messageOf(json) || "TLPE didn't open the checkout", { code });
  }
  return {
    provider: "tlpe",
    id: String(body.transaction_id),
    externalId,
    reference,
    status: "PENDING",
    paid: false,
    amount: money(amount),
    currency: "PHP",
    url: body.payment_url,
    expiresAt: null,
  };
};

/** A TLPE status code → PAID, PROCESSING, PENDING, FAILED or UNKNOWN. */
export const statusOf = (code) => {
  if (code === PAID) return "PAID";
  if (code === PROCESSING) return "PROCESSING";
  if (code === WAITING) return "PENDING";
  if (String(code || "").startsWith("ER")) return "FAILED";
  return "UNKNOWN";
};

/** TLPE's words for a failed transaction (GET /report/:id → result.message), or null. Never throws. */
export const failureReasonOf = async (transactionId, account) => {
  try {
    const json = await request("GET", `/report/${encodeURIComponent(transactionId)}`, undefined, account);
    const result = (json.data || json).result || {};
    const reason = typeof result.message === "string" ? result.message.trim() : "";
    return reason ? reason.slice(0, 255) : null;
  } catch {
    return null;
  }
};

/**
 * A transaction as TLPE has it (POST /sync) — the only source a payment is believed
 * from. `externalId` and `amount` are null: TLPE doesn't return them
 * (utils/paymentCheckouts.js fills them in from our own record). BUG-054: a failed
 * one carries TLPE's reason (`failureReason`, from /report).
 */
export const getInvoice = async (transactionId, account) => {
  const data = { transaction_id: transactionId, notify_user: "false" };
  const json = await request("POST", "/sync", data, account);
  const status = statusOf(statusCodeOf(json));
  return {
    provider: "tlpe",
    id: String(transactionId),
    externalId: null,
    status,
    paid: status === "PAID",
    failureReason: status === "FAILED" ? await failureReasonOf(transactionId, account) : null,
    amount: null,
    currency: "PHP",
    url: null,
    expiresAt: null,
  };
};

/**
 * BUG-056: the refund's own ID in TLPE's /refund reply. TLPE makes a refund a transaction of
 * its own and returns it as `data.transaction_id` — a new ID, not the payment's (UAT
 * 2026-12-16: refund of 261216013849JPE4115 → 261216014016CCV9877). The other names are
 * kept as fallbacks; an ID that only repeats the payment's is no refund reference.
 */
export const refundIdOf = (json, transactionId) => {
  const body = json?.data || json || {};
  const id = body.transaction_id || body.refund_id || body.reference || body.refund_reference || null;
  return id && String(id) !== String(transactionId) ? String(id) : null;
};

/**
 * Give a paid transaction's money back — all of it, or `amount` when `partial`.
 * @returns {Promise<{ id: string|null, status: "SUCCEEDED"|"PENDING"|"FAILED", failureCode: string|null }>}
 */
export const refund = async ({ transactionId, amount, partial = false, reason = "Cancelled" }, account) => {
  const data = {
    transaction_id: transactionId,
    notify_user: "true",
    reason: String(reason).slice(0, 200),
    ...(partial ? { amount: money(amount) } : {}),
  };
  const json = await request("POST", "/refund", data, account);
  const code = statusCodeOf(json);
  const id = refundIdOf(json, transactionId);
  if (REFUND_DONE.includes(code)) return { id, status: "SUCCEEDED", failureCode: null };
  if (REFUND_PENDING.includes(code)) return { id, status: "PENDING", failureCode: null };
  return { id, status: "FAILED", failureCode: code || "UNKNOWN" };
};

/**
 * A TLPE notification's `payload` → what it says, `{ transactionId, status, statusCode,
 * message }`, or null when it isn't signed with this account's Secret (or is stale, or
 * not from TLPE). TLPE's docs spell the code `status_code` and `statusCode`; both are read.
 */
export const verifyNotification = (payload, account) => {
  if (!isConnected(account) || typeof payload !== "string" || payload.length === 0) return null;
  let claims;
  try {
    claims = jwt.verify(payload, account.secret, {
      algorithms: ["HS256"],
      issuer: "TLPE",
      audience: "TLPE Notification",
      clockTolerance: 300,
    });
  } catch {
    return null;
  }
  const data = claims?.data || {};
  if (!data.transaction_id) return null;
  const result = data.result || {};
  const statusCode = result.status_code || result.statusCode || data.status_code || data.statusCode || null;
  const message = typeof result.message === "string" ? result.message.trim().slice(0, 255) : "";
  return {
    transactionId: String(data.transaction_id),
    status: statusCode ? statusOf(statusCode) : "UNKNOWN",
    statusCode,
    message: message || null,
  };
};

/** Prove the credentials work (and the IP is whitelisted): the methods list, fresh. */
export const testConnection = (account) => paymentMethods(account, { fresh: true });
