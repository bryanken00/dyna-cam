// CR-053 (standalone edition) — no back office. `npm run db:setup` makes the company, its
// Owner, its one venue and the box enroll key (scripts/_seed-standalone.js); `db:data`
// re-applies them after the demo load (scripts/seed-standalone.js). The key lives in a
// private file (back/.box-enroll-key; BOX_ENROLL_KEY_FILE here) that the recorder box on
// the same machine reads, and a box that names no venue enrols into its company's only
// one. /api/v1/backoffice/* is not mounted.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import argon2 from "argon2";

import {
  BACK as BACK_DIR,
  connectToServer,
  dropTestDatabase,
  loadTestEnv,
  newTestDatabaseName,
  runScript,
  startTestApp,
} from "./helpers/testApp.js";

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const KEY_A = "standalone-box-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const KEY_B = "standalone-box-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "standalone-key-"));
let fileNo = 0;
/** A key file path of its own (written when `key` is given). */
const keyFile = (key) => {
  fileNo += 1;
  const file = path.join(TMP, `box-${fileNo}.key`);
  if (key !== undefined) fs.writeFileSync(file, `${key}\n`, { mode: 0o600 });
  return file;
};
const OWNER_SETUP = {
  COMPANY_NAME: "Court Kings",
  OWNER_EMAIL: "owner@courtkings.test",
  OWNER_PASSWORD: "Court-Kings-Passw0rd",
  OWNER_FIRST_NAME: "",
  OWNER_LAST_NAME: "",
  VENUE_NAME: "",
};

after(() => fs.rmSync(TMP, { recursive: true, force: true }));

