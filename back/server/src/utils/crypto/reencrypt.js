import { secretBox } from "./secretBox.js";

/**
 * CR-054: every stored encrypted column, by table and business ID. A new
 * `encryptSecret()` column must be added here, or a key rotation leaves it on
 * the old key (and it becomes unreadable once DEVICE_SECRET_KEY_PREVIOUS goes).
 * `filter` (a fixed SQL condition, never user input) limits a table to the rows
 * whose column holds a secret.
 */
export const ENCRYPTED_COLUMNS = [
  {
    table: "courts",
    id: "courtId",
    columns: ["cameraRtspUrl", "camera2RtspUrl", "streamRtmpUrl", "driveRefreshToken"],
  },
  { table: "recording_sessions", id: "sessionId", columns: ["streamUrl"] },
  { table: "devices", id: "deviceId", columns: ["liveKey"] },
  { table: "session_videos", id: "sessionVideoId", columns: ["driveSessionUrl"] },
  {
    table: "companies",
    id: "companyId",
    // PLAN-012: TLPE's Authorization / Secret and the Billeroo token too
    columns: [
      "xenditSecretKeyEnc",
      "xenditCallbackTokenEnc",
      "tlpeAuthorizationEnc",
      "tlpeSecretEnc",
      "billerooTokenEnc",
    ],
  },
  // CR-056: super admins' authenticator secrets
  { table: "platform_admins", id: "platformAdminId", columns: ["totpSecret"] },
  // CR-066: DGSports' own payment account (Xendit / TLPE / Billeroo keys) — only the
  // `payment…Enc` rows of platform_settings are encrypted (the rest are plain settings)
  {
    table: "platform_settings",
    id: "settingKey",
    columns: ["value"],
    filter: "settingKey LIKE 'payment%Enc'",
  },
];

/**
 * Re-encrypt every stored secret not yet written with the current key. One
 * transaction per table; each row is locked and re-read, so a value saved
 * meanwhile isn't overwritten with an older one. A value no key can read is
 * left as it is and counted as `unreadable` (those cameras / Drive sign-ins /
 * Xendit / TLPE / Billeroo keys have to be entered again).
 *
 * @param {import("mysql2/promise").Pool | import("mysql2/promise").Connection} sql -
 *   a mysql2 pool or connection (not the app's `Database` wrapper)
 * @param {{ box?: ReturnType<import("./secretBox.js").createSecretBox>, dryRun?: boolean }} [options]
 * @returns {Promise<Array<{ table, column, reencrypted, unreadable, current }>>}
 */
export const reencryptSecrets = async (sql, { box = secretBox, dryRun = false } = {}) => {
  const report = [];
  for (const { table, id, columns, filter } of ENCRYPTED_COLUMNS) {
    const conn = typeof sql.getConnection === "function" ? await sql.getConnection() : sql;
    try {
      await conn.beginTransaction();
      const counts = Object.fromEntries(
        columns.map((column) => [column, { reencrypted: 0, unreadable: 0, current: 0 }])
      );
      const notNull = columns.map((column) => `${column} IS NOT NULL`).join(" OR ");
      const where = filter ? `(${notNull}) AND ${filter}` : notNull;
      const [rows] = await conn.query(
        `SELECT ${id} AS rowId, ${columns.join(", ")} FROM ${table} WHERE ${where} FOR UPDATE`
      );
      for (const row of rows) {
        const updates = {};
        for (const column of columns) {
          const stored = row[column];
          if (!stored) continue;
          if (!box.needsReencrypt(stored)) {
            counts[column].current += 1;
            continue;
          }
          const plain = box.decrypt(stored);
          if (plain === null) {
            counts[column].unreadable += 1;
            continue;
          }
          updates[column] = box.encrypt(plain);
          counts[column].reencrypted += 1;
        }
        const set = Object.keys(updates);
        if (set.length && !dryRun) {
          await conn.query(
            `UPDATE ${table} SET ${set.map((column) => `${column} = ?`).join(", ")} WHERE ${id} = ?`,
            [...set.map((column) => updates[column]), row.rowId]
          );
        }
      }
      await (dryRun ? conn.rollback() : conn.commit());
      for (const column of columns) report.push({ table, column, ...counts[column] });
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      if (conn !== sql) conn.release();
    }
  }
  return report;
};
