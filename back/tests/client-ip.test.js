// BUG-043 — rate limits count the real client: `trust proxy` only for a proxy we
// have, IPv6 grouped by /64, no raw forwarding headers; and guessing the current
// password on a password change is limited and locks the account like sign-in.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { loadTestEnv, STAFF_PASSWORD, startTestApp } from "./helpers/testApp.js";

loadTestEnv();

describe("client key (BUG-043)", () => {
  let ipKey;
  let getClientKey;
  before(async () => {
    ({ ipKey, getClientKey } = await import("../server/src/utils/rateLimiterService.js"));
  });

  it("groups IPv6 addresses by /64", () => {
    assert.equal(ipKey("2001:db8:aa:bb::1"), "2001:db8:aa:bb::/64");
    assert.equal(ipKey("2001:0db8:00aa:00bb:1234:5678:9abc:def0"), "2001:db8:aa:bb::/64");
    assert.equal(ipKey("2001:db8:aa:bb:ffff::"), ipKey("2001:db8:aa:bb::2"));
    assert.notEqual(ipKey("2001:db8:aa:bb::1"), ipKey("2001:db8:aa:bc::1"));
    assert.equal(ipKey("2001:db8::1"), "2001:db8:0:0::/64");
    assert.equal(ipKey("::1"), "0:0:0:0::/64");
    assert.equal(ipKey("fe80::1%eth0"), "fe80:0:0:0::/64");
    assert.equal(ipKey("64:ff9b::192.0.2.33"), "64:ff9b:0:0::/64");
  });

  it("keeps IPv4 as it is, also when written as IPv6", () => {
    assert.equal(ipKey("203.0.113.5"), "203.0.113.5");
    assert.equal(ipKey("::ffff:203.0.113.5"), "203.0.113.5");
    assert.equal(ipKey(""), "unknown");
  });

  it("never reads the forwarding headers itself", () => {
    const req = {
      ip: "198.51.100.1",
      headers: { "x-forwarded-for": "1.2.3.4", "x-real-ip": "5.6.7.8" },
    };
    assert.equal(getClientKey(req), "198.51.100.1");
    assert.equal(
      getClientKey({
        headers: { "x-forwarded-for": "1.2.3.4" },
        socket: { remoteAddress: "10.0.0.9" },
      }),
      "10.0.0.9"
    );
  });
});

describe("trust proxy setting (BUG-043)", () => {
  let trustProxySetting;
  before(async () => {
    ({ trustProxySetting } = await import("../server/src/utils/trustProxy.js"));
  });

  it("trusts nothing when the API serves HTTPS itself", () => {
    assert.equal(trustProxySetting({ certPath: "/etc/ssl/api" }), false);
  });

  it("keeps one hop behind a proxy unless told otherwise", () => {
    assert.equal(trustProxySetting({}), 1);
    assert.deepEqual(trustProxySetting({ TRUST_PROXY: "loopback" }), ["loopback"]);
    assert.deepEqual(trustProxySetting({ TRUST_PROXY: "loopback, 10.0.0.0/8" }), [
      "loopback",
      "10.0.0.0/8",
    ]);
    assert.equal(trustProxySetting({ TRUST_PROXY: "2" }), 2);
    assert.equal(trustProxySetting({ TRUST_PROXY: "false", certPath: "" }), false);
    assert.equal(trustProxySetting({ TRUST_PROXY: "0" }), false);
    assert.equal(trustProxySetting({ TRUST_PROXY: "true" }), 1, "never trust everyone");
    assert.equal(trustProxySetting({ TRUST_PROXY: "loopback", certPath: "/x" }).length, 1);
  });
});

describe("password change guesses (BUG-043)", () => {
  let ctx;
  let staff;

  before(async () => {
    ctx = await startTestApp({ env: { LOGIN_FREE_ATTEMPTS: "2" } });
    staff = await ctx.createStaff("Guesser");
  });
  after(() => ctx?.stop());

  const change = (currentPassword) =>
    ctx.api("PUT", "/admin/auth/me/password", {
      token: staff.token,
      body: { currentPassword, newPassword: "Brand-New-Passw0rd-7" },
    });

  it("counts wrong current passwords and slows them down like sign-in (CR-056)", async () => {
    assert.equal((await change("wrong-guess-1")).status, 401);
    assert.equal((await change("wrong-guess-2")).status, 401);
    assert.equal((await change("wrong-guess-3")).status, 401);
    // The wait after the 3rd is a second: held longer, so the next try always comes too early
    await ctx.sql.query(
      `UPDATE credentials SET lockedUntil = DATE_ADD(lockedUntil, INTERVAL 60 SECOND) WHERE accountId = ?`,
      [staff.accountId]
    );
    const tooSoon = await change("wrong-guess-4");
    assert.equal(tooSoon.status, 429);
    assert.equal(tooSoon.body.code, "LOGIN_SLOW_DOWN");
    assert.ok(Number(tooSoon.headers.get("retry-after")) >= 1);

    // The same wait counts here and at sign-in
    const [[row]] = await ctx.sql.query(
      `SELECT password, lockedUntil FROM credentials WHERE accountId = ?`,
      [staff.accountId]
    );
    assert.ok(row.lockedUntil, "the next try waits");
    const signIn = await ctx.api("POST", "/admin/auth/login", {
      body: { email: staff.email, password: "wrong-again" },
    });
    assert.equal(signIn.status, 429);

    const [[audit]] = await ctx.sql.query(
      `SELECT COUNT(*) AS n FROM audit_trail WHERE action = 'PASSWORD_CHANGE_FAILED'`
    );
    assert.equal(audit.n, 3);
  });

  it("works again once the wait is over", async () => {
    await ctx.sql.query(`UPDATE credentials SET lockedUntil = NULL WHERE accountId = ?`, [
      staff.accountId,
    ]);
    const ok = await ctx.api("PUT", "/admin/auth/me/password", {
      token: staff.token,
      body: { currentPassword: STAFF_PASSWORD, newPassword: "Brand-New-Passw0rd-7" },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });
});
