import express from "express";
import { logger } from "../../../../config/logger.js";
import { catchAsync, validateBody } from "../../../utils/catchAsync.js";
import { getCurrentTimestampLocal } from "../../../utils/dateUtils.js";
import { checkPermission } from "../../../middlewares/checkPermission.middleware.js";
import { encryptSecret } from "../../../utils/crypto/secretBox.js";
import { randomToken } from "../../../utils/crypto/tokens.js";
import { callerCompany, inCompanyVenues } from "../../../utils/companyScope.js";
import { billerooAccountForCompany, paymentAccountForCompany } from "../../../utils/companyPayments.js";
import { billerooSummary, retryBillerooPosts } from "../../../utils/billerooPosts.js";
import { isPaymentSandbox, keyMode } from "../../../lib/payments/xendit.js";
import { PaymentError, paymentMethods, testConnection } from "../../../lib/payments/index.js";
import { saveCompanyPaymentsSchema } from "../../../validators/company-payments.validator.js";

/**
 * PLAN-008 phase C — the company's own online-payment account, mounted at
 * /api/v1/admin/company-payments. Players pay straight into it; refunds come out
 * of it. PLAN-012: the provider is Xendit or TLPE (AltPayNet), and a TLPE company's
 * payments are also posted to Billeroo.
 *
 * Every key is write-only: stored encrypted (utils/crypto/secretBox.js) and never
 * returned — the page only learns whether it's connected, test or live, and the
 * webhook URL to give the provider. Permission: payments (read to look, write to
 * connect / disconnect / retry Billeroo).
 */
const router = express.Router();

const apiBase = (req) => {
  const configured = (process.env.API_PUBLIC_URL || "").replace(/\/+$/, "");
  return configured || `${req.protocol}://${req.get("host")}`;
};

/** Where a provider sends this company's events: its own random key in the path. */
const webhookUrl = (req, provider, webhookKey) =>
  webhookKey ? `${apiBase(req)}/api/v1/webhooks/${provider}/${webhookKey}` : null;

/** Unpaid online checkouts still open at the company's venues (a key change strands them). */
const openCheckouts = async (db, companyId, now) => {
  const [row] = await db.query(
    `SELECT COUNT(*) AS n FROM bookings b
     WHERE b.status = 'Pending' AND b.paymentStatus = 'Unpaid' AND b.checkoutId IS NOT NULL
       AND b.holdExpiresAt > ? AND ${inCompanyVenues("b")}`,
    [now, companyId]
  );
  return Number(row?.n || 0);
};

/** The TLPE account's methods for the page — or why they couldn't be read. */
const tlpeMethods = async (account) => {
  try {
    return { methods: await paymentMethods(account), methodsError: null };
  } catch (err) {
    logger.warn("TLPE: could not list payment methods for Admin", { error: err.message });
    return {
      methods: [],
      methodsError: err.transient
        ? "TLPE couldn't be reached just now"
        : "TLPE refused the saved credentials — check them, and that AltPayNet has whitelisted this server",
    };
  }
};

const view = async (req, companyId) => {
  const [company] = await req.db.query(
    `SELECT xenditMode, xenditWebhookKey, paymentProvider, tlpeMode, tlpeBilling, tlpeWebhookKey,
            tlpeAuthorizationEnc IS NOT NULL AS tlpeSaved
     FROM companies WHERE companyId = ? LIMIT 1`,
    [companyId]
  );
  const account = await paymentAccountForCompany(req.db, companyId);
  const isTlpe = account.provider === "tlpe";
  const billeroo = await billerooAccountForCompany(req.db, companyId);
  let billing = company?.tlpeBilling || null;
  if (typeof billing === "string") billing = JSON.parse(billing);

  let mode = null;
  if (isTlpe) mode = account.mode;
  else if (account.source === "company") mode = company?.xenditMode || null;
  else if (account.source === "env") mode = keyMode(account.secretKey);

  return {
    // PLAN-012: which provider takes this company's payments: "xendit" or "tlpe"
    provider: account.provider,
    // "company": its own keys · "env": the server's keys (the default company, until it saves its own) · "none"
    source: account.source,
    connected: account.source !== "none",
    mode,
    // Xendit's webhook URL (null for TLPE)
    webhookUrl: isTlpe ? null : webhookUrl(req, "xendit", company?.xenditWebhookKey),
    // CR-033: the built-in test checkout stands in for Xendit on this server
    sandbox: isPaymentSandbox(),
    openCheckouts: await openCheckouts(req.db, companyId, getCurrentTimestampLocal()),
    tlpe: isTlpe
      ? {
          billing,
          // AltPayNet registers this as the company's notification URL
          notificationUrl: webhookUrl(req, "tlpe", company?.tlpeWebhookKey),
          ...(await tlpeMethods(account)),
        }
      : { saved: Boolean(company?.tlpeSaved), billing },
    billeroo: {
      connected: billeroo.source !== "none",
      source: billeroo.source,
      sku: billeroo.sku || null,
      serviceFee: billeroo.serviceFee,
      ...(await billerooSummary(req.db, companyId)),
    },
  };
};