describe("standalone setup (CR-053)", () => {
  describe("setup script", () => {
    let server;
    const extra = [];

    before(async () => {
      loadTestEnv(); // the database login and the test settings (no app started here)
      server = await connectToServer();
    });
    after(async () => {
      for (const name of extra) await dropTestDatabase(server, name);
      await server.end();
    });

    const exists = async (name) => (await server.query(`SHOW DATABASES LIKE ?`, [name]))[0].length === 1;
    const counts = async (name) => {
      const [[row]] = await server.query(
        `SELECT
           (SELECT COUNT(*) FROM \`${name}\`.companies) AS companies,
           (SELECT COUNT(*) FROM \`${name}\`.users) AS users,
           (SELECT COUNT(*) FROM \`${name}\`.venues) AS venues,
           (SELECT COUNT(*) FROM \`${name}\`.platform_admins) AS superAdmins`
      );
      return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]));
    };

    it("refuses an unusable OWNER_PASSWORD or key file before creating anything", async () => {
      const name = newTestDatabaseName();
      extra.push(name);
      const cases = [
        [{ OWNER_PASSWORD: "short" }, /at least 8/],
        [{ OWNER_PASSWORD: "password123" }, /too common/],
        [{ BOX_ENROLL_KEY_FILE: keyFile("too-short") }, /doesn't hold a usable box enroll key/],
        [{ BOX_ENROLL_KEY_FILE: keyFile(`${"k".repeat(20)} ${"k".repeat(20)}`) }, /usable box enroll key/],
      ];
      for (const [env, message] of cases) {
        const run = runScript("setup-database.js", {
          DB_DATABASE: name,
          ...OWNER_SETUP,
          BOX_ENROLL_KEY_FILE: keyFile(),
          ...env,
        });
        assert.equal(run.ok, false, JSON.stringify(env));
        assert.match(run.output, message);
      }
      assert.equal(await exists(name), false);
    });

    it("without OWNER_EMAIL / OWNER_PASSWORD makes nothing and says what to set — no super admin either", async () => {
      const name = newTestDatabaseName();
      extra.push(name);
      const file = keyFile();
      const run = runScript("setup-database.js", {
        DB_DATABASE: name,
        OWNER_EMAIL: "",
        OWNER_PASSWORD: "",
        BOX_ENROLL_KEY_FILE: file,
        SUPERADMIN_EMAIL: "",
        SUPERADMIN_PASSWORD: "",
      });
      assert.equal(run.ok, true, run.output);
      assert.match(run.output, /Set OWNER_EMAIL and OWNER_PASSWORD/);
      assert.deepEqual(await counts(name), { companies: 0, users: 0, venues: 0, superAdmins: 0 });
      assert.equal(fs.existsSync(file), false, "no key file without a company");
    });

    it("makes the company, its Owner (no forced change, every permission), its venue and the key file", async () => {
      const name = newTestDatabaseName();
      extra.push(name);
      const file = keyFile();
      const run = runScript("setup-database.js", { DB_DATABASE: name, ...OWNER_SETUP, BOX_ENROLL_KEY_FILE: file });
      assert.equal(run.ok, true, run.output);
      assert.match(run.output, /Password: the value of OWNER_PASSWORD/);
      assert.ok(!run.output.includes(OWNER_SETUP.OWNER_PASSWORD), "the password is never printed");
      assert.deepEqual(await counts(name), { companies: 1, users: 1, venues: 1, superAdmins: 0 });

      // The key file: made once, private, 32 random bytes; only its hash in the database
      assert.ok(fs.existsSync(file));
      if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
      const key = fs.readFileSync(file, "utf8").trim();
      assert.equal(key.length, 43);
      assert.ok(!run.output.includes(key), "the key is never printed");

      const [[company]] = await server.query(
        `SELECT name, slug, status, enrollKeyHash FROM \`${name}\`.companies`
      );
      assert.equal(company.name, "Court Kings");
      assert.equal(company.slug, "default");
      assert.equal(company.status, "Active");
      assert.equal(company.enrollKeyHash, sha256(key));

      const [[venue]] = await server.query(`SELECT name, status FROM \`${name}\`.venues`);
      assert.deepEqual({ ...venue }, { name: "Court Kings", status: "Active" });

      // CR-066: the video watermark starts with the DiGiSports Cam logo, on
      const [marks] = await server.query(
        `SELECT settingKey, value FROM \`${name}\`.platform_settings ORDER BY settingKey`
      );
      const mark = Object.fromEntries(marks.map((row) => [row.settingKey, row.value]));
      assert.equal(mark.watermarkEnabled, "1");
      assert.equal(mark.watermarkCorner, "BR");
      assert.match(mark.watermarkLogoUrl, /^\/public\/uploads\/admin\/platform\/watermark\/[0-9a-f]{64}\.png$/);
      const logo = path.join(BACK_DIR, mark.watermarkLogoUrl);
      assert.ok(fs.existsSync(logo), "the logo file is in the uploads");
      assert.deepEqual(
        fs.readFileSync(logo),
        fs.readFileSync(path.join(BACK_DIR, "scripts/assets/watermark-logo.png"))
      );

      const [[owner]] = await server.query(
        `SELECT u.firstName, u.lastName, c.password, c.mustChangePassword, r.roleName
         FROM \`${name}\`.users u
         INNER JOIN \`${name}\`.credentials c ON c.accountId = u.accountId
         INNER JOIN \`${name}\`.roles r ON r.roleId = u.roleId
         WHERE c.email = ?`,
        [OWNER_SETUP.OWNER_EMAIL]
      );
      assert.equal(owner.roleName, "Owner");
      assert.equal(`${owner.firstName} ${owner.lastName}`, "Venue Owner");
      assert.equal(Number(owner.mustChangePassword), 0);
      assert.ok(await argon2.verify(owner.password, OWNER_SETUP.OWNER_PASSWORD));

      const [[perms]] = await server.query(
        `SELECT
           (SELECT COUNT(*) FROM \`${name}\`.permissions WHERE status = 'Active') AS total,
           (SELECT COUNT(*) FROM \`${name}\`.role_permissions WHERE accessLevel = 'write') AS granted`
      );
      assert.ok(Number(perms.total) > 0);
      assert.equal(Number(perms.granted), Number(perms.total));

      // Re-run: nothing new; the Owner is kept (a changed OWNER_PASSWORD doesn't reset it),
      // the venue isn't doubled, the same key file is used
      const again = runScript("setup-database.js", {
        DB_DATABASE: name,
        ...OWNER_SETUP,
        OWNER_PASSWORD: "Another-Passw0rd-123",
        VENUE_NAME: "Another Venue",
        BOX_ENROLL_KEY_FILE: file,
      });
      assert.equal(again.ok, true, again.output);
      assert.match(again.output, /already exists — kept as it is \(Owner: owner@courtkings\.test\)/);
      assert.match(again.output, /Box enroll key already set/);
      assert.deepEqual(await counts(name), { companies: 1, users: 1, venues: 1, superAdmins: 0 });
      assert.equal(fs.readFileSync(file, "utf8").trim(), key);
      const [[kept]] = await server.query(
        `SELECT c.password FROM \`${name}\`.credentials c WHERE c.email = ?`,
        [OWNER_SETUP.OWNER_EMAIL]
      );
      assert.ok(await argon2.verify(kept.password, OWNER_SETUP.OWNER_PASSWORD));

      // CR-066: once set (here: the logo removed in Admin), setup leaves the watermark alone
      assert.doesNotMatch(again.output, /Video watermark/);
      await server.query(
        `UPDATE \`${name}\`.platform_settings SET value = CASE settingKey
           WHEN 'watermarkEnabled' THEN '0' ELSE NULL END
         WHERE settingKey IN ('watermarkEnabled', 'watermarkLogoUrl')`
      );
      const third = runScript("seed-standalone.js", { DB_DATABASE: name, ...OWNER_SETUP, BOX_ENROLL_KEY_FILE: file });
      assert.equal(third.ok, true, third.output);
      const [[off]] = await server.query(
        `SELECT value FROM \`${name}\`.platform_settings WHERE settingKey = 'watermarkEnabled'`
      );
      assert.equal(off.value, "0");

      // Another key file (or a deleted one, re-made) replaces the key — db:data's last step
      const other = keyFile(KEY_B);
      const rekey = runScript("seed-standalone.js", { DB_DATABASE: name, ...OWNER_SETUP, BOX_ENROLL_KEY_FILE: other });
      assert.equal(rekey.ok, true, rekey.output);
      assert.match(rekey.output, /Box enroll key set from/);
      const [[rekeyed]] = await server.query(`SELECT enrollKeyHash FROM \`${name}\`.companies`);
      assert.equal(rekeyed.enrollKeyHash, sha256(KEY_B));
    });
  });

  describe("the running API", () => {
    let ctx;
    const home = {};
    const other = {};
    let ipNo = 0;

    /** Each enrolment from its own documentation-range IP (the per-IP limits stay on). */
    const enrol = (enrollKey, venueId, name = "Box") => {
      ipNo += 1;
      return ctx.api("POST", "/pair/enroll", {
        body: { enrollKey, ...(venueId === undefined ? {} : { venueId }), name, agentVersion: "test" },
        headers: { "X-Forwarded-For": `198.18.1.${ipNo}` },
      });
    };
    const refused = (res) => {
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.match(res.body.message, /isn't accepted/);
    };
    /** db:data's last step, against this test's database, with the key in its own file. */
    const applyKey = (key) => {
      const run = runScript("seed-standalone.js", {
        DB_DATABASE: ctx.database,
        OWNER_EMAIL: "",
        OWNER_PASSWORD: "",
        BOX_ENROLL_KEY_FILE: keyFile(key),
      });
      assert.equal(run.ok, true, run.output);
      return run;
    };

    before(async () => {
      ctx = await startTestApp({ env: { PAIR_MAX_FAILURES: "1000", RATE_LIMIT_PAIR_POINTS: "1000" } });
      home.owner = await ctx.owner();
      const company = await ctx.createCompany("Other Club");
      other.venueId = (
        await ctx.api("POST", "/admin/venues", { token: company.owner.token, body: { name: "Other Courts" } })
      ).data.venueId;
    });
    after(() => ctx?.stop());

    it("has no back office", async () => {
      for (const [method, url] of [
        ["GET", "/backoffice/auth/csrf-token"],
        ["POST", "/backoffice/auth/login"],
        ["GET", "/backoffice/companies"],
        ["POST", "/backoffice/companies/x/enroll-key"],
        ["GET", "/backoffice/admins"],
        ["GET", "/backoffice/activity"],
      ]) {
        const res = await ctx.api(method, url, { body: method === "POST" ? {} : undefined });
        assert.equal(res.status, 404, `${method} ${url}`);
      }
    });

    it("a box with no VENUE_ID waits (409 NO_VENUE) while the company has no venue", async () => {
      // The harness's default company starts with no venue; setup would make one
      applyKey(KEY_A);
      const [[{ n }]] = await ctx.sql.query(
        `SELECT COUNT(*) AS n FROM venues v INNER JOIN companies c ON c.companyId = v.companyId
         WHERE c.slug = 'default' AND v.status != 'Deleted'`
      );
      assert.equal(Number(n), 1, "seed-standalone made the one venue");
      await ctx.sql.query(
        `UPDATE venues v INNER JOIN companies c ON c.companyId = v.companyId
         SET v.status = 'Deleted' WHERE c.slug = 'default'`
      );
      const waiting = await enrol(KEY_A);
      assert.equal(waiting.status, 409, JSON.stringify(waiting.body));
      assert.equal(waiting.body.code, "NO_VENUE");
      refused(await enrol(KEY_B)); // a wrong key is still just refused
    });

    it("a box with no VENUE_ID enrols into the company's only venue", async () => {
      home.venueId = (
        await ctx.api("POST", "/admin/venues", { token: home.owner.token, body: { name: "Home Courts" } })
      ).data.venueId;
      const box = await enrol(KEY_A, undefined, "Court Box");
      assert.equal(box.status, 201, JSON.stringify(box.body));
      assert.equal(box.data.venue.venueId, home.venueId);
      const [[device]] = await ctx.sql.query(`SELECT venueId FROM devices WHERE deviceId = ?`, [
        box.data.device.deviceId,
      ]);
      assert.equal(device.venueId, home.venueId);
      // Naming a venue still works, only the company's own
      assert.equal((await enrol(KEY_A, home.venueId)).status, 201);
      refused(await enrol(KEY_A, other.venueId));
    });

    it("refuses a box with no VENUE_ID when the company has several venues", async () => {
      const second = await ctx.api("POST", "/admin/venues", {
        token: home.owner.token,
        body: { name: "Second Courts" },
      });
      refused(await enrol(KEY_A));
      assert.equal((await enrol(KEY_A, second.data.venueId)).status, 201);
      await ctx.sql.query(`UPDATE venues SET status = 'Deleted' WHERE venueId = ?`, [second.data.venueId]);
    });

    it("a new key file stops the old key; enrolled boxes keep working", async () => {
      const box = await enrol(KEY_A, undefined, "Before");
      assert.equal(box.status, 201, JSON.stringify(box.body));
      applyKey(KEY_B);
      refused(await enrol(KEY_A));
      assert.equal((await enrol(KEY_B, undefined, "After")).status, 201);
      const beat = await ctx.api("POST", "/device/heartbeat", {
        body: { cameras: [] },
        headers: { Authorization: `Device ${box.data.token}` },
      });
      assert.equal(beat.status, 200, JSON.stringify(beat.body));
    });

    it("refuses the key while the company is suspended", async () => {
      await ctx.sql.query(`UPDATE companies SET status = 'Suspended' WHERE slug = 'default'`);
      try {
        refused(await enrol(KEY_B));
      } finally {
        await ctx.sql.query(`UPDATE companies SET status = 'Active' WHERE slug = 'default'`);
      }
      assert.equal((await enrol(KEY_B)).status, 201);
    });

    it("ctx.pairBox still enrols with the venue's company key", async () => {
      assert.equal((await ctx.pairBox(null, home.venueId, "Harness Box")).status, 201);
    });
  });
});
