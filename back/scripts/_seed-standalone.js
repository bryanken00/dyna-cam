/**
 * CR-053 (standalone edition) — shared seed: the venue's company, its Owner, its one
 * venue and the recorder box enroll key. The standalone edition has no back office,
 * so this is what `npm run db:setup` (setup-database*.js) and `npm run db:data`
 * (seed-standalone.js, after the demo load) do instead of making a super admin.
 *
 *   - The company is the one with slug "default". When there is none yet, it is made
 *     (utils/companies.js createCompany — the same as the back office did) with its
 *     Owner from OWNER_EMAIL / OWNER_PASSWORD. The password is the installer's own, so
 *     there is no forced change at first sign-in (like the super admin's on main).
 *     Without those two, nothing is made and setup says what to set.
 *   - The company's one venue (VENUE_NAME, default the company's name) when it has none
 *     — Admin has no Add venue in this edition.
 *   - The box enroll key lives in a private file, back/.box-enroll-key (0600, git-ignored;
 *     BOX_ENROLL_KEY_FILE to move it): made once with 32 random bytes, then its SHA-256
 *     is the company's enroll key on every run. The recorder box on the same machine
 *     reads the file itself (edge/ has no ENROLL_KEY / VENUE_ID on standalone). Delete
 *     the file and re-run setup for a new key; enrolled boxes keep their own token.
 *   - An existing company, Owner and venue are never changed (name, email, password).
 *   - CR-066: the video watermark starts with the DiGiSports Cam logo (scripts/assets/
 *     watermark-logo.png, copied into public/uploads/admin/platform/watermark/) and turned
 *     on — only the first time: once the watermark has been set (or the logo removed in
 *     Admin → Watermark), setup leaves it alone.
 *
 * Env:
 *   COMPANY_NAME     the company's name (default "DGSports")
 *   OWNER_EMAIL      the Owner's Admin sign-in email
 *   OWNER_PASSWORD   its password: 8+ characters, not a well-known weak one
 *   OWNER_FIRST_NAME / OWNER_LAST_NAME   optional (default "Venue" "Owner")
 *   VENUE_NAME       the venue's name (default the company's name)
 *   BOX_ENROLL_KEY_FILE  where the key file is (default back/.box-enroll-key)
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { passwordProblem } from "../server/src/utils/passwordPolicy.js";
import { createCompany } from "../server/src/utils/companies.js";
import { saveWatermark, WATERMARK_UPLOAD_FOLDER } from "../server/src/utils/watermark.js";

export const STANDALONE_SLUG = "default";
const MIN_PASSWORD_LENGTH = 8; // same minimum the API enforces
const MIN_ENROLL_KEY_LENGTH = 32; // the recorder box's minimum (edge/src/config.js)
const BACK_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Where the box enroll key file is: BOX_ENROLL_KEY_FILE, else back/.box-enroll-key. */
export const enrollKeyFile = () =>
  path.resolve(BACK_DIR, (process.env.BOX_ENROLL_KEY_FILE || "").trim() || ".box-enroll-key");

const settings = () => ({
  companyName: (process.env.COMPANY_NAME || "").trim() || "DGSports",
  email: (process.env.OWNER_EMAIL || "").trim().toLowerCase(),
  password: process.env.OWNER_PASSWORD || "",
  firstName: (process.env.OWNER_FIRST_NAME || "").trim() || "Venue",
  lastName: (process.env.OWNER_LAST_NAME || "").trim() || "Owner",
  venueName: (process.env.VENUE_NAME || "").trim(),
});

const sha256 = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");

/** The key in the file, checked; null when there's no file yet. */
function readEnrollKey(file) {
  if (!fs.existsSync(file)) return null;
  const key = fs.readFileSync(file, "utf8").trim();
  if (key.length < MIN_ENROLL_KEY_LENGTH || key.length > 500 || /\s/.test(key)) {
    throw new Error(
      `${file} doesn't hold a usable box enroll key (${MIN_ENROLL_KEY_LENGTH}–500 characters, no spaces) — ` +
        "delete it and run setup again for a new one"
    );
  }
  return key;
}

/** The key file's key, made (0600) when there's none yet. */
function ensureEnrollKey(file) {
  const existing = readEnrollKey(file);
  if (existing) return { key: existing, made: false };
  const key = crypto.randomBytes(32).toString("base64url");
  fs.writeFileSync(file, `${key}\n`, { mode: 0o600, flag: "wx" });
  return { key, made: true };
}

/** CR-066: the DiGiSports Cam logo the watermark starts with (trimmed watermark.png). */
export const WATERMARK_LOGO_ASSET = path.join(BACK_DIR, "scripts", "assets", "watermark-logo.png");

/**
 * CR-066: the first time only (no watermark logo setting stored, even an empty one),
 * copy the DiGiSports Cam logo into the uploads and turn the watermark on.
 * `connection` is a mysql2 connection; saveWatermark only needs `query`.
 * @returns {Promise<boolean>} whether it was set
 */
