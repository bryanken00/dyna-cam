import express from "express";
import { catchAsync } from "../../../utils/catchAsync.js";
import { checkPermission } from "../../../middlewares/checkPermission.middleware.js";
import { platformPaymentAccount } from "../../../utils/companyPayments.js";
import { providerLabel } from "../../../lib/payments/index.js";
import { isPaymentSandbox } from "../../../lib/payments/xendit.js";

/**
 * CR-066 — whether online payment is on, read-only, mounted at
 * /api/v1/admin/online-payment. Companies no longer set up online payment: every
 * company's players pay into DGSports' own account, set up in the back office, and
 * DGSports pays each company its share. Admin → Payments shows this line only — never
 * a key, a mode or a webhook URL. Permission: payments (read).
 */
const router = express.Router();

router.get(
  "/",
  checkPermission("payments", null, "read"),
  catchAsync(async (req, res) => {
    const account = await platformPaymentAccount(req.db);
    const on = isPaymentSandbox() || account.source !== "none";
    return res.sendSuccess("Online payment", {
      onlinePayment: { on, provider: on ? providerLabel(account) : null, runBy: "DGSports" },
    });
  })
);

export default router;
