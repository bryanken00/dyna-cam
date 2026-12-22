import { getCurrentTimestampLocal } from "./dateUtils.js";
import { selectRows } from "./dbRows.js";

/**
 * CR-066: DGSports' own payment account — the one every company's players pay into.
 * Kept in `platform_settings` (one row per field) and changed only in the back office
 * (controllers/v1/backoffice/payments.controller.js). The `…Enc` fields hold
 * `encryptSecret()` values and are re-encrypted by a key rotation
 * (utils/crypto/reencrypt.js matches `payment%Enc`); nothing returns them.
 *
 * The fields mirror the company columns they replace (companies.xenditSecretKeyEnc …),
 * so utils/companyPayments.js reads both with the same code.
 */

const FIELDS = {
  paymentProvider: "paymentProvider",
  xenditSecretKeyEnc: "paymentXenditSecretKeyEnc",
  xenditCallbackTokenEnc: "paymentXenditCallbackTokenEnc",
  xenditMode: "paymentXenditMode",
  tlpeAuthorizationEnc: "paymentTlpeAuthorizationEnc",
  tlpeSecretEnc: "paymentTlpeSecretEnc",
  tlpeMode: "paymentTlpeMode",
  tlpeBilling: "paymentTlpeBilling",
  tlpeWebhookKey: "paymentTlpeWebhookKey",
  billerooTokenEnc: "paymentBillerooTokenEnc",
  billerooSku: "paymentBillerooSku",
  billerooServiceFee: "paymentBillerooServiceFee",
};

const KEYS = Object.values(FIELDS);
const FIELD_OF_KEY = Object.fromEntries(Object.entries(FIELDS).map(([field, key]) => [key, field]));

/**
 * DGSports' account as a row shaped like a company's payment columns (every field null
 * until saved). `db` = req.db or a transaction connection.
 */
export const loadPlatformPaymentRow = async (db) => {
  const rows = await selectRows(
    db,
    `SELECT settingKey, value FROM platform_settings WHERE settingKey IN (${KEYS.map(() => "?").join(", ")})`,
    KEYS
  );
  const row = Object.fromEntries(Object.keys(FIELDS).map((field) => [field, null]));
  for (const { settingKey, value } of rows) row[FIELD_OF_KEY[settingKey]] = value;
  return row;
};

/**
 * Save some fields of DGSports' account: `{ field: value }` with the FIELDS names;
 * `null` clears a field, `undefined` leaves it. Values are stored as given — callers
 * encrypt the `…Enc` ones first. `db` = req.db.
 */
export const savePlatformPayment = async (db, changes, updatedBy) => {
  const now = getCurrentTimestampLocal();
  for (const [field, raw] of Object.entries(changes)) {
    const settingKey = FIELDS[field];
    if (!settingKey || raw === undefined) continue;
    // A cleared field keeps its row with a NULL value (rows are never deleted)
    await db.query(
      `INSERT INTO platform_settings (settingKey, value, updatedBy, dateCreated, dateUpdated)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE value = VALUES(value), updatedBy = VALUES(updatedBy), dateUpdated = VALUES(dateUpdated)`,
      [settingKey, raw === null ? null : String(raw), updatedBy || null, now, now]
    );
  }
};
