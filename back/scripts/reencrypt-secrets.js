/**
 * CR-054: re-encrypt every stored secret (camera addresses, stream keys, Drive
 * sign-ins and uploads, live-view keys, companies' Xendit keys) with the current
 * DEVICE_SECRET_KEY. Reads DB_* and the keys from back/.env.
 *
 *   npm run secrets:reencrypt              re-encrypt, then print what changed
 *   npm run secrets:reencrypt -- --dry-run count only, change nothing
 *
 * Rotating the key (docs/cloud-deployment-runbook.md §13):
 *   1. DEVICE_SECRET_KEY_PREVIOUS = the old key, DEVICE_SECRET_KEY = a new one
 *      (openssl rand -hex 32); save both in DGSI's password manager
 *   2. restart the API, run this script, check "unreadable" is 0
 *   3. remove DEVICE_SECRET_KEY_PREVIOUS and restart again
 *
 * Safe to run again: values already on the current key are left alone.
 * `dateUpdated` isn't touched — the stored value changes, the setting doesn't.
 */
import "dotenv/config";
import mysql from "mysql2/promise";

const { reencryptSecrets } = await import("../server/src/utils/crypto/reencrypt.js");
const { secretBox } = await import("../server/src/utils/crypto/secretBox.js");

const dryRun = process.argv.includes("--dry-run");

const sql = await mysql.createConnection({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT || "3306", 10),
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_DATABASE,
});

try {
  console.log(
    `${dryRun ? "Dry run — nothing is written. " : ""}Current key id: ${secretBox.keyId}` +
      (process.env.DEVICE_SECRET_KEY_PREVIOUS ? " (previous key set, read only)" : "")
  );
  const report = await reencryptSecrets(sql, { dryRun });
  console.table(report);
  const unreadable = report.reduce((sum, row) => sum + row.unreadable, 0);
  const changed = report.reduce((sum, row) => sum + row.reencrypted, 0);
  console.log(`${dryRun ? "Would re-encrypt" : "Re-encrypted"} ${changed} value(s).`);
  if (unreadable > 0) {
    console.log(
      `⚠️  ${unreadable} value(s) can't be read with either key. Keep DEVICE_SECRET_KEY_PREVIOUS ` +
        "until you know why; otherwise those cameras, Drive connections or Xendit keys must be " +
        "entered again."
    );
    process.exitCode = 2;
  } else if (!dryRun && process.env.DEVICE_SECRET_KEY_PREVIOUS) {
    console.log(
      "✅ Every value is on the current key — remove DEVICE_SECRET_KEY_PREVIOUS and restart."
    );
  }
} finally {
  await sql.end();
}

// The logger the secret box loads keeps the event loop open
process.exit(process.exitCode ?? 0);
