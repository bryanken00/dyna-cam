import express from "express";
import { logger } from "../../../../config/logger.js";
import { catchAsync, validateBody } from "../../../utils/catchAsync.js";
import { getCurrentTimestampLocal } from "../../../utils/dateUtils.js";
import { encryptSecret } from "../../../utils/crypto/secretBox.js";
import { randomToken } from "../../../utils/crypto/tokens.js";
import { platformBillerooAccount, platformPaymentAccount } from "../../../utils/companyPayments.js";
import { loadPlatformPaymentRow, savePlatformPayment } from "../../../utils/platformPayments.js";
import { billerooSummary, retryBillerooPosts } from "../../../utils/billerooPosts.js";
import { recordPlatformAudit } from "../../../utils/platformAudit.js";
import { isPaymentSandbox, keyMode } from "../../../lib/payments/xendit.js";
import { PaymentError, paymentMethods, testConnection } from "../../../lib/payments/index.js";
import { savePlatformPaymentsSchema } from "../../../validators/backoffice-payments.validator.js";

/**
 * CR-066 — DGSports' own online-payment account, mounted at /api/v1/backoffice/payments
 * behind requirePlatformAdmin. Every company's players pay into it and refunds come out
 * of it; DGSports pays each company its share outside the system (PLAN-015 tracks it).
 * Moved from Admin → Payments → Online payment, where each company connected its own
 * (PLAN-008 phase C). PLAN-012: the provider is Xendit or TLPE (AltPayNet), and TLPE
 * payments are also posted to Billeroo.
 *
 *   GET    /                 which provider, test or live, the webhook / notification URL
 *   PUT    /                 connect (or replace) Xendit or TLPE (+ Billeroo); keys checked first
 *   DELETE /                 disconnect the current provider
 *   POST   /billeroo/retry   failed Billeroo posts back in the queue
 *   DELETE /billeroo         forget the Billeroo token
 *
 * Every key is write-only: stored encrypted in platform_settings
 * (utils/platformPayments.js) and never returned. Any active super admin may change it;
 * every change goes to the back office's audit trail (never a key).
 */
const router = express.Router();

const apiBase = (req) => {
  const configured = (process.env.API_PUBLIC_URL || "").replace(/\/+$/, "");
  return configured || `${req.protocol}://${req.get("host")}`;
};

/** Unpaid online checkouts still open at any venue (a key change strands them). */
const openCheckouts = async (db, now) => {
  const [row] = await db.query(
    `SELECT COUNT(*) AS n FROM bookings b
     WHERE b.status = 'Pending' AND b.paymentStatus = 'Unpaid' AND b.checkoutId IS NOT NULL
       AND b.holdExpiresAt > ?`,
    [now]
  );
  return Number(row?.n || 0);
};

/** The TLPE account's methods for the page — or why they couldn't be read. */
const tlpeMethods = async (account) => {
  try {
    return { methods: await paymentMethods(account), methodsError: null };
  } catch (err) {
    logger.warn("TLPE: could not list payment methods for the back office", { error: err.message });
    return {
      methods: [],
      methodsError: err.transient
        ? "TLPE couldn't be reached just now"
        : "TLPE refused the saved credentials — check them, and that AltPayNet has whitelisted this server",
    };
  }
};

