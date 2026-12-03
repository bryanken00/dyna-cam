// CR-055 — error alerts go to Discord scrubbed (no link tokens, emails, camera passwords
// or stream keys), and a burst of the same error sends one alert, not hundreds.

import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

import { loadTestEnv } from "./helpers/testApp.js";

loadTestEnv();

describe("error alerts (CR-055)", () => {
  let scrubText;
  let errorKind;
  let createErrorAlerts;
  before(async () => {
    ({ scrubText, errorKind, createErrorAlerts } =
      await import("../server/src/utils/errorAlerts.js"));
    const { logger } = await import("../server/config/logger.js");
    for (const transport of logger.transports) transport.silent = true; // no back/logs writes
  });

  const TOKEN = "q2Xr9_Lm-4TzA7bWc8NdE1fG";

  it("scrubs links, tokens, emails, camera passwords and stream keys out of the text", () => {
    const text = scrubText(
      [
        `GET https://api.dgsports.test/api/v1/public/bookings/${TOKEN}/cancel?code=abc failed`,
        `player link https://app.dgsports.test/booking/${TOKEN}`,
        "for ana.reyes@example.test",
        "camera rtsp://admin:S3cret!@10.0.0.5:554/stream1 down",
        "stream rtmp://a.rtmp.youtube.com/live2/abcd-efgh-ijkl-mnop-qrst refused",
        "Authorization: Device dcb_0123456789abcdefABCDEF",
        `token ${TOKEN} and session 3f2c1d9e-1111-4a4a-9b9b-0123456789ab`,
      ].join("\n")
    );
    assert.ok(!text.includes(TOKEN), text);
    assert.ok(!text.includes("code=abc"), text);
    assert.ok(!text.includes("ana.reyes"), text);
    assert.ok(!text.includes("S3cret"), text);
    assert.ok(!text.includes("abcd-efgh-ijkl-mnop-qrst"), text);
    assert.ok(!text.includes("dcb_0123456789"), text);
    assert.match(text, /https:\/\/api\.dgsports\.test\/api\/v1\/public\/bookings\/:token\/cancel/);
    assert.match(text, /https:\/\/app\.dgsports\.test\/…/);
    assert.match(text, /\[email\]/);
    // Business IDs stay: they're what a reader needs
    assert.match(text, /3f2c1d9e-1111-4a4a-9b9b-0123456789ab/);
  });

  it("the same error with other numbers or IDs is one kind", () => {
    assert.equal(
      errorKind("api", 500, "Lock wait timeout on booking 3f2c1d9e-1111-4a4a-9b9b-0123456789ab"),
      errorKind("api", 500, "Lock wait timeout on booking 99999999-2222-4b4b-8c8c-ba9876543210")
    );
    assert.notEqual(errorKind("api", 500, "a"), errorKind("api", 500, "b"));
  });

  it("a burst of one error sends one alert; the next one after the window counts the rest", async () => {
    const sent = [];
    let clock = 1_000_000;
    const alerts = createErrorAlerts({
      discord: (message) => {
        sent.push(message);
        return Promise.resolve({ sent: true });
      },
      now: () => clock,
      windowMs: 10 * 60_000,
      maxPerWindow: 20,
    });

    const results = [];
    for (let i = 0; i < 200; i += 1) {
      results.push(
        await alerts.alert({
          kind: "api | 500 | boom",
          title: "API error 500",
          message: `boom for player ${TOKEN}`,
          fields: { requestId: `req-${i}` },
        })
      );
    }
    assert.equal(sent.length, 1);
    assert.equal(results.filter((r) => r.sent).length, 1);
    assert.equal(results.filter((r) => r.reason === "throttled").length, 199);
    const [first] = sent;
    assert.match(first.embeds[0].title, /API error 500/);
    assert.ok(!first.embeds[0].description.includes(TOKEN));
    assert.match(first.embeds[0].description, /req-0/);

    // A different error still gets through
    await alerts.alert({ kind: "job | x", title: "Background job failed: x", message: "x" });
    assert.equal(sent.length, 2);

    // After the window: one more, saying how many were held back
    clock += 10 * 60_000;
    await alerts.alert({ kind: "api | 500 | boom", title: "API error 500", message: "boom" });
    assert.equal(sent.length, 3);
    assert.match(sent[2].embeds[0].description, /199 more like this/);
  });

  it("many different errors at once stop at the cap; a Discord failure never throws", async () => {
    let sent = 0;
    const alerts = createErrorAlerts({
      discord: () => {
        sent += 1;
        return Promise.resolve({ sent: true });
      },
      windowMs: 60_000,
      maxPerWindow: 3,
    });
    for (let i = 0; i < 10; i += 1) {
      await alerts.alert({ kind: `kind-${i}`, title: "t", message: "m" });
    }
    assert.equal(sent, 3);

    const broken = createErrorAlerts({
      discord: () => {
        return Promise.reject(new Error("Discord is down"));
      },
    });
    const result = await broken.alert({ kind: "k", title: "t", message: "m" });
    assert.equal(result.sent, false);
  });
});
