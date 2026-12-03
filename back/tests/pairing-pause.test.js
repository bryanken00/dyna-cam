// BUG-043 — a client that keeps sending wrong pairing keys is paused; nobody else
// is, and box enrolment counts apart from device pairing. Its own file: the limits
// are read once at startup (pairing-limits.test.js has the per-minute ones).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

describe("pairing wrong-key pause", () => {
  let ctx;
  const tryKey = (ip, code) =>
    ctx.api("POST", "/pair/app", { body: { code }, headers: { "X-Forwarded-For": ip } });
  const tryEnroll = (ip) =>
    ctx.api("POST", "/pair/enroll", {
      body: { enrollKey: "x".repeat(40), venueId: "00000000-0000-0000-0000-000000000000" },
      headers: { "X-Forwarded-For": ip, "User-Agent": "DynaCamRecorder/1.0.0" },
    });

  describe("wrong-key pause (BUG-043)", () => {
    before(async () => {
      ctx = await startTestApp({
        env: {
          RATE_LIMIT_PAIR_POINTS: "100",
          RATE_LIMIT_PAIR_HOURLY_POINTS: "100",
          PAIR_CLIENT_MAX_FAILURES: "3",
          PAIR_MAX_FAILURES: "4",
        },
      });
    });
    after(() => ctx?.stop());

    it("pauses only the client that kept sending wrong keys", async () => {
      for (let i = 0; i < 3; i += 1) {
        assert.equal((await tryKey("198.51.100.7", "200000")).status, 400);
      }
      const paused = await tryKey("198.51.100.7", "200000");
      assert.equal(paused.status, 429);
      assert.match(paused.body.message, /Too many wrong keys from this network/);

      // Past the old global cap (4): other networks still get a normal answer
      for (const ip of ["198.51.100.21", "198.51.100.22", "198.51.100.23"]) {
        assert.equal((await tryKey(ip, "300000")).status, 400, ip);
      }
    });

    it("counts box enrolment apart from device pairing", async () => {
      // The client paused for /app above can still enrol a box...
      assert.equal((await tryEnroll("198.51.100.7")).status, 400);
      // ...and enrolment has its own pause
      for (let i = 0; i < 2; i += 1) {
        assert.equal((await tryEnroll("198.51.100.7")).status, 400);
      }
      assert.equal((await tryEnroll("198.51.100.7")).status, 429);
      assert.equal((await tryEnroll("198.51.100.30")).status, 400, "other networks enrol");
    });
  });
});
