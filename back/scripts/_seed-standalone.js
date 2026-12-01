/**
 * CR-053 (standalone edition) — shared seed: the venue's company, its Owner and the
 * recorder box enroll key, from back/.env. The standalone edition has no back office,
 * so this is what `npm run db:setup` (setup-database*.js) and `npm run db:data`
 * (seed-standalone.js, after the demo load) do instead of making a super admin.
 *
 *   - The company is the one with slug "default". When there is none yet, it is made
 *     (utils/companies.js createCompany — the same as the back office did) with its
 *     Owner from OWNER_EMAIL / OWNER_PASSWORD. The password is the installer's own, so
 *     there is no forced change at first sign-in (like the super admin's on main).
 *     Without those two, nothing is made and setup says what to set.
 *   - BOX_ENROLL_KEY, when set, is that company's box enroll key on every run (only its
 *     SHA-256 is kept, as the back office did). The same value goes in edge/.env as
 *     ENROLL_KEY. Changing it stops new boxes enrolling with the old one; enrolled boxes
 *     keep their own token.
 *   - An existing company and Owner are never changed (name, email, password).
 *
 * Env:
 *   COMPANY_NAME     the company's name (default "DGSports")
 *   OWNER_EMAIL      the Owner's Admin sign-in email
 *   OWNER_PASSWORD   its password: 8+ characters, not a well-known weak one
 *   OWNER_FIRST_NAME / OWNER_LAST_NAME   optional (default "Venue" "Owner")
 *   BOX_ENROLL_KEY   at least 32 characters, e.g. `openssl rand -base64 32`
 */

import crypto from "node:crypto";
import { passwordProblem } from "../server/src/utils/passwordPolicy.js";
import { createCompany } from "../server/src/utils/companies.js";

export const STANDALONE_SLUG = "default";
const MIN_PASSWORD_LENGTH = 8; // same minimum the API enforces
const MIN_ENROLL_KEY_LENGTH = 32; // the recorder box's minimum (edge/src/config.js)

const settings = () => ({
  companyName: (process.env.COMPANY_NAME || "").trim() || "DGSports",
  email: (process.env.OWNER_EMAIL || "").trim().toLowerCase(),
  password: process.env.OWNER_PASSWORD || "",
  firstName: (process.env.OWNER_FIRST_NAME || "").trim() || "Venue",
  lastName: (process.env.OWNER_LAST_NAME || "").trim() || "Owner",
  enrollKey: (process.env.BOX_ENROLL_KEY || "").trim(),
});

const sha256 = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");

/** Throws if OWNER_PASSWORD or BOX_ENROLL_KEY is set but unusable (call before destructive steps). */
export function checkStandaloneSeedEnv() {
  const { email, password, enrollKey } = settings();
  if (password) {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`OWNER_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    const problem = passwordProblem(password, { email });
    if (problem) throw new Error(`OWNER_PASSWORD refused: ${problem}`);
  }
  if (enrollKey && (enrollKey.length < MIN_ENROLL_KEY_LENGTH || enrollKey.length > 500)) {
    throw new Error(
      `BOX_ENROLL_KEY must be ${MIN_ENROLL_KEY_LENGTH}–500 characters (e.g. the output of: openssl rand -base64 32)`
    );
  }
  if (enrollKey && /\s/.test(enrollKey)) {
    throw new Error("BOX_ENROLL_KEY can't contain spaces");
  }
}

/**
 * @param {import("mysql2/promise").Connection} connection - database already selected
 * @param {{ timestamp: string }} options
 * @returns {Promise<{ companyCreated: boolean, enrollKeySet: boolean }>}
 */
export async function seedStandalone(connection, { timestamp }) {
  checkStandaloneSeedEnv();
  const { companyName, email, password, firstName, lastName, enrollKey } = settings();
  const result = { companyCreated: false, enrollKeySet: false };

  let [[company]] = await connection.query(
    `SELECT companyId, name, enrollKeyHash FROM companies
     WHERE slug = ? AND status != 'Deleted' LIMIT 1`,
    [STANDALONE_SLUG]
  );

  if (!company) {
    if (!email || !password) {
      console.log(
        "   ⚠️  No company yet. Set OWNER_EMAIL and OWNER_PASSWORD (and BOX_ENROLL_KEY) in back/.env,\n" +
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

  if (!enrollKey) {
    console.log("   ⚠️  BOX_ENROLL_KEY is not set — recorder boxes can't enrol until it is");
    return result;
  }
  if (company.enrollKeyHash === sha256(enrollKey)) {
    console.log("   ⏭️  Box enroll key already matches BOX_ENROLL_KEY");
    return result;
  }
  await connection.query(
    `UPDATE companies SET enrollKeyHash = ?, enrollKeyCreatedAt = ?, dateUpdated = ?
     WHERE companyId = ?`,
    [sha256(enrollKey), timestamp, timestamp, company.companyId]
  );
  result.enrollKeySet = true;
  console.log("   ✅ Box enroll key set from BOX_ENROLL_KEY — use the same value as ENROLL_KEY in edge/.env");
  return result;
}
