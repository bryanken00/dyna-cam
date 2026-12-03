// CR-015 — a game's videos open only after it is paid at the front desk.
// Every new game gets a code and starts Unpaid: the courtside device shows the
// code (no download link), the player's page shows nothing to play. Staff
// record the payment from the game in Sessions (they type the amount); the
// device gets its link and the page opens. A refund locks it again. After the
// device unpairs, Find a game (/public/games/:payCode) gave the link once paid —
// BUG-044 retired it (410) and migration 059 clears codes that gate nothing.

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

describe("game payments", () => {
  let ctx;
  let admin;
  let courtCount = 0;
  let venueId;

  const call = (method, url, body, who = admin) => ctx.api(method, url, { token: who.token, body });
  const asApp = (token) => (method, url, body) =>
    ctx.api(method, url, { body, headers: { Authorization: `App ${token}` } });

  /** A new open game on a fresh court; returns its create response data. */
  const newGame = async () => {
    courtCount += 1;
    const court = await call("POST", "/admin/courts", {
      venueId,
      name: `Court ${courtCount}`,
      cameraRtspUrl: "rtsp://u:p@10.0.0.9:554/stream1",
    });
    assert.equal(court.status, 201, JSON.stringify(court.body));
    const res = await call("POST", "/admin/sessions", { courtId: court.data.courtId });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    // CR-039: New game is always free; this test is about an unpaid game (one made before)
    res.data.payCode = await ctx.makeUnpaid(res.data.sessionId);
    return res.data;
  };

  const pairTo = async (sessionId) => {
    const key = await call("POST", `/admin/sessions/${sessionId}/pairing-codes`, {
      name: "Court tablet",
    });
    assert.equal(key.status, 201, JSON.stringify(key.body));
    const res = await ctx.api("POST", "/pair/app", {
      body: { code: key.data.code, platform: "android", appVersion: "1.0.0" },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return { app: asApp(res.data.token), session: res.data.session };
  };

  const page = async (shareUrl) =>
    (await ctx.api("GET", `/public/sessions/${shareUrl.split("/").pop()}`)).data.session;
  // CR-046: the removed Record payment route (it must stay gone)
  const pay = (sessionId, amount) => call("POST", "/admin/payments", { sessionId, amount });

  before(async () => {
    ctx = await startTestApp({
      env: { RATE_LIMIT_PAIR_POINTS: "1000", RATE_LIMIT_PAIR_HOURLY_POINTS: "1000" },
    });
    admin = await ctx.createStaff("Admin", { access: "write" });
    venueId = (await call("POST", "/admin/venues", { name: "Pay Courts" })).data.venueId;
  });
  after(() => ctx?.stop());

  describe("a new game", () => {
    let game;
    let device;

    before(async () => {
      game = await newGame();
      device = await pairTo(game.sessionId);
    });

    it("starts Unpaid, with a code staff can search for", async () => {
      assert.match(game.payCode, /^[A-Z0-9]{6}$/);
      const one = await call("GET", `/admin/sessions/${game.sessionId}`);
      assert.equal(one.data.session.paymentStatus, "Unpaid");
      assert.equal(one.data.session.payCode, game.payCode);
      assert.equal(one.data.session.paidAmount, null);

      // "k7qm 2p" as staff might type it
      const spaced = `${game.payCode.slice(0, 3).toLowerCase()} ${game.payCode.slice(3)}`;
      const found = await call("GET", `/admin/sessions?search=${encodeURIComponent(spaced)}`);
      assert.deepEqual(
        found.data.sessions.map((s) => s.sessionId),
        [game.sessionId]
      );
      const unpaid = await call("GET", "/admin/sessions?payment=Unpaid");
      assert.ok(unpaid.data.sessions.some((s) => s.sessionId === game.sessionId));
    });

    it("the device shows the code, not the download link", async () => {
      assert.equal(device.session.shareUrl, null);
      const res = await device.app("GET", "/app/session");
      assert.equal(res.status, 200);
      assert.equal(res.data.session.shareUrl, null);
      assert.deepEqual(res.data.session.payment, { status: "Unpaid", payCode: game.payCode });
    });

    it("the player's page is locked: the code, nothing to play", async () => {
      const session = await page(game.shareUrl);
      assert.equal(session.locked, true);
      assert.equal(session.paymentStatus, "Unpaid");
      assert.equal(session.payCode, game.payCode);
      assert.equal(session.driveUrl, null);
    });

    it("BUG-044: Find a game is retired — its code tells nothing", async () => {
      const res = await ctx.api("GET", `/public/games/${game.payCode.toLowerCase()}`);
      assert.equal(res.status, 410, JSON.stringify(res.body));
      assert.equal(res.body.code, "FIND_GAME_RETIRED");
      assert.equal(res.body.data, undefined);
      assert.ok(!JSON.stringify(res.body).includes("Court"), "nothing about the game");
    });

    it("CR-046: takes no cash for it — no Record payment, no Take payment lookup", async () => {
      assert.equal((await pay(game.sessionId, 300)).status, 404);
      assert.equal((await call("GET", `/admin/payments/lookup?payCode=${game.payCode}`)).status, 404);
      const one = await call("GET", `/admin/sessions/${game.sessionId}`);
      assert.equal(one.data.session.paymentStatus, "Unpaid", "nothing recorded");
    });

    it("one paid at the desk before CR-046 opens the device and the page", async () => {
      await ctx.markGamePaid(game.sessionId, 350.5);

      const onDevice = await device.app("GET", "/app/session");
      assert.equal(onDevice.data.session.shareUrl, game.shareUrl);
      assert.deepEqual(onDevice.data.session.payment, { status: "Paid", payCode: null });

      const session = await page(game.shareUrl);
      assert.equal(session.locked, false);
      assert.equal(session.payCode, null);

      const found = await ctx.api("GET", `/public/games/${game.payCode}`);
      assert.equal(found.status, 410, "no link from a code, paid or not");
      assert.ok(!JSON.stringify(found.body).includes(game.shareUrl.split("/").pop()));

      const one = await call("GET", `/admin/sessions/${game.sessionId}`);
      assert.equal(one.data.session.paymentStatus, "Paid");
      assert.equal(one.data.session.paidAmount, 350.5);
    });

    it("is listed on the Payments page and counts in the totals", async () => {
      const list = await call("GET", "/admin/payments");
      assert.equal(list.status, 200, JSON.stringify(list.body));
      const row = list.data.payments.find((p) => p.sessionId === game.sessionId);
      assert.ok(row, "the game's payment is listed");
      assert.equal(row.kind, "Game");
      assert.equal(row.clipId, null);
      assert.equal(row.payCode, game.payCode);
      assert.equal(row.amount, 350.5);
      assert.equal(row.courtName, `Court ${courtCount}`);
      assert.ok(list.data.totals.today >= 350.5);
    });

    it("a refund locks the game again", async () => {
      const list = await call("GET", "/admin/payments");
      const row = list.data.payments.find((p) => p.sessionId === game.sessionId);
      const refund = await call("POST", `/admin/payments/${row.paymentId}/refund`, {});
      assert.equal(refund.status, 200, JSON.stringify(refund.body));
      assert.match(refund.body.message, /game/);

      assert.equal((await page(game.shareUrl)).locked, true);
      const onDevice = await device.app("GET", "/app/session");
      assert.equal(onDevice.data.session.shareUrl, null);
      assert.equal(onDevice.data.session.payment.payCode, game.payCode);
    });
  });

  describe("free games", () => {
    it("a cancelled game: Find a game says the same as for any code", async () => {
      const game = await newGame();
      assert.equal((await call("POST", `/admin/sessions/${game.sessionId}/cancel`)).status, 200);
      assert.equal((await ctx.api("GET", `/public/games/${game.payCode}`)).status, 410);
    });

    it("a Free game stays open", async () => {
      const game = await newGame();
      await ctx.sql.query(
        `UPDATE recording_sessions SET paymentStatus = 'Free', payCode = NULL WHERE sessionId = ?`,
        [game.sessionId]
      );
      const session = await page(game.shareUrl);
      assert.equal(session.locked, false);
      assert.equal(session.payCode, null);
    });

    it("New game is always free (CR-039): no code, whatever is sent, now, scheduled or waiting", async () => {
      const { moment } = await ctx.importFromBack("server/src/utils/dateUtils.js");
      const startAt = moment().tz("Asia/Manila").add(2, "hours").startOf("hour").format("YYYY-MM-DD HH:mm:ss");
      for (const body of [{}, { free: false }, { startNow: true, durationMinutes: 30, free: false }, { startAt, durationMinutes: 30 }]) {
        courtCount += 1;
        const court = await call("POST", "/admin/courts", {
          venueId,
          name: `Court ${courtCount}`,
          cameraRtspUrl: "rtsp://u:p@10.0.0.9:554/stream1",
        });
        const res = await call("POST", "/admin/sessions", { courtId: court.data.courtId, ...body });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal(res.data.payCode, null, JSON.stringify(body));
        const one = await call("GET", `/admin/sessions/${res.data.sessionId}`);
        assert.equal(one.data.session.paymentStatus, "Free", JSON.stringify(body));
      }
    });

    it("a free game: no code, open on the device and the page at once", async () => {
      courtCount += 1;
      const court = await call("POST", "/admin/courts", {
        venueId,
        name: `Court ${courtCount}`,
        cameraRtspUrl: "rtsp://u:p@10.0.0.9:554/stream1",
      });
      const res = await call("POST", "/admin/sessions", { courtId: court.data.courtId });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.data.payCode, null);
      const device = await pairTo(res.data.sessionId);
      assert.equal(device.session.shareUrl, res.data.shareUrl);
      assert.deepEqual(device.session.payment, { status: "Free", payCode: null });
      assert.equal((await page(res.data.shareUrl)).locked, false);
      const one = await call("GET", `/admin/sessions/${res.data.sessionId}`);
      assert.equal(one.data.session.paymentStatus, "Free");
    });
  });

  describe("Find a game (retired, BUG-044)", () => {
    it("answers every code alike: 410 with a message an old app can show", async () => {
      for (const code of ["ZZZZZZ", "no!", "abc123"]) {
        const res = await ctx.api("GET", `/public/games/${encodeURIComponent(code)}`);
        assert.equal(res.status, 410, code);
        assert.match(res.body.message, /Find a game is gone/);
      }
    });

    it("migration 059 clears the codes that gate nothing, and keeps a paid game's", async () => {
      const unpaid = await newGame();
      const free = await newGame();
      const paid = await newGame();
      const cancelled = await newGame();
      await ctx.sql.query(
        `UPDATE recording_sessions SET paymentStatus = 'Free' WHERE sessionId IN (?, ?)`,
        [free.sessionId, cancelled.sessionId]
      );
      assert.equal((await call("POST", `/admin/sessions/${cancelled.sessionId}/cancel`)).status, 200);
      await ctx.markGamePaid(paid.sessionId, 200);

      const file = new URL("../database/migrations/059_clear_old_game_codes.sql", import.meta.url);
      const statement = (await fs.readFile(file, "utf8"))
        .split("\n")
        .filter((line) => !line.startsWith("--"))
        .join("\n");
      await ctx.sql.query(statement);

      const codeOf = async (sessionId) => {
        const [[row]] = await ctx.sql.query(
          `SELECT payCode FROM recording_sessions WHERE sessionId = ?`,
          [sessionId]
        );
        return row.payCode;
      };
      assert.equal(await codeOf(free.sessionId), null, "a Free game's code is gone");
      assert.equal(await codeOf(cancelled.sessionId), null);
      assert.equal(await codeOf(unpaid.sessionId), unpaid.payCode, "still gates a payment");
      assert.equal(await codeOf(paid.sessionId), paid.payCode, "Admin → Payments still shows it");

      // Admin → Sessions still finds a game by a code it keeps
      const found = await call("GET", `/admin/sessions?search=${paid.payCode}`);
      assert.deepEqual(
        found.data.sessions.map((s) => s.sessionId),
        [paid.sessionId]
      );
    });
  });
});
