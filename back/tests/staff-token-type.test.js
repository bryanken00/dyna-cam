import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { STAFF_PASSWORD, startTestApp } from "./helpers/testApp.js";

// BUG-011: a staff refresh token is signed with the same key, issuer and audience as
// an access token. It must not open Admin routes, and signing out must end it.
describe("staff token type (BUG-011)", () => {
  let ctx;
  let staff;

  before(async () => {
    ctx = await startTestApp();
    staff = await ctx.createStaff("Token", { access: "read" });
  });

  after(() => ctx?.stop());

  it("refuses a refresh token sent as a Bearer token", async () => {
    const session = await ctx.login(staff.email, STAFF_PASSWORD);
    const asAccess = await ctx.api("GET", "/admin/users", { token: session.refreshToken });
    assert.equal(asAccess.status, 401);
    const upload = await ctx.api("DELETE", "/upload/file", {
      token: session.refreshToken,
      body: { path: "/public/uploads/admin/images/nothing.png" },
    });
    assert.equal(upload.status, 401);
  });

  it("still accepts the access token", async () => {
    const session = await ctx.login(staff.email, STAFF_PASSWORD);
    const response = await ctx.api("GET", "/admin/users", { token: session.token });
    assert.equal(response.status, 200);
  });

  it("ends the refresh token on sign-out", async () => {
    const session = await ctx.login(staff.email, STAFF_PASSWORD);
    const logout = await ctx.api("POST", "/admin/auth/logout", {
      token: session.token,
      cookies: ctx.refreshCookie(session.refreshToken),
    });
    assert.equal(logout.status, 200);
    const refresh = await ctx.api("POST", "/admin/auth/refresh", {
      cookies: ctx.refreshCookie(session.refreshToken),
    });
    assert.equal(refresh.status, 401);
  });
});
