// PLAN-011 — the standalone Windows install serves the built website (front/dist) from the
// API's own port when WEB_DIST is set: assets as files, the React app's routes as
// index.html, and the API exactly as before. (Without WEB_DIST: web-dist-off.test.js.)

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

const WEB = fs.mkdtempSync(path.join(os.tmpdir(), "web-dist-"));
fs.mkdirSync(path.join(WEB, "assets"));
fs.writeFileSync(path.join(WEB, "index.html"), "<!doctype html><title>DGSports</title><div id=root></div>");
fs.writeFileSync(path.join(WEB, "assets", "index-abc123.js"), "console.log('app');");
fs.writeFileSync(path.join(WEB, "favicon.svg"), "<svg/>");

describe("the website from WEB_DIST (PLAN-011)", () => {
  let ctx;

  before(async () => {
    ctx = await startTestApp({ env: { WEB_DIST: WEB } });
  });
  after(async () => {
    await ctx?.stop();
    fs.rmSync(WEB, { recursive: true, force: true });
  });

  it("answers the React app's routes with index.html, never cached", async () => {
    for (const url of ["/", "/admin", "/admin/dyna-cam/sessions", "/court/AbC-dEf_123456789012", "/session/xyz"]) {
      const res = await ctx.get(url);
      assert.equal(res.status, 200, url);
      assert.match(res.headers.get("content-type"), /text\/html/, url);
      assert.equal(res.headers.get("cache-control"), "no-cache", url);
      assert.match(await res.text(), /<div id=root>/, url);
    }
  });

  it("serves files: hashed assets cached long, others not", async () => {
    const asset = await ctx.get("/assets/index-abc123.js");
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get("cache-control"), /max-age=31536000/);
    assert.match(await asset.text(), /console\.log/);
    const icon = await ctx.get("/favicon.svg");
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get("cache-control"), "no-cache");
  });

  it("leaves the API and its 404s alone; a missing file is a 404, not the app", async () => {
    const missing = await ctx.get("/api/v1/nope");
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get("content-type"), /json/);
    // A player route of the API is still the API (a court QR code that doesn't exist)
    assert.equal((await ctx.api("GET", "/public/courts/AbCdEfGhIjKlMnOp")).status, 404);
    assert.equal((await ctx.get("/assets/gone-999.js")).status, 404);
    assert.notEqual((await ctx.get("/public/uploads/x.png")).status, 200, "uploads still need a signed link");
    const health = await ctx.get("/health");
    assert.match(health.headers.get("content-type"), /json/);
  });
});
