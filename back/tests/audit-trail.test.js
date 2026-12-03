// Audit trail coverage (review finding F7): Admin-portal writes, sign-in events,
// and uploads are recorded, and the row exists by the time the response arrives.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { OWNER_PASSWORD, PNG, STAFF_PASSWORD, startTestApp } from "./helpers/testApp.js";

describe("audit trail", () => {
  let ctx;
  let owner;
  let staff;

  // Rows for one account, newest first. No waiting: the row must already be there.
  const rowsOf = async (accountId, where = "1 = 1", params = []) => {
    const [rows] = await ctx.sql.query(
      `SELECT action, module, description, metadata, ipAddress
       FROM audit_trail WHERE accountId = ? AND ${where} ORDER BY id DESC`,
      [accountId, ...params]
    );
    return rows;
  };
  const latest = async (accountId, action) => (await rowsOf(accountId, "action = ?", [action]))[0];
  const signIn = (account, password) =>
    ctx.api("POST", "/admin/auth/login", { body: { email: account.email, password } });

  before(async () => {
    ctx = await startTestApp();
    owner = await ctx.owner();
    staff = await ctx.createStaff("Sam");
  });

  after(() => ctx?.stop());

  describe("Admin portal writes", () => {
    it("records what the Owner does", async () => {
      const modules = (await rowsOf(owner.accountId)).map((row) => row.module);
      assert.ok(modules.includes("roles") && modules.includes("users"));

      const [created] = await rowsOf(owner.accountId, "module = 'users'");
      assert.equal(created.action, "CREATE");
    });

    it("never stores a password in the metadata", async () => {
      const rows = await rowsOf(owner.accountId, "module = 'users'");
      for (const row of rows) {
        assert.doesNotMatch(JSON.stringify(row.metadata), /passw/i);
      }
      assert.equal(rows[0].metadata.body.email, staff.email);
    });

    it("never stores a camera password or stream key (BUG-001)", async () => {
      const call = (method, url, body) => ctx.api(method, url, { token: owner.token, body });
      const { venueId } = (await call("POST", "/admin/venues", { name: "Audit Courts" })).data;
      const court = await call("POST", "/admin/courts", {
        venueId,
        name: "Court A",
        cameraRtspUrl: "rtsp://cam-user:Cam%40Secret1@192.168.1.50:554/stream1",
      });
      assert.equal(court.status, 201, JSON.stringify(court.body));
      const update = await call("PUT", `/admin/courts/${court.data.courtId}`, {
        name: "Court A",
        streamEnabled: true,
        streamRtmpUrl: "rtmps://live-api-s.facebook.com:443/rtmp/FB-123-0-SuperSecretKey99",
      });
      assert.equal(update.status, 200, JSON.stringify(update.body));

      const rows = await rowsOf(owner.accountId, "module = 'courts'");
      assert.ok(rows.length >= 2, "the changes are still recorded");
      const stored = JSON.stringify(rows.map((row) => row.metadata));
      assert.doesNotMatch(stored, /Cam%40Secret1|cam-user|SuperSecretKey99/);
      assert.match(stored, /rtsp:\/\/192\.168\.1\.50:554\/stream1/, "the masked address stays");
    });

    it("records an update and a delete, naming the record", async () => {
      const { roleId } = (
        await ctx.api("POST", "/admin/roles", { token: owner.token, body: { roleName: "Temp" } })
      ).data;
      await ctx.api("PUT", `/admin/roles/${roleId}`, {
        token: owner.token,
        body: { roleName: "Temp 2", status: "Active" },
      });
      await ctx.api("DELETE", `/admin/roles/${roleId}`, { token: owner.token });

      const rows = await rowsOf(owner.accountId, "description LIKE ?", [`%${roleId}%`]);
      assert.deepEqual(rows.map((row) => row.action).sort(), ["DELETE", "UPDATE"]);
    });
  });

  describe("sign-in events", () => {
    it("records a sign-in", async () => {
      assert.equal((await signIn(owner, OWNER_PASSWORD)).status, 200);
      const row = await latest(owner.accountId, "LOGIN");
      assert.equal(row.module, "auth");
      assert.ok(row.ipAddress);
    });

    it("records each wrong password (CR-056: a try that came too early isn't one)", async () => {
      for (let attempt = 1; attempt <= 4; attempt++) await signIn(staff, "wrong-password");
      // The wait after the 4th is a second: held longer, so the 5th always comes too early
      await ctx.sql.query(
        `UPDATE credentials SET lockedUntil = DATE_ADD(lockedUntil, INTERVAL 60 SECOND) WHERE accountId = ?`,
        [staff.accountId]
      );
      assert.equal((await signIn(staff, "wrong-password")).status, 429);
      await ctx.sql.query(
        `UPDATE credentials SET lockedUntil = NULL, failedLoginAttempts = 0 WHERE accountId = ?`,
        [staff.accountId]
      );
      const rows = await rowsOf(staff.accountId, "action IN ('LOGIN_FAILED', 'ACCOUNT_LOCKED')");
      assert.equal(rows.filter((row) => row.action === "LOGIN_FAILED").length, 4);
      assert.equal(rows.filter((row) => row.action === "ACCOUNT_LOCKED").length, 0);
      await ctx.sql.query(
        `UPDATE credentials SET lockedUntil = NULL, failedLoginAttempts = 0 WHERE accountId = ?`,
        [staff.accountId]
      );
    });

    it("records sign-out, profile update, and password change", async () => {
      const session = (await signIn(owner, OWNER_PASSWORD)).data;

      await ctx.api("PUT", "/admin/auth/me", {
        token: session.token,
        body: { firstName: "System", lastName: "Owner" },
      });
      assert.ok(await latest(owner.accountId, "PROFILE_UPDATE"));

      const change = await ctx.api("PUT", "/admin/auth/me/password", {
        token: session.token,
        body: { currentPassword: OWNER_PASSWORD, newPassword: "Another-Passw0rd-5" },
      });
      assert.equal(change.status, 200);
      assert.ok(await latest(owner.accountId, "PASSWORD_CHANGE"));

      await ctx.api("POST", "/admin/auth/logout", {
        cookies: ctx.refreshCookie(ctx.refreshCookieOf(change)),
      });
      assert.ok(await latest(owner.accountId, "LOGOUT"));
      owner.token = (await signIn(owner, "Another-Passw0rd-5")).data.token;
    });

    it("records a reused refresh token", async () => {
      const refreshToken = ctx.refreshCookieOf(await signIn(staff, STAFF_PASSWORD));
      const refresh = () =>
        ctx.api("POST", "/admin/auth/refresh", { cookies: ctx.refreshCookie(refreshToken) });
      assert.equal((await refresh()).status, 200);
      assert.equal((await refresh()).status, 401, "second use of the same token");
      assert.ok(await latest(staff.accountId, "TOKEN_REUSE"));
    });
  });

  describe("uploads", () => {
    it("records an upload and a delete", async () => {
      const upload = await ctx.api("POST", "/upload/image", {
        token: owner.token,
        form: [["file", PNG, "image/png", "picture.png"]],
      });
      assert.equal(upload.status, 200);
      await ctx.api("DELETE", "/upload/file", {
        token: owner.token,
        body: { path: upload.data.path },
      });

      const rows = await rowsOf(owner.accountId, "module = 'upload'");
      assert.deepEqual(rows.map((row) => row.action).sort(), ["CREATE", "DELETE"]);
    });
  });

  describe("the Audit Trail page", () => {
    it("shows every account's events", async () => {
      const response = await ctx.api("GET", "/admin/audit-trail?pageSize=100", {
        token: owner.token,
      });
      assert.equal(response.status, 200);
      const logs = response.data.logs;

      assert.ok(logs.some((log) => log.action === "LOGIN" && log.accountId === owner.accountId));
      assert.ok(logs.some((log) => log.accountId === staff.accountId));
    });

    it("filters by account", async () => {
      const response = await ctx.api(
        "GET",
        `/admin/audit-trail?pageSize=100&accountId=${staff.accountId}`,
        { token: owner.token }
      );
      assert.equal(response.status, 200);
      assert.ok(response.data.logs.length > 0);
      assert.ok(response.data.logs.every((log) => log.accountId === staff.accountId));
    });
  });
});
