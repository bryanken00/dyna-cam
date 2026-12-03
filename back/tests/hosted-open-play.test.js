// PLAN-009 — a player hosts Open Play on their own court booking: only a confirmed, paid (or
// free) booking of theirs of at least 3 hours, once; the fee is paid to the host at the court,
// so joining needs no checkout — it's a request the host confirms or declines (told by email and
// in the app); the host edits, removes a player, or cancels; cancelling the booking cancels the
// session; a hosting booking can't be moved; staff can't edit it.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const ALL_DAY = EVERY_DAY.map((dayOfWeek) => ({ dayOfWeek, opensAt: "00:00", closesAt: "24:00" }));

describe("players host Open Play (PLAN-009)", () => {
  let ctx;
  let admin;
  let moment;
  let settleInvoice;
  let bookingKey;
  let n = 0;
  const home = {};

  const call = (method, url, body) => ctx.api(method, url, { token: admin.token, body: body ?? undefined });
  const as = (p, method, url, body) => ctx.api(method, url, { player: p.token, body: body ?? undefined });
  const day = (d) => moment().tz("Asia/Manila").add(d, "days").format("YYYY-MM-DD");
  const player = () => {
    n += 1;
    return ctx.signInPlayer({ email: `host${n}@example.test`, name: `Host${n} Player` });
  };
  /** Book `hours` straight hours on Court A from `start` on day 3; pay it unless told not to. */
  const book = async (p, hours, start, { pay = true, court = "Court A" } = {}) => {
    const slots = Array.from({ length: hours }, (_, i) => ({
      courtKey: home.courtKeys[court],
      startTime: `${String(start + i).padStart(2, "0")}:00`,
    }));
    const res = await ctx.api("POST", `/public/book/${home.bookingToken}/bookings`, { player: p.token, body: { date: day(3), slots } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    if (pay) {
      const id = res.data.checkoutUrl.split("/").pop();
      assert.equal((await ctx.api("POST", `/public/payment-sandbox/${id}/pay`)).status, 200);
      await settleInvoice(ctx.db, id);
    }
    const [[row]] = await ctx.sql.query(`SELECT bookingId, manageToken FROM bookings WHERE bookingCode = ?`, [res.data.bookingCode]);
    return { ...row, key: bookingKey(row.bookingId) };
  };
  const host = (p, keys, over = {}) =>
    as(p, "POST", "/player/play/hosted", { bookingKeys: keys, title: "Saturday Dinks", capacity: 8, pricePerHead: 150, ...over });

  before(async () => {
    ctx = await startTestApp({ env: { RATE_LIMIT_PUBLIC_BOOK_POINTS: "1000" } });
    admin = await ctx.createStaff("Admin", { access: "write" });
    ({ moment } = await ctx.importFromBack("server/src/utils/dateUtils.js"));
    ({ settleInvoice } = await ctx.importFromBack("server/src/utils/bookingPayments.js"));
    ({ bookingKey } = await ctx.importFromBack("server/src/utils/hostedPlay.js"));
    home.venueId = (await call("POST", "/admin/venues", { name: "Host Courts" })).data.venueId;
    home.courts = {};
    for (const name of ["Court A", "Court B"]) {
      home.courts[name] = (await call("POST", "/admin/courts", { venueId: home.venueId, name })).data.courtId;
    }
    await call("PUT", `/admin/booking-settings/${home.venueId}`, {
      maxBookingMinutes: 180,
      bookingDaysAhead: 14,
      deskHoldMinutes: 30,
      onlineHoldMinutes: 15,
      cancelCutoffHours: 24,
      checkInEarlyMinutes: 10,
      hours: ALL_DAY,
      rates: [{ name: "All day", daysOfWeek: EVERY_DAY, startTime: "00:00", endTime: "24:00", pricePerHour: 300 }],
    });
    home.bookingToken = (await call("POST", `/admin/booking-settings/${home.venueId}/link`)).data.bookingUrl.split("/book/")[1];
    const page = await ctx.api("GET", `/public/book/${home.bookingToken}`);
    home.courtKeys = Object.fromEntries(page.data.courts.map((c) => [c.name, c.key]));
    home.host = await player();
  });
  after(async () => {
    await ctx?.stop();
  });

  it("offers only the host's paid bookings of at least 3 hours", async () => {
    home.long = await book(home.host, 3, 8);
    home.short = await book(home.host, 2, 14);
    home.unpaid = await book(home.host, 3, 18, { pay: false });
    const res = await as(home.host, "GET", "/player/play/hostable-bookings");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.data.bookings.map((b) => b.key), [home.long.key]);
    assert.equal(res.data.minHours, 3);
  });

  it("refuses a short booking, an unpaid one, and someone else's", async () => {
    const short = await host(home.host, [home.short.key]);
    assert.equal(short.status, 409);
    assert.match(short.body.message, /at least 3 hours/);
    const unpaid = await host(home.host, [home.unpaid.key]);
    assert.equal(unpaid.status, 409);
    assert.match(unpaid.body.message, /Pay for the booking/);
    const other = await player();
    assert.equal((await host(other, [home.long.key])).status, 404);
    // BUG-042: let the unpaid one go, so the host can book again in the tests below
    const cancelled = await ctx.api("POST", `/public/bookings/${home.unpaid.manageToken}/cancel`);
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  });

  it("hosts on the booking's window, once; joining asks the host, who confirms", async () => {
    const res = await host(home.host, [home.long.key]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    home.token = res.data.playToken;
    assert.equal((await host(home.host, [home.long.key])).status, 409);

    const page = await ctx.api("GET", `/public/open-play/${home.token}`);
    assert.equal(page.data.session.payToHost, true);
    assert.equal(page.data.session.payOnline, true); // nothing to pay here, whatever the venue takes online
    assert.deepEqual(page.data.session.host, { firstName: "Host1" });
    assert.equal(page.data.session.startAt, `${day(3)} 08:00:00`);
    assert.equal(page.data.session.endAt, `${day(3)} 11:00:00`);
    assert.equal(page.data.session.pricePerHead, 150);

    const joiner = await player();
    home.joiner = joiner;
    const joined = await as(joiner, "POST", `/player/play/sessions/${home.token}/join`);
    assert.equal(joined.status, 201, JSON.stringify(joined.body));
    assert.equal(joined.data.status, "Requested");
    assert.equal(joined.data.checkoutUrl, null);
    home.joinerCode = joined.data.signupCode;
    // A request takes no place until the host confirms it
    assert.equal((await ctx.api("GET", `/public/open-play/${home.token}`)).data.session.spotsTaken, 0);
    assert.equal((await as(joiner, "POST", `/player/play/sessions/${home.token}/join`)).status, 409);
    assert.equal((await as(home.host, "POST", `/player/play/sessions/${home.token}/join`)).status, 409);

    // The host is told in the app, and sees the request
    const bell = await as(home.host, "GET", "/player/notifications");
    assert.equal(bell.status, 200, JSON.stringify(bell.body));
    assert.equal(bell.data.unread, 1);
    assert.equal(bell.data.notifications[0].kind, "OpenPlayJoinRequest");
    assert.equal(bell.data.notifications[0].link, `/open-play/${home.token}`);
    const mine = await as(home.host, "GET", `/player/play/hosted/${home.token}`);
    assert.deepEqual(mine.data.requests.map((r) => r.signupCode), [home.joinerCode]);
    assert.equal(mine.data.players.length, 0);

    const ok = await as(home.host, "POST", `/player/play/hosted/${home.token}/signups/${home.joinerCode}/confirm`);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const [[spot]] = await ctx.sql.query(`SELECT status, paymentStatus, price FROM play_signups WHERE signupCode = ?`, [home.joinerCode]);
    assert.deepEqual([spot.status, spot.paymentStatus, Number(spot.price)], ["Confirmed", "Free", 0]);
    const told = await as(joiner, "GET", "/player/notifications");
    assert.equal(told.data.notifications[0].kind, "OpenPlayConfirmed");
    // Marking read
    assert.equal((await as(home.host, "POST", "/player/notifications/read", {})).status, 200);
    assert.equal((await as(home.host, "GET", "/player/notifications")).data.unread, 0);
    // No court block of its own: the booking holds the court
    const [blocks] = await ctx.sql.query(
      `SELECT COUNT(*) AS n FROM court_closures cc JOIN play_sessions ps ON ps.playSessionId = cc.playSessionId WHERE ps.playToken = ?`,
      [home.token]
    );
    assert.equal(blocks[0].n, 0);
  });

  it("lets the host see, edit and remove — and no one else", async () => {
    const mine = await as(home.host, "GET", `/player/play/hosted/${home.token}`);
    assert.equal(mine.status, 200, JSON.stringify(mine.body));
    assert.deepEqual(mine.data.players.map((p) => p.name), ["Host3 Player"]); // Host2 was the "someone else"
    assert.equal((await as(home.joiner, "GET", `/player/play/hosted/${home.token}`)).status, 404);

    const body = { title: "Saturday Dinks", capacity: 4, pricePerHead: 100 };
    const edited = await as(home.host, "PUT", `/player/play/hosted/${home.token}`, body);
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal((await as(home.host, "PUT", `/player/play/hosted/${home.token}`, { ...body, capacity: 20 })).status, 400);

    const removed = await as(home.host, "POST", `/player/play/hosted/${home.token}/signups/${home.joinerCode}/remove`);
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    const [[spot]] = await ctx.sql.query(`SELECT status FROM play_signups WHERE signupCode = ?`, [home.joinerCode]);
    assert.equal(spot.status, "Cancelled");
  });

  it("declines, lets a player withdraw, and confirms only while there's room", async () => {
    const [a, b, c, d, e] = [await player(), await player(), await player(), await player(), await player()];
    const ask = async (p) => (await as(p, "POST", `/player/play/sessions/${home.token}/join`)).data.signupCode;
    const codes = [];
    for (const p of [a, b, c, d, e]) codes.push(await ask(p));

    // Someone else can't answer the host's requests
    assert.equal((await as(a, "POST", `/player/play/hosted/${home.token}/signups/${codes[1]}/confirm`)).status, 404);

    // Withdraw a request
    assert.equal((await as(e, "POST", `/player/play/signups/${codes[4]}/cancel`)).status, 200);
    // Decline one: they're told
    const no = await as(home.host, "POST", `/player/play/hosted/${home.token}/signups/${codes[3]}/decline`);
    assert.equal(no.status, 200, JSON.stringify(no.body));
    assert.equal((await as(d, "GET", "/player/notifications")).data.notifications[0].kind, "OpenPlayDeclined");
    const [[declined]] = await ctx.sql.query(`SELECT status FROM play_signups WHERE signupCode = ?`, [codes[3]]);
    assert.equal(declined.status, "Declined");
    assert.equal((await as(home.host, "POST", `/player/play/hosted/${home.token}/signups/${codes[3]}/confirm`)).status, 404);

    // The cap is 4: confirm three of them plus one more, then the session is full
    for (const code of codes.slice(0, 3)) {
      assert.equal((await as(home.host, "POST", `/player/play/hosted/${home.token}/signups/${code}/confirm`)).status, 200);
    }
    const f = await player();
    const fCode = await ask(f);
    const g = await player();
    const gCode = await ask(g);
    assert.equal((await as(home.host, "POST", `/player/play/hosted/${home.token}/signups/${fCode}/confirm`)).status, 200);
    const full = await as(home.host, "POST", `/player/play/hosted/${home.token}/signups/${gCode}/confirm`);
    assert.equal(full.status, 409);
    assert.match(full.body.message, /full/);
    // A new request is refused while it's full
    assert.equal((await as(await player(), "POST", `/player/play/sessions/${home.token}/join`)).status, 409);
    // The waiting one shows on their Play tab
    const spots = await as(g, "GET", "/player/play/signups?when=upcoming");
    assert.deepEqual(spots.data.spots.map((x) => [x.status, x.session.host]), [["Requested", "Host1"]]);
    home.inCode = codes[0];
    home.waiting = { player: g, code: gCode };
  });

  it("keeps staff to cancelling, and the hosting booking where it is", async () => {
    const list = await call("GET", "/admin/open-play/sessions");
    const s = list.data.sessions.find((x) => x.playToken === home.token);
    assert.equal(s.hosted, true);
    assert.equal(s.hostName, "Host1 Player");
    const edit = await call("PUT", `/admin/open-play/sessions/${s.playSessionId}`, {
      title: "x",
      date: day(3),
      startTime: "08:00",
      endTime: "11:00",
      courtIds: [home.courts["Court A"]],
      capacity: 8,
      pricePerHead: 0,
    });
    assert.equal(edit.status, 409, JSON.stringify(edit.body));

    const move = await call("PUT", `/admin/bookings/${home.long.bookingId}/move`, {
      courtId: home.courts["Court B"],
      date: day(3),
      startTime: "08:00",
    });
    assert.equal(move.status, 409, JSON.stringify(move.body));
    assert.match(move.body.message, /hosts an Open Play session/);
  });

  it("cancels the session, its spots and its requests when its booking is cancelled", async () => {
    const res = await call("POST", `/admin/bookings/${home.long.bookingId}/cancel`, { reason: "Rain" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const [[session]] = await ctx.sql.query(`SELECT status FROM play_sessions WHERE playToken = ?`, [home.token]);
    assert.equal(session.status, "Cancelled");
    const [spots] = await ctx.sql.query(`SELECT status FROM play_signups WHERE signupCode IN (?, ?)`, [
      home.inCode,
      home.waiting.code,
    ]);
    assert.deepEqual(spots.map((x) => x.status), ["Cancelled", "Cancelled"]);
    // …and told in the app
    assert.equal((await as(home.waiting.player, "GET", "/player/notifications")).data.notifications[0].kind, "OpenPlayCancelled");
  });

  it("lets the host cancel and host again on the same booking", async () => {
    const b = await book(home.host, 3, 8, { court: "Court B" });
    const first = await host(home.host, [b.key]);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal((await as(home.host, "POST", `/player/play/hosted/${first.data.playToken}/cancel`)).status, 200);
    const again = await host(home.host, [b.key]);
    assert.equal(again.status, 201, JSON.stringify(again.body));
    const mine = await as(home.host, "GET", "/player/play/hosted");
    assert.equal(mine.data.sessions.filter((s) => s.state === "Scheduled").length, 1);
  });
});
