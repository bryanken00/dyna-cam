import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const ALL_DAY = EVERY_DAY.map((dayOfWeek) => ({ dayOfWeek, opensAt: "00:00", closesAt: "24:00" }));

// BUG-030: deleting a court used to leave its own price rate Active, and the venue's
// Booking settings then refused to save ("A rate is for a court that isn't at this venue").
describe("a deleted court's rate (BUG-030)", () => {
  let ctx;
  let admin;
  const call = (method, url, body) => ctx.api(method, url, { token: admin.token, body });
  const settingsBody = (rates) => ({
    maxBookingMinutes: 180,
    bookingDaysAhead: 14,
    deskHoldMinutes: 30,
    onlineHoldMinutes: 15,
    cancelCutoffHours: 24,
    checkInEarlyMinutes: 10,
    hours: ALL_DAY,
    rates,
  });

  before(async () => {
    ctx = await startTestApp();
    admin = await ctx.createStaff("Rates", { access: "write" });
  });

  after(() => ctx?.stop());

  it("retires the court's rate with it, and the settings save again", async () => {
    const venueId = (await call("POST", "/admin/venues", { name: "Rate Courts" })).data.venueId;
    const keep = (await call("POST", "/admin/courts", { venueId, name: "Court 1" })).data.courtId;
    const gone = (await call("POST", "/admin/courts", { venueId, name: "Court 2" })).data.courtId;
    const allDay = { name: "All day", daysOfWeek: EVERY_DAY, startTime: "00:00", endTime: "24:00", pricePerHour: 300 };
    const saved = await call(
      "PUT",
      `/admin/booking-settings/${venueId}`,
      settingsBody([allDay, { ...allDay, name: "Court 2 special", courtId: gone, pricePerHour: 149.95 }])
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.body));

    assert.equal((await call("DELETE", `/admin/courts/${gone}`)).status, 200);
    const [[rate]] = await ctx.sql.query(`SELECT status FROM court_rates WHERE courtId = ?`, [gone]);
    assert.equal(rate.status, "Deleted");

    const settings = (await call("GET", `/admin/booking-settings/${venueId}`)).data.settings;
    assert.ok(!JSON.stringify(settings.rates).includes(gone), "the deleted court's rate isn't listed");

    // Saving what the page shows works again
    const again = await call(
      "PUT",
      `/admin/booking-settings/${venueId}`,
      settingsBody(settings.rates.map(({ rateId, name, courtId, daysOfWeek, startTime, endTime, pricePerHour }) => ({
        rateId,
        name,
        courtId: courtId || undefined,
        daysOfWeek,
        startTime,
        endTime,
        pricePerHour,
      })))
    );
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.ok(keep);
  });
});
