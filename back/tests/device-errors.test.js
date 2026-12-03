// CR-055 — a recorder box reports its own serious errors at POST /device/errors: only an
// enrolled, active box gets in, the reports are rate-limited per box, and what is logged
// is scrubbed. This file also runs the rate limits on the shared MySQL store
// (RATE_LIMIT_STORE=mysql, the `rate_limits` table) — what production uses.

import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { after, before, describe, it } from "node:test";

import winston from "winston";

import { startTestApp } from "./helpers/testApp.js";

describe("recorder box error reports (CR-055)", () => {
  let ctx;
  let admin;
  let logger;
  let capture;
  const lines = [];
  const boxes = {};

  const report = (token, body) =>
    ctx.api("POST", "/device/errors", {
      headers: token ? { Authorization: `Device ${token}` } : {},
      body,
    });

  before(async () => {
    ctx = await startTestApp({
      env: { RATE_LIMIT_STORE: "mysql", RATE_LIMIT_DEVICE_ERRORS_POINTS: "3" },
    });
    // As server/bin/www.js does once the pool is up, before any request
    const { initMySQLPool } = await ctx.importFromBack("server/src/utils/rateLimiterService.js");
    initMySQLPool(ctx.db);

    ({ logger } = await ctx.importFromBack("server/config/logger.js"));
    capture = new winston.transports.Stream({
      stream: new Writable({
        objectMode: true,
        write(info, _encoding, callback) {
          lines.push({ ...info });
          callback();
        },
      }),
    });
    logger.add(capture);

    admin = await ctx.createStaff("Admin", { access: "write" });
    const venue = await ctx.api("POST", "/admin/venues", {
      token: admin.token,
      body: { name: "Box Errors Club" },
    });
    assert.equal(venue.status, 201, JSON.stringify(venue.body));
    boxes.venueId = venue.data.venueId;
    for (const name of ["Box A", "Box B", "Box C"]) {
      const paired = await ctx.pairBox(admin.token, boxes.venueId, name);
      assert.equal(paired.status, 201, JSON.stringify(paired));
      boxes[name] = paired.data;
    }
  });
  after(async () => {
    if (capture) logger.remove(capture);
    await ctx?.stop();
  });

  it("takes a report from an enrolled box and logs it scrubbed, with its venue and company", async () => {
    const res = await report(boxes["Box A"].token, {
      scope: "recorder",
      message:
        "court 1 camera 1 down: rtsp://admin:S3cret@10.0.0.5:554/stream1 — see https://api.test/api/v1/public/bookings/q2Xr9_Lm-4TzA7bWc8NdE1fG",
      count: 4,
      agentVersion: "1.2.3",
    });
    assert.equal(res.status, 202, JSON.stringify(res.body));

    const line = lines.find((l) => l.message === "Recorder box error");
    assert.ok(line, "logged");
    assert.equal(line.deviceId, boxes["Box A"].deviceId);
    assert.equal(line.venueId, boxes.venueId);
    assert.ok(line.companyId);
    assert.equal(line.scope, "recorder");
    assert.equal(line.count, 4);
    assert.ok(!line.boxMessage.includes("S3cret"), line.boxMessage);
    assert.ok(!line.boxMessage.includes("q2Xr9_Lm-4TzA7bWc8NdE1fG"), line.boxMessage);
  });

  it("refuses a request without a box token, with a wrong one, or from a revoked box", async () => {
    const body = { scope: "jobs", message: "something broke" };
    assert.equal((await report(null, body)).status, 401);
    assert.equal((await report("dcb_not-a-real-token-at-all-0000000000", body)).status, 401);

    await ctx.sql.query(`UPDATE devices SET status = 'Revoked' WHERE deviceId = ?`, [
      boxes["Box C"].deviceId,
    ]);
    assert.equal((await report(boxes["Box C"].token, body)).status, 401);

    // None of those, nor a body that isn't a report, was logged as a box error
    const bad = await report(boxes["Box B"].token, { scope: "has spaces", message: "" });
    assert.equal(bad.status, 400);
    assert.equal(lines.filter((l) => l.message === "Recorder box error").length, 1);
  });

  it("is rate-limited per box (counted in MySQL, shared by every API process)", async () => {
    // Box A sent 1 above; 3 an hour here
    const body = { scope: "videos", message: "disk critical" };
    assert.equal((await report(boxes["Box A"].token, body)).status, 202);
    assert.equal((await report(boxes["Box A"].token, body)).status, 202);
    const limited = await report(boxes["Box A"].token, body);
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, "RATE_LIMIT_EXCEEDED");

    // Another box has its own count
    assert.equal((await report(boxes["Box B"].token, body)).status, 202);

    const [[{ counted }]] = await ctx.sql.query(
      `SELECT COUNT(*) AS counted FROM rate_limits WHERE \`key\` LIKE ?`,
      [`%device-errors:${boxes["Box A"].deviceId}`]
    );
    assert.equal(Number(counted), 1);
  });
});
