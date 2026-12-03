// BUG-051 — the sign-in limit counts only failed calls: a successful one gives its point back to
// the same limiter that took it (it used to go to a second limiter, so in memory every success
// counted and staff were blocked after about ten sign-ins, page loads and refreshes).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { OWNER, startTestApp } from "./helpers/testApp.js";

describe("sign-in limit (BUG-051)", () => {
  let ctx;
  before(async () => {
    ctx = await startTestApp();
  });
  after(() => ctx?.stop());

  const remaining = (response) => Number(response.headers.get("RateLimit-Remaining"));

  it("successful calls don't use it up; failed sign-ins still do", async () => {
    const first = await ctx.api("GET", "/admin/auth/csrf-token");
    assert.equal(first.status, 200);
    const start = remaining(first);
    assert.ok(start > 0);

    // The header is read after this call's point is taken, before it's given back
    for (let i = 0; i < 4; i += 1) {
      const again = await ctx.api("GET", "/admin/auth/csrf-token");
      assert.equal(again.status, 200);
      assert.equal(remaining(again), start, `call ${i + 2}`);
    }
    const signedIn = await ctx.api("POST", "/admin/auth/login", { body: OWNER });
    assert.equal(signedIn.status, 200);
    assert.equal(remaining(signedIn), start);

    // A wrong password keeps its point
    const wrong = await ctx.api("POST", "/admin/auth/login", {
      body: { email: OWNER.email, password: "Not-The-Passw0rd" },
    });
    assert.equal(wrong.status, 401);
    assert.equal(remaining(wrong), start);
    const next = await ctx.api("GET", "/admin/auth/csrf-token");
    assert.equal(remaining(next), start - 1);
  });
});
