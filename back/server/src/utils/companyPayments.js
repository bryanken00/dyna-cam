import { logger } from "../../config/logger.js";
import { envAccount, isPaymentSandbox } from "../lib/payments/xendit.js";
import { isOnlinePaymentOn, paymentMethods, providerOf } from "../lib/payments/index.js";
import { decryptSecret } from "./crypto/secretBox.js";
import { selectRows } from "./dbRows.js";

/**
 * PLAN-008 phase C: each company takes online payments into its **own** account.
 * The keys live encrypted on `companies` (never returned by any API) and every
 * payment call for a booking uses its venue's company's account:
 *
 *   venue → company → { provider, …its keys }
 *
 * PLAN-012: a company's `paymentProvider` is Xendit (the default) or TLPE:
 *   Xendit  { provider: "xendit", secretKey, callbackToken, mode }
 *   TLPE    { provider: "tlpe", authorization, secret, mode, billing, webhookKey }
 * A TLPE company without its credentials falls back to the Xendit rules below.
 *
 * The default company (slug "default") falls back to XENDIT_SECRET_KEY /
 * XENDIT_CALLBACK_TOKEN in back/.env until it saves its own keys — so today's
 * deployment keeps working. Other companies never use the .env keys. The same holds
 * for Billeroo's BILLEROO_TOKEN.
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

/** A company's TLPE account, or null when its credentials aren't saved. */
const tlpeAccountOf = (company) => {
  const authorization = decryptSecret(company.tlpeAuthorizationEnc) || "";
  const secret = decryptSecret(company.tlpeSecretEnc) || "";
  if (!authorization || !secret) return null;
  return {
    provider: "tlpe",
    companyId: company.companyId,
    authorization,
    secret,
    mode: company.tlpeMode || "test",
    billing: parseJson(company.tlpeBilling) || {},
    webhookKey: company.tlpeWebhookKey || null,
    source: "company",
  };
};

/** A company row (with its encrypted keys) → the account to use, or one with no keys. */
const accountOf = (company) => {
  if (!company) return { provider: "xendit", companyId: null, secretKey: "", callbackToken: "", source: "none" };
  if (company.paymentProvider === "tlpe") {
    const tlpe = tlpeAccountOf(company);
    if (tlpe) return tlpe;
  }
  const secretKey = decryptSecret(company.xenditSecretKeyEnc) || "";
  const callbackToken = decryptSecret(company.xenditCallbackTokenEnc) || "";
  if (secretKey && callbackToken) {
    return {
      provider: "xendit",
      companyId: company.companyId,
      secretKey,
      callbackToken,
      mode: company.xenditMode,
      source: "company",
    };
  }
  if (company.slug === DEFAULT_SLUG) {
    const env = envAccount();
    if (env.secretKey && env.callbackToken) {
      return { provider: "xendit", companyId: company.companyId, ...env, source: "env" };
    }
  }
  return { provider: "xendit", companyId: company.companyId, secretKey: "", callbackToken: "", source: "none" };
};

const COMPANY_COLUMNS = `co.companyId, co.slug, co.xenditSecretKeyEnc, co.xenditCallbackTokenEnc, co.xenditMode,
  co.paymentProvider, co.tlpeAuthorizationEnc, co.tlpeSecretEnc, co.tlpeMode, co.tlpeBilling, co.tlpeWebhookKey`;

/** The payment account of a company. `db` = req.db or a transaction connection. */
export const paymentAccountForCompany = async (db, companyId) => {
  const rows = await selectRows(db, `SELECT ${COMPANY_COLUMNS} FROM companies co WHERE co.companyId = ? LIMIT 1`, [
    companyId,
  ]);
  return accountOf(rows[0]);
};

/** The payment account of a venue's company. */
export const paymentAccountForVenue = async (db, venueId) => {
  const rows = await selectRows(
    db,
    `SELECT ${COMPANY_COLUMNS} FROM venues v INNER JOIN companies co ON co.companyId = v.companyId
     WHERE v.venueId = ? LIMIT 1`,
    [venueId]
  );
  return accountOf(rows[0]);
};

/** The company (and its Xendit account) a per-company Xendit webhook URL belongs to, or null. */
export const paymentAccountForWebhookKey = async (db, webhookKey) => {
  if (!webhookKey) return null;
  const rows = await selectRows(
    db,
    `SELECT ${COMPANY_COLUMNS} FROM companies co
     WHERE co.xenditWebhookKey = ? AND co.status != 'Deleted' LIMIT 1`,
    [webhookKey]
  );
  return rows[0] ? accountOf(rows[0]) : null;
};

/** PLAN-012: the company (and its TLPE account) a TLPE notification URL belongs to, or null. */
export const tlpeAccountForWebhookKey = async (db, webhookKey) => {
  if (!webhookKey) return null;
  const rows = await selectRows(
    db,
    `SELECT ${COMPANY_COLUMNS} FROM companies co
     WHERE co.tlpeWebhookKey = ? AND co.status != 'Deleted' LIMIT 1`,
    [webhookKey]
  );
  return rows[0] ? tlpeAccountOf(rows[0]) : null;
};

/** The default company's account (the legacy /webhooks/xendit URL, before it moved to its own). */
export const defaultPaymentAccount = async (db) => {
  const rows = await selectRows(db, `SELECT ${COMPANY_COLUMNS} FROM companies co WHERE co.slug = ? LIMIT 1`, [
    DEFAULT_SLUG,
  ]);
  return accountOf(rows[0]);
};

/** Can this venue take online payment (its company's account, or the sandbox)? */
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

/**
 * PLAN-012: a company's Billeroo account — `{ token, sku, serviceFee, source }`.
 * The default company falls back to BILLEROO_TOKEN in back/.env.
 */
export const billerooAccountForCompany = async (db, companyId) => {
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
