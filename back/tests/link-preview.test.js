// CR-058 — link previews: nginx sends link-preview crawlers for the player app's
// shared pages to /api/v1/og/…, which answers a small HTML page with Open Graph and
// Twitter tags for that venue, tournament or Open Play session. Unknown, turned-off
// and malformed links get the generic tags, still 200. Every value is escaped, no
// business ID is in the page, and a venue's logo is a long-lived signed link.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { PNG, startTestApp } from "./helpers/testApp.js";

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const ALL_DAY = EVERY_DAY.map((dayOfWeek) => ({ dayOfWeek, opensAt: "00:00", closesAt: "24:00" }));
const PLAY = "https://play.test";
const SETTINGS = {
  maxBookingMinutes: 180,
  bookingDaysAhead: 14,
  deskHoldMinutes: 30,
  onlineHoldMinutes: 15,
  cancelCutoffHours: 24,
  checkInEarlyMinutes: 10,
  hours: ALL_DAY,
  rates: [{ name: "All day", daysOfWeek: EVERY_DAY, startTime: "00:00", endTime: "24:00", pricePerHour: 300 }],
};
const CRAWLERS = [
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "Twitterbot/1.0",
  "TelegramBot (like TwitterBot)",
  "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
  "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
  "WhatsApp/2.23.20.0",
];

/** The content of `<meta property|name="key" content="…">`, still escaped as in the page. */
const meta = (html, key) => {
  for (const attribute of ["property", "name"]) {
    const start = `<meta ${attribute}="${key}" content="`;
    const at = html.indexOf(start);
    if (at !== -1) return html.slice(at + start.length, html.indexOf('"', at + start.length));
  }
  return null;
};