export async function seedWatermark(connection) {
  const [rows] = await connection.query(
    `SELECT 1 FROM platform_settings WHERE settingKey = 'watermarkLogoUrl' LIMIT 1`
  );
  if (rows.length > 0) return false;
  const bytes = fs.readFileSync(WATERMARK_LOGO_ASSET);
  // Named after its content, like an upload's random name: running it again reuses the file
  const name = crypto.createHash("sha256").update(bytes).digest("hex");
  const relative = `public/${WATERMARK_UPLOAD_FOLDER}/${name}.png`;
  const target = path.join(BACK_DIR, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (!fs.existsSync(target)) fs.writeFileSync(target, bytes);
  const db = { query: async (sql, params) => (await connection.query(sql, params))[0] };
  await saveWatermark(
    db,
    { logoUrl: `/${relative}`, enabled: true, corner: "BR", widthPercent: 12, opacity: 85 },
    null
  );
  return true;
}

/** Throws if OWNER_PASSWORD or the key file is unusable (call before destructive steps). */
export function checkStandaloneSeedEnv() {
  readEnrollKey(enrollKeyFile());
  const { email, password } = settings();
  if (password) {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`OWNER_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    const problem = passwordProblem(password, { email });
    if (problem) throw new Error(`OWNER_PASSWORD refused: ${problem}`);
  }
}

/**
 * @param {import("mysql2/promise").Connection} connection - database already selected
 * @param {{ timestamp: string }} options
 * @returns {Promise<{ companyCreated: boolean, venueCreated: boolean, enrollKeySet: boolean }>}
 */
export async function seedStandalone(connection, { timestamp }) {
  checkStandaloneSeedEnv();
  const { companyName, email, password, firstName, lastName, venueName } = settings();
  const result = { companyCreated: false, venueCreated: false, enrollKeySet: false, watermarkSet: false };

  let [[company]] = await connection.query(
    `SELECT companyId, name, enrollKeyHash FROM companies
     WHERE slug = ? AND status != 'Deleted' LIMIT 1`,
    [STANDALONE_SLUG]
  );

  if (!company) {
    if (!email || !password) {
      console.log(
        "   ⚠️  No company yet. Set OWNER_EMAIL and OWNER_PASSWORD in back/.env,\n" +
          "      then run npm run db:setup again — it makes the company and its Owner."
      );
      return result;
    }
    await connection.beginTransaction();
    try {
      const made = await createCompany(connection, {
        name: companyName,
        slug: STANDALONE_SLUG,
        owner: { firstName, lastName, email, password },
      });
      if (!made.ok) throw new Error(made.message);
      // The installer chose this password in back/.env — no forced change
      await connection.execute(
        `UPDATE credentials SET mustChangePassword = 0, dateUpdated = ? WHERE accountId = ?`,
        [timestamp, made.ownerAccountId]
      );
      await connection.commit();
    } catch (err) {
      await connection.rollback().catch(() => {});
      throw new Error(`Making the company failed: ${err.message}`);
    }
    result.companyCreated = true;
    [[company]] = await connection.query(
      `SELECT companyId, name, enrollKeyHash FROM companies WHERE slug = ? LIMIT 1`,
      [STANDALONE_SLUG]
    );
    console.log(`   ✅ Company "${company.name}" and its Owner made`);
    console.log("\n   📋 Owner login (Admin, /admin):");
    console.log(`      Email:    ${email}`);
    console.log("      Password: the value of OWNER_PASSWORD");
  } else {
    const [[owner]] = await connection.query(
      `SELECT c.email FROM users u
       INNER JOIN roles r ON r.roleId = u.roleId AND r.roleName = 'Owner'
       INNER JOIN credentials c ON c.accountId = u.accountId
       WHERE u.companyId = ? AND u.status != 'Deleted' LIMIT 1`,
      [company.companyId]
    );
    console.log(
      `   ⏭️  Company "${company.name}" already exists — kept as it is` +
        (owner ? ` (Owner: ${owner.email})` : "")
    );
  }

  // CR-066: the video watermark (Admin → Watermark) starts with the DiGiSports Cam logo
  result.watermarkSet = await seedWatermark(connection);
  if (result.watermarkSet) {
    console.log("   ✅ Video watermark: the DiGiSports Cam logo, on (change it in Admin → Watermark)");
  }

  // The one venue (Admin has no Add venue in this edition)
  const [[venueCount]] = await connection.query(
    `SELECT COUNT(*) AS n FROM venues WHERE companyId = ? AND status != 'Deleted'`,
    [company.companyId]
  );
  if (Number(venueCount.n) === 0) {
    const [[{ venueId }]] = await connection.query(`SELECT UUID() AS venueId`);
    await connection.query(
      `INSERT INTO venues (venueId, companyId, name, status, dateCreated, dateUpdated)
       VALUES (?, ?, ?, 'Active', ?, ?)`,
      [venueId, company.companyId, venueName || company.name, timestamp, timestamp]
    );
    result.venueCreated = true;
    console.log(`   ✅ Venue "${venueName || company.name}" made — add its courts in Admin → Venues`);
  }

  const file = enrollKeyFile();
  const { key: enrollKey, made } = ensureEnrollKey(file);
  if (made) console.log(`   ✅ Box enroll key made in ${file} (the recorder box on this machine reads it)`);
  if (company.enrollKeyHash === sha256(enrollKey)) {
    console.log("   ⏭️  Box enroll key already set");
    return result;
  }
  await connection.query(
    `UPDATE companies SET enrollKeyHash = ?, enrollKeyCreatedAt = ?, dateUpdated = ?
     WHERE companyId = ?`,
    [sha256(enrollKey), timestamp, timestamp, company.companyId]
  );
  result.enrollKeySet = true;
  console.log(`   ✅ Box enroll key set from ${file}`);
  return result;
}
