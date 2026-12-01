// CR-053 (standalone edition) — no back office. `npm run db:setup` makes the company, its
// Owner and the box enroll key from back/.env (scripts/_seed-standalone.js); `db:data`
// re-applies them after the demo load (scripts/seed-standalone.js). /api/v1/backoffice/*
// is not mounted. A box enrols with ENROLL_KEY = BOX_ENROLL_KEY, only into that
// company's venues.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import argon2 from "argon2";

import {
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
const OWNER_SETUP = {
  COMPANY_NAME: "Court Kings",
  OWNER_EMAIL: "owner@courtkings.test",
  OWNER_PASSWORD: "Court-Kings-Passw0rd",
  OWNER_FIRST_NAME: "",
  OWNER_LAST_NAME: "",
  BOX_ENROLL_KEY: KEY_A,
};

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
           (SELECT COUNT(*) FROM \`${name}\`.platform_admins) AS superAdmins`
      );
      return { companies: Number(row.companies), users: Number(row.users), superAdmins: Number(row.superAdmins) };
    };

    it("refuses an unusable OWNER_PASSWORD or BOX_ENROLL_KEY before creating anything", async () => {
      const name = newTestDatabaseName();
      extra.push(name);
      const cases = [
        [{ OWNER_PASSWORD: "short" }, /at least 8/],
        [{ OWNER_PASSWORD: "password123" }, /too common/],
        [{ BOX_ENROLL_KEY: "too-short" }, /BOX_ENROLL_KEY must be 32/],
        [{ BOX_ENROLL_KEY: `${"k".repeat(20)} ${"k".repeat(20)}` }, /can't contain spaces/],
      ];
      for (const [env, message] of cases) {
        const run = runScript("setup-database.js", { DB_DATABASE: name, ...OWNER_SETUP, ...env });
        assert.equal(run.ok, false, JSON.stringify(env));
        assert.match(run.output, message);
      }
      assert.equal(await exists(name), false);
    });

    it("without OWNER_EMAIL / OWNER_PASSWORD makes nothing and says what to set — no super admin either", async () => {
      const name = newTestDatabaseName();
      extra.push(name);
      const run = runScript("setup-database.js", {
        DB_DATABASE: name,
        OWNER_EMAIL: "",
        OWNER_PASSWORD: "",
        BOX_ENROLL_KEY: "",
        SUPERADMIN_EMAIL: "",
        SUPERADMIN_PASSWORD: "",
      });
      assert.equal(run.ok, true, run.output);
      assert.match(run.output, /Set OWNER_EMAIL and OWNER_PASSWORD/);
      assert.deepEqual(await counts(name), { companies: 0, users: 0, superAdmins: 0 });
    });

    it("makes the company, its Owner (no forced change, every permission) and the box enroll key", async () => {
      const name = newTestDatabaseName();
      extra.push(name);
      const run = runScript("setup-database.js", { DB_DATABASE: name, ...OWNER_SETUP });
      assert.equal(run.ok, true, run.output);
      assert.match(run.output, /Password: the value of OWNER_PASSWORD/);
      assert.ok(!run.output.includes(OWNER_SETUP.OWNER_PASSWORD), "the password is never printed");
      assert.ok(!run.output.includes(KEY_A), "the key is never printed");
      assert.deepEqual(await counts(name), { companies: 1, users: 1, superAdmins: 0 });

      const [[company]] = await server.query(
        `SELECT name, slug, status, enrollKeyHash FROM \`${name}\`.companies`
      );
      assert.equal(company.name, "Court Kings");
      assert.equal(company.slug, "default");
      assert.equal(company.status, "Active");
      assert.equal(company.enrollKeyHash, sha256(KEY_A));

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

      // Re-run: no second company; the Owner is kept as it is (a changed OWNER_PASSWORD
      // doesn't reset it); a changed BOX_ENROLL_KEY replaces the key
      const again = runScript("setup-database.js", {
        DB_DATABASE: name,
        ...OWNER_SETUP,
        OWNER_PASSWORD: "Another-Passw0rd-123",
        BOX_ENROLL_KEY: KEY_B,
      });
      assert.equal(again.ok, true, again.output);
      assert.match(again.output, /already exists — kept as it is \(Owner: owner@courtkings\.test\)/);
      assert.match(again.output, /Box enroll key set from BOX_ENROLL_KEY/);
      assert.deepEqual(await counts(name), { companies: 1, users: 1, superAdmins: 0 });
      const [[kept]] = await server.query(
        `SELECT c.password FROM \`${name}\`.credentials c WHERE c.email = ?`,
        [OWNER_SETUP.OWNER_EMAIL]
      );
      assert.ok(await argon2.verify(kept.password, OWNER_SETUP.OWNER_PASSWORD));
      const [[rekeyed]] = await server.query(`SELECT enrollKeyHash FROM \`${name}\`.companies`);
      assert.equal(rekeyed.enrollKeyHash, sha256(KEY_B));

      // Same key again: nothing to change
      const same = runScript("seed-standalone.js", { DB_DATABASE: name, ...OWNER_SETUP, BOX_ENROLL_KEY: KEY_B });
      assert.equal(same.ok, true, same.output);
      assert.match(same.output, /already matches BOX_ENROLL_KEY/);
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
        body: { enrollKey, venueId, name, agentVersion: "test" },
        headers: { "X-Forwarded-For": `198.18.1.${ipNo}` },
      });
    };
    const refused = (res) => {
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.match(res.body.message, /isn't accepted/);
    };
    /** db:data's last step, against this test's database. */
    const applyKey = (key) => {
      const run = runScript("seed-standalone.js", {
        DB_DATABASE: ctx.database,
        OWNER_EMAIL: "",
        OWNER_PASSWORD: "",
        BOX_ENROLL_KEY: key,
      });
      assert.equal(run.ok, true, run.output);
      return run;
    };

    before(async () => {
      ctx = await startTestApp({ env: { PAIR_MAX_FAILURES: "1000", RATE_LIMIT_PAIR_POINTS: "1000" } });
      const owner = await ctx.owner();
      home.venueId = (
        await ctx.api("POST", "/admin/venues", { token: owner.token, body: { name: "Home Courts" } })
      ).data.venueId;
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

    it("a box enrols with BOX_ENROLL_KEY into the company's venue, and nowhere else", async () => {
      refused(await enrol(KEY_A, home.venueId)); // no key yet
      applyKey(KEY_A);
      const box = await enrol(KEY_A, home.venueId, "Court Box");
      assert.equal(box.status, 201, JSON.stringify(box.body));
      refused(await enrol(KEY_A, other.venueId)); // another company's venue
    });

    it("a changed BOX_ENROLL_KEY stops the old one; enrolled boxes keep working", async () => {
      applyKey(KEY_A);
      const box = await enrol(KEY_A, home.venueId, "Before");
      assert.equal(box.status, 201);
      applyKey(KEY_B);
      refused(await enrol(KEY_A, home.venueId));
      assert.equal((await enrol(KEY_B, home.venueId, "After")).status, 201);
      const beat = await ctx.api("POST", "/device/heartbeat", {
        body: { cameras: [] },
        headers: { Authorization: `Device ${box.data.token}` },
      });
      assert.equal(beat.status, 200, JSON.stringify(beat.body));
    });

    it("refuses the key while the company is suspended", async () => {
      applyKey(KEY_A);
      await ctx.sql.query(`UPDATE companies SET status = 'Suspended' WHERE slug = 'default'`);
      try {
        refused(await enrol(KEY_A, home.venueId));
      } finally {
        await ctx.sql.query(`UPDATE companies SET status = 'Active' WHERE slug = 'default'`);
      }
      assert.equal((await enrol(KEY_A, home.venueId)).status, 201);
    });

    it("ctx.pairBox still enrols with the venue's company key", async () => {
      assert.equal((await ctx.pairBox(null, home.venueId, "Harness Box")).status, 201);
    });
  });
});
