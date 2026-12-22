import { logger } from "../../config/logger.js";
import { envAccount, isPaymentSandbox } from "../lib/payments/xendit.js";
import { isOnlinePaymentOn, paymentMethods, providerOf } from "../lib/payments/index.js";
import { decryptSecret } from "./crypto/secretBox.js";
import { selectRows } from "./dbRows.js";
import { loadPlatformPaymentRow } from "./platformPayments.js";

/**
 * Which payment account a payment uses.
 *
 * CR-066: **DGSports' own account** (`scope: "platform"`) takes every company's online
 * payments — every new checkout, and the refunds of what it collected. A super admin
 * sets it up in the back office (utils/platformPayments.js); until then the server's
 * XENDIT_SECRET_KEY / XENDIT_CALLBACK_TOKEN (and BILLEROO_TOKEN) stand in for it.
 * DGSports pays each company its share outside the system (PLAN-015 tracks it).
 *
 * Before CR-066, each company took payments into its **own** account (PLAN-008
 * phase C; `scope: "company"`). Those keys stay on `companies`, with no screen to
 * change them, and are used only for what was paid or opened with them: refunds of
 * those payments, late webhooks on the company's own URLs, and reading back their
 * checkouts. `payments.paidTo` / `payment_checkouts.paidTo` ('Platform' / 'Company')
 * say which.
 *
 * An account is one of:
 *   Xendit  { provider: "xendit", scope, companyId, secretKey, callbackToken, mode, source }
 *   TLPE    { provider: "tlpe", scope, companyId, authorization, secret, mode, billing, webhookKey, source }
 * `source`: "platform" / "company" (saved keys), "env" (the server's), "none".
 */

const DEFAULT_SLUG = "default";

