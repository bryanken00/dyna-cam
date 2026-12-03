// CR-055 — a booking email SendGrid couldn't take for a temporary reason (5xx, 429,
// unreachable) is sent on a later try of the booking job; one it refused for good (a bad
// address: any other 4xx) keeps its claim and isn't retried every minute. SendGrid is a
// fake server here.

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

const FORMAT = "YYYY-MM-DD HH:mm:ss";
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const ALL_DAY = EVERY_DAY.map((dayOfWeek) => ({ dayOfWeek, opensAt: "00:00", closesAt: "24:00" }));
const SENDGRID_KEY = "SG.test-key";

/** A fake SendGrid: answers each send with the next queued status (202 when none). */
const fakeSendgrid = () => {
  const state = { messages: [], answers: [], attempts: 0 };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      state.attempts += 1;
      const status = state.answers.shift() || 202;
      if (status !== 202) {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ errors: [{ message: `refused with ${status}` }] }));
        return;
      }
      state.messages.push(JSON.parse(Buffer.concat(chunks).toString()));
      res.writeHead(202, { "X-Message-Id": `msg-${state.messages.length}` }).end();
    });
  });
  return { server, state };
};

describe("booking email retries (CR-055)", () => {
  let ctx;
  let admin;
  let moment;
  let sendgrid;
  let runBookingEmails;
  let venueId;
  let courtNo = 0;
  let playerNo = 0;

  const call = (method, url, body) => ctx.api(method, url, { token: admin.token, body });
  const later = (minutes) => moment().tz("Asia/Manila").add(minutes, "minutes").format(FORMAT);
  const slot = (hoursFromNow) => {
    const s = moment().tz("Asia/Manila").startOf("hour").add(hoursFromNow, "hours").format(FORMAT);
    return { date: s.slice(0, 10), startTime: s.slice(11, 16) };
  };
  const row = async (bookingId) =>
    (
      await ctx.sql.query(
        `SELECT confirmationSentAt, emailRetryKind, emailRetries, emailRetryAt
         FROM bookings WHERE bookingId = ?`,
        [bookingId]
      )
    )[0][0];
  const sentTo = (email) =>
    sendgrid.state.messages.filter((m) => m.personalizations[0].to.some((t) => t.email === email));

  /** A free desk booking (Confirmed at once → its confirmation email). */
  const book = async (hoursFromNow) => {
    courtNo += 1;
    playerNo += 1;
    const court = await call("POST", "/admin/courts", {
      venueId,
      name: `Court ${courtNo}`,
      cameraRtspUrl: `rtsp://u:p@10.0.9.${courtNo}:554/stream1`,
    });
    assert.equal(court.status, 201, JSON.stringify(court.body));
    const email = `retry${playerNo}@example.test`;
    const res = await call("POST", "/admin/bookings", {
      courtId: court.data.courtId,
      ...slot(hoursFromNow),
      durationMinutes: 60,
      playerName: "Carla Diaz",
      email,
      payment: "Free",
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return { bookingId: res.data.bookingId, email };
  };

  before(async () => {
    sendgrid = fakeSendgrid();
    await new Promise((resolve) => sendgrid.server.listen(0, "127.0.0.1", resolve));
    ctx = await startTestApp({
      env: {
        SENDGRID_API_KEY: SENDGRID_KEY,
        SENDGRID_API_URL: `http://127.0.0.1:${sendgrid.server.address().port}`,
        APP_URL: "http://web.test",
        BOOKING_REMINDER_MINUTES: "120",
      },
    });
    admin = await ctx.createStaff("Admin", { access: "write" });
    ({ moment } = await ctx.importFromBack("server/src/utils/dateUtils.js"));
    ({ runBookingEmails } = await ctx.importFromBack("server/src/utils/bookingEmails.js"));

    venueId = (await call("POST", "/admin/venues", { name: "Retry Courts" })).data.venueId;
    const saved = await call("PUT", `/admin/booking-settings/${venueId}`, {
      maxBookingMinutes: 180,
      bookingDaysAhead: 14,
      deskHoldMinutes: 30,
      onlineHoldMinutes: 15,
      cancelCutoffHours: 24,
      checkInEarlyMinutes: 10,
      hours: ALL_DAY,
      rates: [
        {
          name: "All day",
          daysOfWeek: EVERY_DAY,
          startTime: "00:00",
          endTime: "24:00",
          pricePerHour: 500,
        },
      ],
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
  });
  after(async () => {
    await ctx?.stop();
    await new Promise((resolve) => sendgrid?.server.close(resolve));
  });

  it("a confirmation SendGrid couldn't take (503) is sent on a later try of the job", async () => {
    sendgrid.state.answers.push(503);
    const b = await book(30);
    assert.equal(sentTo(b.email).length, 0);

    let saved = await row(b.bookingId);
    assert.equal(saved.confirmationSentAt, null, "the claim was given back");
    assert.equal(saved.emailRetryKind, "Confirmed");
    assert.equal(saved.emailRetries, 1);
    assert.ok(saved.emailRetryAt);

    // Not before its time
    await runBookingEmails(ctx.db, { now: later(0) });
    assert.equal(sentTo(b.email).length, 0);

    // SendGrid is rate limiting (429): waits again, longer
    sendgrid.state.answers.push(429);
    await runBookingEmails(ctx.db, { now: later(2) });
    saved = await row(b.bookingId);
    assert.equal(saved.emailRetries, 2);
    assert.equal(saved.confirmationSentAt, null);
    assert.equal(sentTo(b.email).length, 0);

    // Back up: sent once, and nothing waits any more
    const tally = await runBookingEmails(ctx.db, { now: later(10) });
    assert.equal(tally.retried, 1);
    const mails = sentTo(b.email);
    assert.equal(mails.length, 1);
    assert.match(mails[0].subject, /^Booked:/);
    saved = await row(b.bookingId);
    assert.ok(saved.confirmationSentAt);
    assert.equal(saved.emailRetryKind, null);
    assert.equal(saved.emailRetries, 0);

    // And never again
    await runBookingEmails(ctx.db, { now: later(120) });
    assert.equal(sentTo(b.email).length, 1);
  });

  it("a refused address (400) keeps its claim and is not retried", async () => {
    sendgrid.state.answers.push(400);
    const attemptsBefore = sendgrid.state.attempts;
    const b = await book(32);
    assert.equal(sendgrid.state.attempts, attemptsBefore + 1);

    const saved = await row(b.bookingId);
    assert.ok(saved.confirmationSentAt, "claim kept");
    assert.equal(saved.emailRetryKind, null);

    await runBookingEmails(ctx.db, { now: later(5) });
    await runBookingEmails(ctx.db, { now: later(90) });
    assert.equal(sendgrid.state.attempts, attemptsBefore + 1, "never tried again");
    assert.equal(sentTo(b.email).length, 0);
  });

  it("gives up after the last retry, keeping the claim", async () => {
    sendgrid.state.answers.push(500);
    const b = await book(34);
    let minutes = 0;
    for (let i = 0; i < 5; i += 1) {
      sendgrid.state.answers.push(502);
      minutes += 61;
      await runBookingEmails(ctx.db, { now: later(minutes) });
    }
    const saved = await row(b.bookingId);
    assert.ok(saved.confirmationSentAt, "claim kept after the last try");
    assert.equal(saved.emailRetryKind, null);
    const attempts = sendgrid.state.attempts;
    await runBookingEmails(ctx.db, { now: later(minutes + 120) });
    assert.equal(sendgrid.state.attempts, attempts);
    assert.equal(sentTo(b.email).length, 0);
  });
});
