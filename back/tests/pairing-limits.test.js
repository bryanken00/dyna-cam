// PLAN-002 / BUG-043 — guessing a 6-digit pairing key is limited per client: a few
// tries per minute, and a pause for a client after too many wrong keys. Nobody can
// pause pairing for everyone, and box enrolment counts apart from device pairing.
// Its own file: the limits are read once at startup. The API trusts one proxy
// hop, so X-Forwarded-For stands in for different players' networks.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

describe("pairing limits", () => {
  let ctx;
  const tryKey = (ip, code) =>
    ctx.api("POST", "/pair/app", { body: { code }, headers: { "X-Forwarded-For": ip } });

  describe("per minute", () => {
    before(async () => {
      ctx = await startTestApp({
        env: { RATE_LIMIT_PAIR_POINTS: "5", RATE_LIMIT_PAIR_HOURLY_POINTS: "20" },
      });
    });
    after(() => ctx?.stop());

    it("limits tries per IP per minute", async () => {
      const statuses = [];
      for (let i = 0; i < 6; i += 1) {
        statuses.push((await tryKey("203.0.113.10", String(100000 + i))).status);
      }
      assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
    });

    it("counts one IPv6 /64 as one client", async () => {
      const statuses = [];
      for (let i = 0; i < 6; i += 1) {
        // a new address in the same /64 every time
        statuses.push((await tryKey(`2001:db8:aa:bb::${(i + 1).toString(16)}`, "123456")).status);
      }
      assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
      assert.equal((await tryKey("2001:db8:aa:cc::1", "123456")).status, 400, "another /64");
    });
  });
});
