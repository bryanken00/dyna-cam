// PLAN-011 — without WEB_DIST (development, every other test) the API serves no website.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

describe("no WEB_DIST (PLAN-011)", () => {
  let ctx;
  before(async () => {
    ctx = await startTestApp({ env: { WEB_DIST: "" } });
  });
  after(() => ctx?.stop());

  it("serves no website: an app route is the API's JSON 404", async () => {
    const res = await ctx.get("/admin");
    assert.equal(res.status, 404);
    assert.match(res.headers.get("content-type"), /json/);
  });
});
