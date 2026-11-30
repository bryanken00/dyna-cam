import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

// BUG-014: saving your own profile without a phone field must not wipe the phone;
// GET /auth/me gives the phone and role so Account Settings opens with them.
describe("own profile keeps the phone (BUG-014)", () => {
  let ctx;
  let staff;
  const phoneOf = async () =>
    (await ctx.sql.query(`SELECT phone FROM users WHERE accountId = ?`, [staff.accountId]))[0][0].phone;

  before(async () => {
    ctx = await startTestApp();
    staff = await ctx.createStaff("Phoebe");
    await ctx.sql.query(`UPDATE users SET phone = '0912 3456 789' WHERE accountId = ?`, [staff.accountId]);
  });

  after(() => ctx?.stop());

  it("returns the phone and role from GET /auth/me", async () => {
    const me = await ctx.api("GET", "/admin/auth/me", { token: staff.token });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.phone, "0912 3456 789");
    assert.equal(me.data.user.roleName, "Phoebe staff");
    assert.ok(me.data.user.companyName);
  });

  it("keeps the phone when the save doesn't send one", async () => {
    const res = await ctx.api("PUT", "/admin/auth/me", {
      token: staff.token,
      body: { firstName: "Phoebe", lastName: "Renamed" },
    });
    assert.equal(res.status, 200);
    assert.equal(await phoneOf(), "0912 3456 789");
    assert.equal(res.data.user.phone, "0912 3456 789");
  });

  it("changes the phone when one is sent, and clears it when sent empty", async () => {
    await ctx.api("PUT", "/admin/auth/me", {
      token: staff.token,
      body: { firstName: "Phoebe", lastName: "Staff", phone: "09171234567" },
    });
    assert.equal(await phoneOf(), "0917 1234 567");
    await ctx.api("PUT", "/admin/auth/me", {
      token: staff.token,
      body: { firstName: "Phoebe", lastName: "Staff", phone: "" },
    });
    assert.equal(await phoneOf(), null);
  });
});