/** GET / — which provider is connected, and where its events go. */
router.get(
  "/",
  checkPermission("payments", null, "read"),
  catchAsync(async (req, res) => {
    return res.sendSuccess("Online payment", { payment: await view(req, callerCompany(req)) });
  })
);

/** Why TLPE refused the credentials check, from its HTTP status. */
const tlpeRefusal = (err) => {
  const said = `TLPE answered ${err.status || "an error"}${err.message ? ` — ${err.message}` : ""}`;
  // TLPE's docs: 401 = "invalid authorization header provided, or IP not whitelisted";
  // 403 = "invalid access token"
  if (err.status === 401) {
    return `TLPE refused the request (${said}). Either AltPayNet hasn't whitelisted this server's public IP yet, or the Authorization token isn't the one AltPayNet sent — paste it exactly as given.`;
  }
  if (err.status === 403) {
    return `TLPE refused the Authorization token (${said}) — copy it again exactly as AltPayNet sent it.`;
  }
  return `TLPE didn't accept those credentials (${said}) — check the Authorization token, and that AltPayNet has whitelisted this server's IP.`;
};

/** The provider's refusal → a reply, or null when it accepted the keys. */
const connectionProblem = async (account) => {
  const name = account.provider === "tlpe" ? "TLPE" : "Xendit";
  try {
    await testConnection(account);
    return null;
  } catch (err) {
    if (!(err instanceof PaymentError)) throw err;
    // Never the keys — only what the provider answered (TLPE: its whole reply)
    logger.warn(`${name}: credentials check refused`, {
      status: err.status,
      code: err.code,
      error: err.message,
      reply: err.reply || null,
    });
    if (err.transient) {
      return { message: `${name} couldn't be reached — try again in a minute`, status: 502, code: "PAYMENT_PROVIDER_UNREACHABLE" };
    }
    if (account.provider === "tlpe") {
      // `error` carries TLPE's own reply so staff (and AltPayNet) can see exactly what it said
      return {
        message: tlpeRefusal(err),
        status: 400,
        code: "PAYMENT_CREDENTIALS_REFUSED",
        error: { provider: "TLPE", reply: err.reply || null },
      };
    }
    return {
      message: "Xendit didn't accept that secret key — copy it again from Xendit",
      status: 400,
      code: "PAYMENT_CREDENTIALS_REFUSED",
    };
  }
};

/**
 * PUT / — connect (or replace) the company's Xendit or TLPE account. The keys are
 * checked with the provider first (Xendit: its balance; TLPE: its payment methods),
 * so a wrong key is refused before it's saved. Saving one provider makes it the
 * company's; the other's saved keys stay (switching back needs no re-entry).
 */