const parseJson = (value) => {
  if (!value) return null;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const view = async (req) => {
  const row = await loadPlatformPaymentRow(req.db);
  const account = await platformPaymentAccount(req.db);
  const isTlpe = account.provider === "tlpe";
  const billeroo = await platformBillerooAccount(req.db);
  const billing = parseJson(row.tlpeBilling);

  let mode = null;
  if (isTlpe) mode = account.mode;
  else if (account.source === "platform") mode = row.xenditMode || null;
  else if (account.source === "env") mode = keyMode(account.secretKey);

  return {
    // "xendit" or "tlpe"
    provider: account.provider,
    // "platform": saved here · "env": the server's keys (until some are saved here) · "none"
    source: account.source,
    connected: account.source !== "none",
    mode,
    // Xendit's webhook URL for DGSports' account (null for TLPE)
    webhookUrl: isTlpe ? null : `${apiBase(req)}/api/v1/webhooks/xendit`,
    // CR-033: the built-in test checkout stands in for Xendit on this server
    sandbox: isPaymentSandbox(),
    openCheckouts: await openCheckouts(req.db, getCurrentTimestampLocal()),
    tlpe: isTlpe
      ? {
          billing,
          // AltPayNet registers this as DGSports' notification URL
          notificationUrl: account.webhookKey ? `${apiBase(req)}/api/v1/webhooks/tlpe/${account.webhookKey}` : null,
          ...(await tlpeMethods(account)),
        }
      : { saved: Boolean(row.tlpeAuthorizationEnc), billing },
    billeroo: {
      connected: billeroo.source !== "none",
      source: billeroo.source,
      sku: billeroo.sku || null,
      serviceFee: billeroo.serviceFee,
      ...(await billerooSummary(req.db)),
    },
  };
};

/** GET / — which provider is connected, and where its events go. */
router.get(
  "/",
  catchAsync(async (req, res) => res.sendSuccess("Online payment", { payment: await view(req) }))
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
      // `error` carries TLPE's own reply so super admins (and AltPayNet) see exactly what it said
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
 * PUT / — connect (or replace) DGSports' Xendit or TLPE account. The keys are checked
 * with the provider first (Xendit: its balance; TLPE: its payment methods), so a wrong
 * key is refused before it's saved. Saving one provider makes it the account's; the
 * other's saved keys stay (switching back needs no re-entry).
 */
router.put(
  "/",
  validateBody(savePlatformPaymentsSchema),
  catchAsync(async (req, res) => {
    const body = req.body;
    const by = req.platformAdmin.platformAdminId;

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
      const current = await loadPlatformPaymentRow(req.db);
      await savePlatformPayment(
        req.db,
        {
          paymentProvider: "tlpe",
          tlpeAuthorizationEnc: encryptSecret(body.authorization),
          tlpeSecretEnc: encryptSecret(body.secret),
          tlpeMode: body.mode,
          tlpeBilling: JSON.stringify(billing),
          // the notification URL stays the same across reconnects
          tlpeWebhookKey: current.tlpeWebhookKey || randomToken(24),
          // blank keeps the saved Billeroo token
          billerooTokenEnc: body.billerooToken ? encryptSecret(body.billerooToken) : undefined,
          billerooSku: body.billerooSku || null,
          billerooServiceFee: body.billerooServiceFee ?? null,
        },
        by
      );
      await recordPlatformAudit(req, {
        action: "PAYMENT_ACCOUNT_CONNECT",
        description: `Connected TLPE (${body.mode}) as DGSports' online payment account`,
        metadata: { provider: "tlpe", mode: body.mode, billeroo: Boolean(body.billerooToken) },
      });
      return res.sendSuccess("TLPE connected — send AltPayNet the notification URL", { payment: await view(req) });
    }

    const { secretKey, callbackToken } = body;
    const problem = await connectionProblem({ provider: "xendit", secretKey, callbackToken });
    if (problem) return res.sendError(problem.message, problem.error || null, problem.status, problem.code);
    const mode = keyMode(secretKey);
    await savePlatformPayment(
      req.db,
      {
        paymentProvider: "xendit",
        xenditSecretKeyEnc: encryptSecret(secretKey),
        xenditCallbackTokenEnc: encryptSecret(callbackToken),
        xenditMode: mode,
      },
      by
    );
    await recordPlatformAudit(req, {
      action: "PAYMENT_ACCOUNT_CONNECT",
      description: `Connected Xendit (${mode}) as DGSports' online payment account`,
      metadata: { provider: "xendit", mode },
    });
    return res.sendSuccess("Xendit connected — paste the webhook URL into Xendit", { payment: await view(req) });
  })
);

/**
 * DELETE / — disconnect the current provider. With TLPE gone the account goes back to
 * Xendit's rules (its saved keys, else the server's); with no keys at all, no venue
 * takes online payment.
 */
router.delete(
  "/",
  catchAsync(async (req, res) => {
    const by = req.platformAdmin.platformAdminId;
    const account = await platformPaymentAccount(req.db);
    if (account.provider === "tlpe") {
      await savePlatformPayment(
        req.db,
        { paymentProvider: "xendit", tlpeAuthorizationEnc: null, tlpeSecretEnc: null, tlpeMode: null },
        by
      );
      await recordPlatformAudit(req, {
        action: "PAYMENT_ACCOUNT_DISCONNECT",
        description: "Disconnected TLPE from DGSports' online payment account",
        metadata: { provider: "tlpe" },
      });
      return res.sendSuccess("TLPE disconnected", { payment: await view(req) });
    }
    await savePlatformPayment(
      req.db,
      { xenditSecretKeyEnc: null, xenditCallbackTokenEnc: null, xenditMode: null },
      by
    );
    await recordPlatformAudit(req, {
      action: "PAYMENT_ACCOUNT_DISCONNECT",
      description: "Disconnected Xendit from DGSports' online payment account",
      metadata: { provider: "xendit" },
    });
    return res.sendSuccess("Xendit disconnected", { payment: await view(req) });
  })
);

/** POST /billeroo/retry — PLAN-012: failed Billeroo posts back in the queue. */
router.post(
  "/billeroo/retry",
  catchAsync(async (req, res) => {
    const queued = await retryBillerooPosts(req.db);
    await recordPlatformAudit(req, {
      action: "BILLEROO_RETRY",
      description: queued ? `Sent ${queued} failed Billeroo post${queued === 1 ? "" : "s"} again` : "Billeroo: nothing to retry",
      metadata: { queued },
    });
    return res.sendSuccess(
      queued ? `${queued} payment${queued === 1 ? "" : "s"} will be posted to Billeroo again` : "Nothing to retry",
      { queued, payment: await view(req) }
    );
  })
);

/** DELETE /billeroo — PLAN-012: forget DGSports' Billeroo token (posts wait until a new one). */
router.delete(
  "/billeroo",
  catchAsync(async (req, res) => {
    await savePlatformPayment(req.db, { billerooTokenEnc: null }, req.platformAdmin.platformAdminId);
    await recordPlatformAudit(req, {
      action: "BILLEROO_DISCONNECT",
      description: "Disconnected Billeroo",
    });
    return res.sendSuccess("Billeroo disconnected", { payment: await view(req) });
  })
);

export default router;