/** mysql2 returns a JSON column parsed — or a string on some servers. */
const parseJson = (value) => {
  if (!value) return null;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/** Saved TLPE credentials (company columns or the platform row) → an account, or null. */
const tlpeAccountOf = (row, scope, companyId) => {
  const authorization = decryptSecret(row.tlpeAuthorizationEnc) || "";
  const secret = decryptSecret(row.tlpeSecretEnc) || "";
  if (!authorization || !secret) return null;
  return {
    provider: "tlpe",
    scope,
    companyId,
    authorization,
    secret,
    mode: row.tlpeMode || "test",
    billing: parseJson(row.tlpeBilling) || {},
    webhookKey: row.tlpeWebhookKey || null,
    source: scope,
  };
};

/** Saved Xendit keys → an account, or null. */
const xenditAccountOf = (row, scope, companyId) => {
  const secretKey = decryptSecret(row.xenditSecretKeyEnc) || "";
  const callbackToken = decryptSecret(row.xenditCallbackTokenEnc) || "";
  if (!secretKey || !callbackToken) return null;
  return { provider: "xendit", scope, companyId, secretKey, callbackToken, mode: row.xenditMode, source: scope };
};

const noAccount = (scope, companyId) => ({
  provider: "xendit",
  scope,
  companyId,
  secretKey: "",
  callbackToken: "",
  source: "none",
});

/** The server's Xendit keys as an account of `scope`, or null when they aren't set. */
const envXendit = (scope, companyId) => {
  const env = envAccount();
  return env.secretKey && env.callbackToken ? { provider: "xendit", scope, companyId, ...env, source: "env" } : null;
};

// ---------------------------------------------------------------------------
// DGSports' account (CR-066)
// ---------------------------------------------------------------------------

/** The platform row → DGSports' account (its TLPE or Xendit, else the server's keys, else none). */
const platformAccountOf = (row) => {
  if (row.paymentProvider === "tlpe") {
    const tlpe = tlpeAccountOf(row, "platform", null);
    if (tlpe) return tlpe;
  }
  return xenditAccountOf(row, "platform", null) || envXendit("platform", null) || noAccount("platform", null);
};

/** DGSports' account: every new checkout of every company's venues is paid into it. */
export const platformPaymentAccount = async (db) => platformAccountOf(await loadPlatformPaymentRow(db));

/**
 * The account a venue's **new** checkouts are paid into: DGSports' (CR-066), whatever
 * the venue's company. Callers still pass the venue (`paymentAccountForVenue(db,
 * venueId)`), so the call reads the same as before; it doesn't change the answer.
 */
export const paymentAccountForVenue = (db) => platformPaymentAccount(db);

/** CR-066: the platform's TLPE notification URL key → DGSports' TLPE account, or null. */
const platformTlpeForWebhookKey = async (db, webhookKey) => {
  const row = await loadPlatformPaymentRow(db);
  if (!row.tlpeWebhookKey || row.tlpeWebhookKey !== webhookKey) return null;
  return tlpeAccountOf(row, "platform", null);
};

// ---------------------------------------------------------------------------
// A company's own account (before CR-066)
// ---------------------------------------------------------------------------

/** A company row (with its encrypted keys) → its own account, or one with no keys. */
const companyAccountOf = (company) => {
  if (!company) return noAccount("company", null);
  if (company.paymentProvider === "tlpe") {
    const tlpe = tlpeAccountOf(company, "company", company.companyId);
    if (tlpe) return tlpe;
  }
  const own = xenditAccountOf(company, "company", company.companyId);
  if (own) return own;
  // The default company paid into the server's keys until it saved its own
  if (company.slug === DEFAULT_SLUG) {
    const env = envXendit("company", company.companyId);
    if (env) return env;
  }
  return noAccount("company", company.companyId);
};

const COMPANY_COLUMNS = `co.companyId, co.slug, co.xenditSecretKeyEnc, co.xenditCallbackTokenEnc, co.xenditMode,
  co.paymentProvider, co.tlpeAuthorizationEnc, co.tlpeSecretEnc, co.tlpeMode, co.tlpeBilling, co.tlpeWebhookKey`;

/** A venue's company's own account — only for what was paid or opened with it before CR-066. */
const companyAccountForVenue = async (db, venueId) => {
  const rows = await selectRows(
    db,
    `SELECT ${COMPANY_COLUMNS} FROM venues v INNER JOIN companies co ON co.companyId = v.companyId
     WHERE v.venueId = ? LIMIT 1`,
    [venueId]
  );
  return companyAccountOf(rows[0]);
};

/**
 * The account a payment or checkout was made with: `paidTo` 'Platform' → DGSports';
 * anything else ('Company', or a checkout we have no record of — all of those predate
 * CR-066) → the venue's company's own.
 */
export const accountForPaidTo = (db, paidTo, venueId) =>
  paidTo === "Platform" ? platformPaymentAccount(db) : companyAccountForVenue(db, venueId);

/** What a payment row should record for money read with this account. */
export const paidToOf = (account) => (account?.scope === "platform" ? "Platform" : "Company");

/** A company's own Xendit webhook URL (/webhooks/xendit/:webhookKey) → its own account, or null. */
export const paymentAccountForWebhookKey = async (db, webhookKey) => {
  if (!webhookKey) return null;
  const rows = await selectRows(
    db,
    `SELECT ${COMPANY_COLUMNS} FROM companies co
     WHERE co.xenditWebhookKey = ? AND co.status != 'Deleted' LIMIT 1`,
    [webhookKey]
  );
  return rows[0] ? companyAccountOf(rows[0]) : null;
};

/**
 * A TLPE notification URL (/webhooks/tlpe/:webhookKey) → its TLPE account, or null:
 * DGSports' (CR-066), or a company's own from before.
 */
export const tlpeAccountForWebhookKey = async (db, webhookKey) => {
  if (!webhookKey) return null;
  const platform = await platformTlpeForWebhookKey(db, webhookKey);
  if (platform) return platform;
  const rows = await selectRows(
    db,
    `SELECT ${COMPANY_COLUMNS} FROM companies co
     WHERE co.tlpeWebhookKey = ? AND co.status != 'Deleted' LIMIT 1`,
    [webhookKey]
  );
  return rows[0] ? tlpeAccountOf(rows[0], "company", rows[0].companyId) : null;
};

// ---------------------------------------------------------------------------
// What players are offered
// ---------------------------------------------------------------------------

/** Can this venue take online payment (DGSports' account, or the sandbox)? */
export const venuePaysOnline = async (db, venueId) =>
  isPaymentSandbox() || (await paymentAccountForVenue(db, venueId)).source !== "none";

/**
 * PLAN-012: the methods a player picks from at this venue, `[{ code, label, image }]` —
 * empty for Xendit (its page offers them) and when TLPE can't be asked right now.
 */
export const venuePaymentMethods = async (db, venueId) => {
  const account = await paymentAccountForVenue(db, venueId);
  if (providerOf(account) !== "tlpe" || !isOnlinePaymentOn(account)) return [];
  try {
    return await paymentMethods(account);
  } catch (err) {
    logger.warn("TLPE: could not list payment methods", { venueId, error: err.message });
    return [];
  }
};

/**
 * PLAN-012: is `method` one this account can open a checkout with? null when it is
 * (or the provider picks on its own page, Xendit); else `{ status, message, code }`.
 */
export const paymentMethodProblem = async (account, method) => {
  if (providerOf(account) !== "tlpe") return null;
  if (!method) return { status: 400, message: "Choose how you'll pay", code: "PAYMENT_METHOD" };
  let methods;
  try {
    methods = await paymentMethods(account);
  } catch (err) {
    logger.warn("TLPE: could not list payment methods", { error: err.message });
    return { status: 502, message: "Online payment isn't working right now — try again in a minute" };
  }
  if (!methods.some((m) => m.code === method)) {
    return { status: 400, message: "That payment method isn't available — choose another", code: "PAYMENT_METHOD" };
  }
  return null;
};

// ---------------------------------------------------------------------------
// Billeroo (PLAN-012)
// ---------------------------------------------------------------------------

/** CR-066: DGSports' Billeroo account — `{ token, sku, serviceFee, source }` (BILLEROO_TOKEN stands in). */
export const platformBillerooAccount = async (db) => {
  const row = await loadPlatformPaymentRow(db);
  const own = decryptSecret(row.billerooTokenEnc) || "";
  const env = process.env.BILLEROO_TOKEN || "";
  return {
    token: own || env,
    sku: row.billerooSku || "",
    serviceFee: Number(row.billerooServiceFee || 0),
    source: own ? "platform" : env ? "env" : "none",
  };
};

/** A company's own Billeroo account, for its TLPE payments from before CR-066. */
const companyBillerooAccount = async (db, companyId) => {
  const rows = await selectRows(
    db,
    `SELECT companyId, slug, billerooTokenEnc, billerooSku, billerooServiceFee FROM companies WHERE companyId = ? LIMIT 1`,
    [companyId]
  );
  const company = rows[0];
  if (!company) return { token: "", sku: "", serviceFee: 0, source: "none" };
  const own = decryptSecret(company.billerooTokenEnc) || "";
  const env = company.slug === DEFAULT_SLUG ? process.env.BILLEROO_TOKEN || "" : "";
  return {
    token: own || env,
    sku: company.billerooSku || "",
    serviceFee: Number(company.billerooServiceFee || 0),
    source: own ? "company" : env ? "env" : "none",
  };
};

/**
 * The Billeroo account a TLPE transaction is posted with: DGSports' for money it
 * collected, else the company's own (the TLPE merchant the money went to).
 */
export const billerooAccountForCheckout = async (db, gatewayReference, companyId) => {
  const rows = await selectRows(
    db,
    `SELECT paidTo FROM payment_checkouts WHERE provider = 'tlpe' AND checkoutId = ? ORDER BY id DESC LIMIT 1`,
    [gatewayReference]
  );
  return rows[0]?.paidTo === "Platform" ? platformBillerooAccount(db) : companyBillerooAccount(db, companyId);
};