describe("link previews (CR-058)", () => {
  let ctx;
  let admin;
  let moment;
  let verifyUploadSignature;
  const home = {};

  const call = (method, url, body) => ctx.api(method, url, { token: admin.token, body: body ?? undefined });
  const day = (n) => moment().tz("Asia/Manila").add(n, "days").format("YYYY-MM-DD");
  const preview = async (path, userAgent = CRAWLERS[0]) => {
    const response = await ctx.get(`/api/v1/og${path}`, { headers: { "User-Agent": userAgent } });
    return { status: response.status, type: response.headers.get("content-type"), html: await response.text() };
  };
  const assertGeneric = (page) => {
    assert.equal(page.status, 200);
    assert.match(page.type, /text\/html/);
    assert.equal(meta(page.html, "og:title"), "DGSports");
    assert.equal(meta(page.html, "og:image"), `${PLAY}/icon-512.png`);
  };

  before(async () => {
    ctx = await startTestApp({ env: { PLAYER_APP_URL: PLAY } });
    admin = await ctx.createStaff("Admin", { access: "write" });
    ({ moment } = await ctx.importFromBack("server/src/utils/dateUtils.js"));
    ({ verifyUploadSignature } = await ctx.importFromBack("server/src/utils/file/signedUrl.js"));

    // A venue whose name needs escaping, with a logo, courts, hours and its booking link
    const venue = await call("POST", "/admin/venues", { name: `Smash "Point" & Co` });
    assert.equal(venue.status, 201, JSON.stringify(venue.body));
    home.venueId = venue.data.venueId;
    const logo = await ctx.api("POST", "/upload/image", {
      token: admin.token,
      form: [["file", PNG, "image/png", "logo.png"]],
    });
    assert.equal(logo.status, 200, JSON.stringify(logo.body));
    home.logoPath = logo.data.path;
    const saved = await call("PUT", `/admin/venues/${home.venueId}`, {
      name: `Smash "Point" & Co`,
      address: "5th Ave, Taguig",
      logoUrl: logo.data.url,
      status: "Active",
      clipRetentionDays: 7,
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    home.courts = [];
    for (const name of ["Court 1", "Court 2"]) {
      home.courts.push((await call("POST", "/admin/courts", { venueId: home.venueId, name })).data.courtId);
    }
    assert.equal((await call("PUT", `/admin/booking-settings/${home.venueId}`, SETTINGS)).status, 200);
    home.bookingToken = (await call("POST", `/admin/booking-settings/${home.venueId}/link`)).data.bookingUrl.split("/book/")[1];
  });
  after(() => ctx?.stop());

  it("previews a venue's booking link with its name, address and logo", async () => {
    const page = await preview(`/book/${home.bookingToken}`);
    assert.equal(page.status, 200);
    assert.match(page.type, /text\/html/);
    assert.equal(meta(page.html, "og:title"), "Book a court at Smash &quot;Point&quot; &amp; Co");
    assert.match(meta(page.html, "og:description"), /5th Ave, Taguig/);
    assert.equal(meta(page.html, "og:url"), `${PLAY}/book/${home.bookingToken}`);
    assert.equal(meta(page.html, "twitter:card"), "summary");
    assert.ok(!page.html.includes(home.venueId));

    // The logo: an absolute link on the player app, signed for weeks, not the usual hour
    const image = meta(page.html, "og:image").replace(/&amp;/g, "&");
    assert.ok(image.startsWith(`${PLAY}/public/uploads/`), image);
    const link = new URL(image);
    const secondsLeft = verifyUploadSignature(
      link.pathname,
      Number(link.searchParams.get("expires")),
      link.searchParams.get("signature")
    );
    assert.ok(secondsLeft >= 29 * 24 * 60 * 60, `the link lasts ${secondsLeft}s`);
    // …and the API serves the file through it
    const file = await ctx.get(`${link.pathname}${link.search}`);
    assert.equal(file.status, 200);
  });

  it("answers link-preview crawlers that the bot filter would otherwise turn away", async () => {
    for (const userAgent of CRAWLERS) {
      const page = await preview(`/book/${home.bookingToken}`, userAgent);
      assert.equal(page.status, 200, userAgent);
      assert.match(meta(page.html, "og:title"), /Smash/, userAgent);
    }
    // The filter still stands everywhere else
    const elsewhere = await ctx.api("GET", "/public/venues", { headers: { "User-Agent": "Twitterbot/1.0" } });
    assert.equal(elsewhere.status, 403);
  });

  it("gives an unknown, turned-off or malformed link the generic tags, still 200", async () => {
    assertGeneric(await preview("/book/AAAAAAAAAAAAAAAAAAAAAAAA"));
    assertGeneric(await preview("/book/not-a-token"));
    assertGeneric(await preview("/events/AAAAAAAAAAAAAAAAAAAAAAAA"));
    assertGeneric(await preview("/open-play/host"));

    // Online booking turned off: the link no longer names the venue
    assert.equal((await call("DELETE", `/admin/booking-settings/${home.venueId}/link`)).status, 200);
    const off = await preview(`/book/${home.bookingToken}`);
    assertGeneric(off);
    assert.ok(!off.html.includes("Smash"));
    home.bookingToken = (await call("POST", `/admin/booking-settings/${home.venueId}/link`)).data.bookingUrl.split("/book/")[1];
  });

  it("previews a tournament once it's out of Draft", async () => {
    const made = await call("POST", "/admin/tournaments", {
      venueId: home.venueId,
      name: "Club Doubles Open",
      description: "Two days of doubles & prizes",
      startDate: day(10),
      endDate: day(11),
      dailyStart: "08:00",
      dailyEnd: "18:00",
      registrationClosesAt: `${day(9)} 20:00`,
      courtIds: home.courts,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = made.data.tournamentId;
    const token = made.data.shareUrl.split("/events/")[1];

    // A Draft isn't public: generic tags
    assertGeneric(await preview(`/events/${token}`));

    const division = await call("POST", `/admin/tournaments/${id}/divisions`, {
      name: "Mixed 3.5",
      format: "RoundRobin",
      teamSize: 2,
      capacity: 8,
      entryFee: 0,
      pointsToWin: 11,
      winBy: 2,
    });
    assert.equal(division.status, 201, JSON.stringify(division.body));
    assert.equal((await call("POST", `/admin/tournaments/${id}/status`, { status: "Open" })).status, 200);

    const page = await preview(`/events/${token}`);
    assert.equal(page.status, 200);
    assert.equal(meta(page.html, "og:title"), "Club Doubles Open");
    const description = meta(page.html, "og:description");
    assert.match(description, /Registration open/);
    assert.match(description, /Smash &quot;Point&quot; &amp; Co/);
    assert.match(description, /doubles &amp; prizes/);
    assert.equal(meta(page.html, "og:url"), `${PLAY}/events/${token}`);
    assert.ok(meta(page.html, "og:image").startsWith(`${PLAY}/public/uploads/`));
    assert.ok(!page.html.includes(id));
  });

  it("previews an Open Play session with its time, spots and fee", async () => {
    const made = await call("POST", "/admin/open-play/sessions", {
      venueId: home.venueId,
      title: "Evening Open Play",
      date: day(3),
      startTime: "18:00",
      endTime: "21:00",
      courtIds: home.courts,
      capacity: 12,
      pricePerHead: 150,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const token = made.data.shareUrl.split("/open-play/")[1];

    const page = await preview(`/open-play/${token}`);
    assert.equal(page.status, 200);
    assert.equal(meta(page.html, "og:title"), "Evening Open Play · Open Play at Smash &quot;Point&quot; &amp; Co");
    const description = meta(page.html, "og:description");
    assert.match(description, /6:00 PM – 9:00 PM/);
    assert.match(description, /12 of 12 spots left/);
    assert.match(description, /₱150 per player/);
    assert.equal(meta(page.html, "og:url"), `${PLAY}/open-play/${token}`);
    assert.ok(!page.html.includes(made.data.playSessionId));

    // A Deleted session is no longer named
    await ctx.sql.query(`UPDATE play_sessions SET status = 'Deleted' WHERE playToken = ?`, [token]);
    const gone = await preview(`/open-play/${token}`);
    assertGeneric(gone);
    assert.ok(!gone.html.includes("Evening Open Play"));
  });

  it("escapes whatever is stored, even markup the API's input filter would have stripped", async () => {
    // A state the API can't produce (its sanitiser strips tags) — the page must still be inert
    await ctx.sql.query(`UPDATE venues SET name = ?, address = ? WHERE venueId = ?`, [
      `Evil"><script>alert(1)</script>`,
      `<img src=x onerror=alert(1)>`,
      home.venueId,
    ]);
    const page = await preview(`/book/${home.bookingToken}`);
    assert.equal(page.status, 200);
    assert.ok(!page.html.includes("<script>"));
    assert.ok(!page.html.includes("<img"));
    assert.equal(
      meta(page.html, "og:title"),
      "Book a court at Evil&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"
    );
    await ctx.sql.query(`UPDATE venues SET name = ?, address = ? WHERE venueId = ?`, [
      `Smash "Point" & Co`,
      "5th Ave, Taguig",
      home.venueId,
    ]);
  });

  it("keeps the venue's logo off the page when it has none", async () => {
    const saved = await call("PUT", `/admin/venues/${home.venueId}`, {
      name: `Smash "Point" & Co`,
      address: "5th Ave, Taguig",
      logoUrl: "",
      status: "Active",
      clipRetentionDays: 7,
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const page = await preview(`/book/${home.bookingToken}`);
    assert.match(meta(page.html, "og:title"), /Smash/);
    assert.equal(meta(page.html, "og:image"), `${PLAY}/icon-512.png`);
  });
});