router.put(
  "/",
  checkPermission("payments", null, "write"),
  validateBody(saveCompanyPaymentsSchema),
  catchAsync(async (req, res) => {
    const companyId = callerCompany(req);
    const now = getCurrentTimestampLocal();
    const body = req.body;

    if (body.provider === "tlpe") {
      const billing = {
        line1: body.billing.line1,
        line2: body.billing.line2 || "",
        city: body.billing.city,
        province: body.billing.province,
        zip: body.billing.zip,
        country: body.billing.country || "PH",
      };
      const problem = await connectionProblem({
        provider: "tlpe",
        authorization: body.authorization,
        secret: body.secret,
        mode: body.mode,
        billing,
      });
      if (problem) return res.sendError(problem.message, problem.error || null, problem.status, problem.code);
      await req.db.query(
        `UPDATE companies
         SET paymentProvider = 'tlpe', tlpeAuthorizationEnc = ?, tlpeSecretEnc = ?, tlpeMode = ?, tlpeBilling = ?,
             tlpeWebhookKey = COALESCE(tlpeWebhookKey, ?),
             billerooTokenEnc = COALESCE(?, billerooTokenEnc), billerooSku = ?, billerooServiceFee = ?,
             dateUpdated = ?
         WHERE companyId = ?`,
        [
          encryptSecret(body.authorization),
          encryptSecret(body.secret),
          body.mode,
          JSON.stringify(billing),
          randomToken(24),
          body.billerooToken ? encryptSecret(body.billerooToken) : null,
          body.billerooSku || null,
          body.billerooServiceFee ?? null,
          now,
          companyId,
        ]
      );
      return res.sendSuccess("TLPE connected — send AltPayNet the notification URL", {
        payment: await view(req, companyId),
      });
    }

    const { secretKey, callbackToken } = body;
    const problem = await connectionProblem({ provider: "xendit", secretKey, callbackToken });
    if (problem) return res.sendError(problem.message, problem.error || null, problem.status, problem.code);
    await req.db.query(
      `UPDATE companies
       SET paymentProvider = 'xendit', xenditSecretKeyEnc = ?, xenditCallbackTokenEnc = ?, xenditMode = ?,
           xenditWebhookKey = COALESCE(xenditWebhookKey, ?), dateUpdated = ?
       WHERE companyId = ?`,
      [encryptSecret(secretKey), encryptSecret(callbackToken), keyMode(secretKey), randomToken(24), now, companyId]
    );
    return res.sendSuccess("Xendit connected — paste the webhook URL into Xendit", {
      payment: await view(req, companyId),
    });
  })
);

/**
 * DELETE / — disconnect the company's current provider: its venues stop taking
 * online payment (a TLPE company goes back to Xendit's rules, so the default
 * company falls back to the server's Xendit keys).
 */
router.delete(
  "/",
  checkPermission("payments", null, "write"),
  catchAsync(async (req, res) => {
    const companyId = callerCompany(req);
    const now = getCurrentTimestampLocal();
    const account = await paymentAccountForCompany(req.db, companyId);
    if (account.provider === "tlpe") {
      await req.db.query(
        `UPDATE companies
         SET paymentProvider = 'xendit', tlpeAuthorizationEnc = NULL, tlpeSecretEnc = NULL, tlpeMode = NULL,
             dateUpdated = ?
         WHERE companyId = ?`,
        [now, companyId]
      );
      return res.sendSuccess("TLPE disconnected", { payment: await view(req, companyId) });
    }
    await req.db.query(
      `UPDATE companies
       SET xenditSecretKeyEnc = NULL, xenditCallbackTokenEnc = NULL, xenditMode = NULL, dateUpdated = ?
       WHERE companyId = ?`,
      [now, companyId]
    );
    return res.sendSuccess("Xendit disconnected", { payment: await view(req, companyId) });
  })
);

/** POST /billeroo/retry — PLAN-012: put the company's failed Billeroo posts back in the queue. */
router.post(
  "/billeroo/retry",
  checkPermission("payments", null, "write"),
  catchAsync(async (req, res) => {
    const companyId = callerCompany(req);
    const queued = await retryBillerooPosts(req.db, companyId);
    return res.sendSuccess(
      queued ? `${queued} payment${queued === 1 ? "" : "s"} will be posted to Billeroo again` : "Nothing to retry",
      { queued, payment: await view(req, companyId) }
    );
  })
);

/** DELETE /billeroo — PLAN-012: forget the company's Billeroo token (posts wait until a new one). */
router.delete(
  "/billeroo",
  checkPermission("payments", null, "write"),
  catchAsync(async (req, res) => {
    const companyId = callerCompany(req);
    await req.db.query(`UPDATE companies SET billerooTokenEnc = NULL, dateUpdated = ? WHERE companyId = ?`, [
      getCurrentTimestampLocal(),
      companyId,
    ]);
    return res.sendSuccess("Billeroo disconnected", { payment: await view(req, companyId) });
  })
);

export default router;
