import * as payments from "../lib/payments/index.js";
import { paidToOf } from "./companyPayments.js";
import { getCurrentTimestampLocal } from "./dateUtils.js";

/**
 * PLAN-012 — our own record of every checkout we open (`payment_checkouts`), for
 * either provider. TLPE's status call (/sync) says only whether a transaction is
 * paid — not which booking it's for or how much — so a TLPE checkout is read back
 * through readCheckout(), which adds our reference, amount, method and link from
 * here. The amount is the one we signed into the checkout ourselves, never a
 * client-sent value. CR-066: `paidTo` says whose account it was opened with (DGSports'
 * from now on), so a later read-back or refund uses the same one.
 */

/** Open a hosted checkout with the account's provider and remember it. */
export const openProviderCheckout = async (db, { account, venueId, ...checkout }) => {
  const invoice = await payments.createInvoice(checkout, account);
  const now = getCurrentTimestampLocal();
  const [uuid] = await db.query(`SELECT UUID() AS id`);
  await db.query(
    `INSERT INTO payment_checkouts
       (paymentCheckoutId, provider, paidTo, checkoutId, venueId, externalId, amount, method, checkoutUrl,
        dateCreated, dateUpdated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE dateUpdated = VALUES(dateUpdated)`,
    [
      uuid.id,
      invoice.provider,
      paidToOf(account),
      invoice.id,
      venueId,
      checkout.externalId,
      checkout.amount,
      checkout.method || null,
      invoice.url,
      now,
      now,
    ]
  );
  return { ...invoice, method: checkout.method || null };
};

/** Our record of a checkout, or null. */
export const checkoutRecord = async (db, checkoutId) => {
  const rows = await db.query(
    `SELECT provider, paidTo, checkoutId, venueId, externalId, amount, method, checkoutUrl, dateCreated
     FROM payment_checkouts WHERE checkoutId = ? ORDER BY id DESC LIMIT 1`,
    [checkoutId]
  );
  return rows[0] || null;
};

/**
 * A checkout as its provider has it — the only source a payment is believed from —
 * with TLPE's missing reference / amount / link filled in from our record.
 */
export const readCheckout = async (db, checkoutId, account) => {
  const invoice = await payments.getInvoice(checkoutId, account);
  if (invoice.provider !== "tlpe") return invoice;
  const record = await checkoutRecord(db, checkoutId);
  if (!record) return invoice;
  return {
    ...invoice,
    externalId: record.externalId,
    amount: Number(record.amount),
    url: record.checkoutUrl,
    method: record.method,
  };
};
