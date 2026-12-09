import express from "express";
import { logger } from "../../../../config/logger.js";
import { catchAsync, validateBody, validateParams } from "../../../utils/catchAsync.js";
import { PaymentError } from "../../../lib/payments/errors.js";
import { verifyNotification } from "../../../lib/payments/tlpe.js";
import { tlpeAccountForWebhookKey } from "../../../utils/companyPayments.js";
import { settleInvoice } from "../../../utils/bookingPayments.js";
import { tlpeWebhookParamsSchema, tlpeWebhookSchema } from "../../../validators/webhooks.validator.js";

/**
 * PLAN-012 — TLPE's payment notifications, mounted at /api/v1/webhooks/tlpe with NO
 * login. Each company connected to TLPE has its own URL, /webhooks/tlpe/:webhookKey
 * (a random key stored on the company; AltPayNet registers it when they board us).
 *
 * TLPE sends `{ payload: <JWT> }` signed HS256 with the company's Secret (iss "TLPE",
 * aud "TLPE Notification"). A payload that doesn't verify with **that company's**
 * Secret is a 401 and nothing changes. Even a verified one is only a hint: the
 * transaction is read back with TLPE's /sync, and only that company's venues'
 * bookings are settled (WRONG_COMPANY otherwise) — utils/bookingPayments.js.
 * BUG-054: a verified **failed** result is taken as it says, with its reason — it
 * changes no money (the checkout is let go; Pay opens a new one), so no /sync call.
 *
 * Every verified notification answers 200 so TLPE stops sending it; only when TLPE's
 * own API can't be reached do we answer 503, so it tries again (the minute job also
 * polls open TLPE checkouts, in case it doesn't).
 */
const router = express.Router();

router.post(
  "/:webhookKey",
  validateParams(tlpeWebhookParamsSchema),
  validateBody(tlpeWebhookSchema),
  catchAsync(async (req, res) => {
    const account = await tlpeAccountForWebhookKey(req.db, req.params.webhookKey);
    const notice = account ? verifyNotification(req.body.payload, account) : null;
    if (!notice) {
      logger.warn("TLPE notification that doesn't verify", { ip: req.ip });
      return res.sendError("Invalid notification", 401);
    }
    const failed =
      notice.status === "FAILED"
        ? { provider: "tlpe", id: notice.transactionId, status: "FAILED", paid: false, failureReason: notice.message }
        : undefined;
    try {
      const { outcome } = await settleInvoice(req.db, notice.transactionId, {
        invoice: failed,
        account,
        companyId: account.companyId,
      });
      return res.sendSuccess("Notification handled", { outcome });
    } catch (err) {
      if (err instanceof PaymentError && err.transient) {
        logger.error("TLPE notification: TLPE's API couldn't be read — asking for a retry", { error: err.message });
        return res.sendError("TLPE could not be reached — try again", 503);
      }
      if (err instanceof PaymentError) {
        logger.warn("TLPE notification for a transaction TLPE doesn't know", { error: err.message });
        return res.sendSuccess("Ignored", { outcome: "UNKNOWN" });
      }
      throw err;
    }
  })
);

export default router;
