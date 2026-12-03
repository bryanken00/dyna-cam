// CR-059 — the Admin desk's lists: Payments search, Clubs search / venue / paging,
// Tournaments by venue, and the venue form's barangays served one city at a time.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

describe("Admin desk lists (CR-059)", () => {
  let ctx;
  let admin; // write access to everything
  let nobody; // no permissions
  let moment;
  const home = {};

  const call = (method, url, body, who = admin) => ctx.api(method, url, { token: who.token, body });
  const ok = (res, what) => {
    assert.ok(res.status >= 200 && res.status < 300, `${what} → ${res.status} ${JSON.stringify(res.body)}`);
    return res.data;
  };
  /** A Manila date n days ahead. */
  const day = (n) => moment().tz("Asia/Manila").add(n, "days").format("YYYY-MM-DD");

  const newVenue = async (name) => {
    const { venueId } = ok(await call("POST", "/admin/venues", { name }), "venue");
    const { courtId } = ok(await call("POST", "/admin/courts", { venueId, name: `${name} Court` }), "court");
    ok(
      await call("PUT", `/admin/booking-settings/${venueId}`, {
        deskHoldMinutes: 30,
        onlineHoldMinutes: 15,
        cancelCutoffHours: 24,
        checkInEarlyMinutes: 10,
        hours: EVERY_DAY.map((dayOfWeek) => ({ dayOfWeek, opensAt: "06:00", closesAt: "22:00" })),
        rates: [{ name: "Normal", daysOfWeek: EVERY_DAY, startTime: "06:00", endTime: "22:00", pricePerHour: 500 }],
      }),
      "settings"
    );
    return { venueId, courtId };
  };

  /** A desk pay link, paid online → its bookingCode. */
  const paidBooking = async ({ courtId }, { startTime, playerName, email }) => {
    const made = ok(
      await call("POST", "/admin/bookings", {
        courtId,
        date: day(2),
        startTime,
        durationMinutes: 60,
        playerName,
        email,
        payment: "Hold",
      }),
      "booking"
    );
    await ctx.payBooking(made.bookingId);
    return made.bookingCode;
  };

  before(async () => {
    ctx = await startTestApp();
    admin = await ctx.createStaff("Admin", { access: "write" });
    nobody = await ctx.createStaff("Nobody");
    ({ moment } = await ctx.importFromBack("server/src/utils/dateUtils.js"));
    home.a = await newVenue("Alpha Courts");
    home.b = await newVenue("Bravo Courts");
    home.almaCode = await paidBooking(home.a, { startTime: "09:00", playerName: "Alma Reyes", email: "alma@example.test" });
    home.benCode = await paidBooking(home.b, { startTime: "10:00", playerName: "Ben Cruz", email: "ben@example.test" });
  });
  after(async () => {
    await ctx?.stop();
  });

  describe("Payments search", () => {
    const search = async (q) =>
      ok(await call("GET", `/admin/payments?search=${encodeURIComponent(q)}`), "payments").payments;

    it("finds a payment by its booking code, typed in any case and with spaces", async () => {
      const code = home.almaCode;
      const typed = `${code.slice(0, 3).toLowerCase()} ${code.slice(3).toLowerCase()}`;
      const found = await search(typed);
      assert.deepEqual(found.map((p) => p.payCode), [code]);
    });

    it("finds a payment by the player's name or email, and counts only those", async () => {
      assert.deepEqual((await search("alma")).map((p) => p.payCode), [home.almaCode]);
      assert.deepEqual((await search("ben@example")).map((p) => p.payCode), [home.benCode]);
      const res = ok(await call("GET", "/admin/payments?search=cruz"), "payments");
      assert.equal(res.pagination.total, 1);
      assert.equal(res.payments.length, 1);
    });

    it("takes % and _ literally, and an empty search lists everything", async () => {
      assert.equal((await search("%")).length, 0);
      assert.equal((await search("_")).length, 0);
      assert.equal(ok(await call("GET", "/admin/payments?search="), "payments").pagination.total, 2);
    });

    it("never finds another company's payments", async () => {
      const other = await ctx.createCompany("Desk Rivals");
      const res = await ctx.api("GET", "/admin/payments?search=alma", { token: other.owner.token });
      assert.equal(res.status, 200);
      assert.equal(res.data.payments.length, 0);
    });
  });

  describe("Clubs search, venue filter and paging", () => {
    before(async () => {
      for (const [venue, name] of [
        [home.a, "Dink Society"],
        [home.a, "Early Birds"],
        [home.b, "Kitchen Crew"],
      ]) {
        ok(await call("POST", "/admin/clubs", { venueId: venue.venueId, name }), "club");
      }
    });

    it("pages through the clubs, by name", async () => {
      const first = ok(await call("GET", "/admin/clubs?page=1&pageSize=2"), "clubs");
      assert.deepEqual(first.clubs.map((c) => c.name), ["Dink Society", "Early Birds"]);
      assert.deepEqual(first.pagination, { page: 1, pageSize: 2, total: 3, totalPages: 2 });
      const second = ok(await call("GET", "/admin/clubs?page=2&pageSize=2"), "clubs");
      assert.deepEqual(second.clubs.map((c) => c.name), ["Kitchen Crew"]);
    });

    it("searches by name and filters by venue", async () => {
      assert.deepEqual(ok(await call("GET", "/admin/clubs?search=dink"), "clubs").clubs.map((c) => c.name), [
        "Dink Society",
      ]);
      const atB = ok(await call("GET", `/admin/clubs?venueId=${home.b.venueId}`), "clubs");
      assert.deepEqual(atB.clubs.map((c) => c.name), ["Kitchen Crew"]);
      assert.equal(atB.pagination.total, 1);
      assert.equal(ok(await call("GET", "/admin/clubs?search=%25"), "clubs").clubs.length, 0);
    });

    it("gives another company nothing, even with this company's venue", async () => {
      const other = await ctx.createCompany("Club Desk Rivals");
      const res = await ctx.api("GET", `/admin/clubs?venueId=${home.a.venueId}`, { token: other.owner.token });
      assert.equal(res.status, 200);
      assert.equal(res.data.clubs.length, 0);
      assert.equal(res.data.pagination.total, 0);
    });
  });

  describe("Tournaments by venue", () => {
    it("lists only the venue's tournaments", async () => {
      ok(
        await call("POST", "/admin/tournaments", {
          venueId: home.a.venueId,
          name: "Alpha Open",
          startDate: day(20),
          endDate: day(20),
          dailyStart: "08:00",
          dailyEnd: "18:00",
          registrationClosesAt: `${day(19)} 20:00`,
          courtIds: [home.a.courtId],
        }),
        "tournament"
      );
      const atA = ok(await call("GET", `/admin/tournaments?venueId=${home.a.venueId}`), "tournaments");
      assert.deepEqual(atA.tournaments.map((t) => t.name), ["Alpha Open"]);
      const atB = ok(await call("GET", `/admin/tournaments?venueId=${home.b.venueId}`), "tournaments");
      assert.equal(atB.tournaments.length, 0);
    });
  });

  describe("barangays, one city at a time", () => {
    it("returns a city's barangays from the API", async () => {
      const res = await call("GET", "/admin/address/barangays?city=012801");
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.data.barangays, [{ code: "012801001", name: "Adams (Pob.)" }]); // Adams, Ilocos Norte: one
      const laoag = (await call("GET", "/admin/address/barangays?city=012812")).data.barangays;
      assert.ok(laoag.length > 50 && laoag.every((b) => b.code.startsWith("012812")));
    });

    it("an unknown city has none; a malformed one is a 400", async () => {
      assert.deepEqual((await call("GET", "/admin/address/barangays?city=999999")).data.barangays, []);
      assert.equal((await call("GET", "/admin/address/barangays?city=abc")).status, 400);
      assert.equal((await call("GET", "/admin/address/barangays")).status, 400);
    });

    it("needs a sign-in and the venues permission", async () => {
      assert.equal((await ctx.api("GET", "/admin/address/barangays?city=012801")).status, 401);
      assert.equal((await call("GET", "/admin/address/barangays?city=012801", undefined, nobody)).status, 403);
    });
  });
});
