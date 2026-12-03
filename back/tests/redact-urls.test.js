// BUG-046 — link tokens never reach the logs: URLs lose their query and, on link
// routes, every token segment; secret-looking fields (…key, verifier) are dropped.

import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

import { loadTestEnv } from "./helpers/testApp.js";

loadTestEnv();

describe("scrubUrl (BUG-046)", () => {
  let scrubUrl;
  before(async () => {
    ({ scrubUrl } = await import("../server/src/utils/redact.js"));
  });

  const TOKEN = "q2Xr9_Lm-4TzA7bWc8NdE1fG";

  it("replaces the token on every link route, keeping the route's own words", () => {
    const cases = [
      [`/api/v1/public/bookings/${TOKEN}/cancel`, "/api/v1/public/bookings/:token/cancel"],
      [
        `/api/v1/public/bookings/${TOKEN}/move-options`,
        "/api/v1/public/bookings/:token/move-options",
      ],
      [`/api/v1/public/book/${TOKEN}/availability`, "/api/v1/public/book/:token/availability"],
      [`/api/v1/public/sessions/${TOKEN}/captures`, "/api/v1/public/sessions/:token/captures"],
      [`/api/v1/public/clips/${TOKEN}`, "/api/v1/public/clips/:token"],
      [`/api/v1/public/courts/${TOKEN}`, "/api/v1/public/courts/:token"],
      [`/api/v1/public/board/${TOKEN}`, "/api/v1/public/board/:token"],
      [`/api/v1/public/open-play/${TOKEN}`, "/api/v1/public/open-play/:token"],
      ["/api/v1/public/stream-setup/K7QM2P", "/api/v1/public/stream-setup/:token"],
      ["/api/v1/public/games/K7QM2P", "/api/v1/public/games/:token"],
      [
        `/api/v1/player/tournaments/invites/${TOKEN}/join`,
        "/api/v1/player/tournaments/invites/:token/join",
      ],
      [`/api/v1/player/play/hosted/${TOKEN}/cancel`, "/api/v1/player/play/hosted/:token/cancel"],
      [`/api/v1/webhooks/xendit/${TOKEN}`, "/api/v1/webhooks/xendit/:token"],
      // a token that happens to be all lower-case letters is still long
      ["/api/v1/public/bookings/abcdefghijklmnopqrstuvwxyz", "/api/v1/public/bookings/:token"],
    ];
    for (const [url, expected] of cases) assert.equal(scrubUrl(url), expected, url);
  });

  it("drops every query string — Google's code and state, upload signatures", () => {
    assert.equal(
      scrubUrl("/api/v1/auth/google/callback?code=4/0Ab-secret&state=enc.state"),
      "/api/v1/auth/google/callback"
    );
    assert.equal(
      scrubUrl("/api/v1/oauth/google/callback?code=x&state=y"),
      "/api/v1/oauth/google/callback"
    );
    assert.equal(
      scrubUrl("/public/uploads/admin/a.jpg?exp=1&sig=deadbeef"),
      "/public/uploads/admin/a.jpg"
    );
  });

  it("keeps business IDs on staff and box routes", () => {
    const id = "6f1c7a52-8f1e-11ef-9b5c-0242ac120002";
    assert.equal(scrubUrl(`/api/v1/admin/sessions/${id}?page=2`), `/api/v1/admin/sessions/${id}`);
    assert.equal(
      scrubUrl(`/api/v1/device/game-videos/${id}/drive-session`),
      `/api/v1/device/game-videos/${id}/drive-session`
    );
    assert.equal(scrubUrl("/api/v1/public/venues"), "/api/v1/public/venues");
    assert.equal(scrubUrl(undefined), "");
  });
});

describe("redactSecrets (BUG-046)", () => {
  let redactSecrets;
  before(async () => {
    ({ redactSecrets } = await import("../server/src/utils/redact.js"));
  });

  it("drops …key and verifier fields as well as the old ones", () => {
    const out = redactSecrets({
      enrollKey: "x".repeat(40),
      webhookKey: "wk",
      secretKey: "xnd_secret",
      verifier: "pkce",
      codeVerifier: "pkce",
      password: "pw",
      name: "Box 1",
      nested: { liveKey: "lk", venueId: "v1" },
    });
    assert.deepEqual(out, { name: "Box 1", nested: { venueId: "v1" } });
  });
});
