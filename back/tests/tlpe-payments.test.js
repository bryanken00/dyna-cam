// PLAN-012 — online payments through TLPE (AltPayNet) instead of Xendit. CR-066: into
// DGSports' own TLPE account, which a super admin connects in the back office
// (credentials write-only, checked with TLPE first). The player picks a method on our
// page, the checkout is a JWT signed with DGSports' Secret, a notification is believed
// only after /sync, refunds go back through TLPE (partial for one booking of an order),
// and every paid transaction is posted once to Billeroo — with retries that never touch
// the booking. Company B has its own TLPE account from before CR-066: its URL can't
// settle or close DGSports' transactions.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { fakeBilleroo } from "./helpers/fakeBilleroo.js";
import { fakeTlpe } from "./helpers/fakeTlpe.js";
import { startTestApp } from "./helpers/testApp.js";

const FORMAT = "YYYY-MM-DD HH:mm:ss";
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const ALL_DAY = EVERY_DAY.map((dayOfWeek) => ({ dayOfWeek, opensAt: "00:00", closesAt: "24:00" }));
const TLPE = {
  // a: DGSports' own account (CR-066) · b: company B's own, from before CR-066
  a: { authorization: "tlpe-token-dgsports-0001", secret: "tlpe-secret-dgsports-0001" },
  b: { authorization: "tlpe-token-company-b-0002", secret: "tlpe-secret-company-b-0002" },
};
const LEGACY_KEY_B = "legacy-tlpe-key-company-b-000000";
const BILLEROO_TOKEN = "billeroo-token-0001";
const BILLING = { line1: "1 Court St", city: "Makati", province: "Metro Manila", zip: "1200" };

describe("TLPE online payments and Billeroo posting (PLAN-012)", () => {
  let ctx;
  let moment;
  let tlpe;
  let billeroo;
  let runBookingMaintenance;
  let su;
  let encryptSecret;
  const co = {};
  // DGSports' notification URL key (set when the super admin connects TLPE)
  const dgs = {};
  let playerNo = 0;

  const as = (company) => (method, url, body) => ctx.api(method, url, { token: company.owner.token, body });
  const bo = (method, url, body) => ctx.api(method, `/backoffice${url}`, { token: su.token, body });
  const at = (hoursFromNow) => moment().tz("Asia/Manila").startOf("hour").add(hoursFromNow, "hours").format(FORMAT);
  const bookingRow = async (bookingCode) =>
    (await ctx.sql.query(`SELECT * FROM bookings WHERE bookingCode = ?`, [bookingCode]))[0][0];
  const paymentsOf = async (bookingId) =>
    (await ctx.sql.query(`SELECT * FROM payments WHERE bookingId = ? ORDER BY id`, [bookingId]))[0];
  const postOf = async (gatewayReference) =>
    (await ctx.sql.query(`SELECT * FROM billeroo_posts WHERE gatewayReference = ?`, [gatewayReference]))[0][0];
  const notify = (company, body) => ctx.api("POST", `/webhooks/tlpe/${company.notificationKey}`, { body });
  const runJob = async (options) => {
    const { db } = await ctx.importFromBack("server/config/express.js");
    return runBookingMaintenance(db, options);
  };

  /** A company with a venue, two courts and online booking on. */
  const setUp = async (name) => {
    const company = await ctx.createCompany(name);
    const call = as(company);
    company.venueId = (await call("POST", "/admin/venues", { name: `${name} Courts` })).data.venueId;
    await call("POST", "/admin/courts", { venueId: company.venueId, name: "Court 1" });
    await call("POST", "/admin/courts", { venueId: company.venueId, name: "Court 2" });
    const saved = await call("PUT", `/admin/booking-settings/${company.venueId}`, {
      deskHoldMinutes: 30,
      onlineHoldMinutes: 15,
      cancelCutoffHours: 24,
      checkInEarlyMinutes: 10,
      hours: ALL_DAY,
      rates: [{ name: "All day", daysOfWeek: EVERY_DAY, startTime: "00:00", endTime: "24:00", pricePerHour: 400 }],
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const link = await call("POST", `/admin/booking-settings/${company.venueId}/link`);
    company.token = link.data.bookingUrl.split("/book/")[1];
    return company;
  };

  const newPlayer = () => {
    playerNo += 1;
    return ctx.signInPlayer({ email: `tlpe${playerNo}@example.com`, name: `Juan Dela Cruz${playerNo}` });
  };

  /** A player books court(s) `hours` from now → { res, transactionId, bookingCode }. */
  const bookOnline = async (company, { hours = 48, paymentMethod = "GCASH", courts = 1 } = {}) => {
    const page = await ctx.api("GET", `/public/book/${company.token}`);
    const player = await newPlayer();
    const s = at(hours);
    const slots = page.data.courts.slice(0, courts).map((c) => ({ courtKey: c.key, startTime: s.slice(11, 16) }));
    const res = await ctx.api("POST", `/public/book/${company.token}/bookings`, {
      player: player.token,
      body: { date: s.slice(0, 10), slots, ...(paymentMethod ? { paymentMethod } : {}) },
    });
    return {
      res,
      player,
      transactionId: res.data?.checkoutUrl?.split("/").pop(),
      bookingCode: res.data?.bookingCode,
      manageToken: res.data?.manageUrl?.split("/booking/")[1],
    };
  };

  before(async () => {
    tlpe = fakeTlpe({ accounts: [TLPE.a, TLPE.b] });
    billeroo = fakeBilleroo({ token: BILLEROO_TOKEN });
    await new Promise((resolve) => tlpe.server.listen(0, "127.0.0.1", resolve));
    await new Promise((resolve) => billeroo.server.listen(0, "127.0.0.1", resolve));
    ctx = await startTestApp({
      env: {
        XENDIT_SECRET_KEY: "",
        XENDIT_CALLBACK_TOKEN: "",
        PAYMENT_SANDBOX: "",
        BILLEROO_TOKEN: "",
        TLPE_API_URL: `http://127.0.0.1:${tlpe.server.address().port}`,
        BILLEROO_API_URL: `http://127.0.0.1:${billeroo.server.address().port}`,
        API_PUBLIC_URL: "https://api.test",
        RATE_LIMIT_PUBLIC_BOOK_POINTS: "1000",
      },
    });
    ({ moment } = await ctx.importFromBack("server/src/utils/dateUtils.js"));
    ({ runBookingMaintenance } = await ctx.importFromBack("server/src/jobs/bookingMaintenance.js"));
    ({ encryptSecret } = await ctx.importFromBack("server/src/utils/crypto/secretBox.js"));
    su = await ctx.superAdmin();
    co.a = await setUp("Alpha TLPE");
    co.b = await setUp("Bravo TLPE");
  });
  after(async () => {
    await ctx?.stop();
    await new Promise((resolve) => tlpe?.server.close(resolve));
    await new Promise((resolve) => billeroo?.server.close(resolve));
  });

  it("lets a super admin connect DGSports' TLPE (checked first) and never returns or audits the secrets", async () => {
    // Companies have nothing to set up
    assert.equal((await as(co.a)("PUT", "/admin/company-payments", { provider: "tlpe", ...TLPE.a })).status, 404);

    const wrong = await bo("PUT", "/payments", {
      provider: "tlpe",
      authorization: "not-the-right-token",
      secret: TLPE.a.secret,
      mode: "test",
      billing: BILLING,
    });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.code, "PAYMENT_CREDENTIALS_REFUSED");
    assert.match(wrong.body.message, /TLPE refused the request \(TLPE answered 401.*whitelisted/);
    // TLPE's own reply comes back as it was
    assert.equal(wrong.body.error.provider, "TLPE");
    assert.equal(wrong.body.error.reply.status, 401);
    assert.equal(wrong.body.error.reply.body.status_code, "ER.01.01");

    const noBilling = await bo("PUT", "/payments", { provider: "tlpe", ...TLPE.a, mode: "test" });
    assert.equal(noBilling.status, 400);

    const saved = await bo("PUT", "/payments", {
      provider: "tlpe",
      ...TLPE.a,
      mode: "test",
      billing: BILLING,
      billerooToken: BILLEROO_TOKEN,
      billerooSku: "DGS-COURT",
      billerooServiceFee: 15,
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const p = saved.data.payment;
    assert.equal(p.provider, "tlpe");
    assert.equal(p.connected, true);
    assert.equal(p.source, "platform");
    assert.equal(p.mode, "test");
    assert.equal(p.webhookUrl, null);
    assert.deepEqual(
      p.tlpe.methods.map((m) => m.code),
      ["GCASH", "CREDIT_DEBIT_CARD"]
    );
    assert.match(p.tlpe.notificationUrl, /^https:\/\/api\.test\/api\/v1\/webhooks\/tlpe\/[\w-]{20,}$/);
    assert.equal(p.tlpe.billing.city, "Makati");
    assert.equal(p.billeroo.connected, true);
    assert.equal(p.billeroo.sku, "DGS-COURT");
    dgs.notificationKey = p.tlpe.notificationUrl.split("/webhooks/tlpe/")[1];
    const body = JSON.stringify((await bo("GET", "/payments")).body);
    for (const secret of [TLPE.a.authorization, TLPE.a.secret, BILLEROO_TOKEN]) {
      assert.ok(!body.includes(secret), "a secret came back");
    }
    // Reconnecting keeps the notification URL AltPayNet registered
    const again = await bo("PUT", "/payments", {
      provider: "tlpe",
      ...TLPE.a,
      mode: "test",
      billing: BILLING,
      billerooSku: "DGS-COURT",
      billerooServiceFee: 15,
    });
    assert.equal(again.data.payment.tlpe.notificationUrl, p.tlpe.notificationUrl);
    assert.equal(again.data.payment.billeroo.connected, true, "a blank Billeroo token keeps the saved one");

    const [stored] = await ctx.sql.query(
      `SELECT settingKey, value FROM platform_settings WHERE settingKey LIKE 'payment%Enc' AND value IS NOT NULL`
    );
    assert.deepEqual(stored.map((r) => r.settingKey).sort(), [
      "paymentBillerooTokenEnc",
      "paymentTlpeAuthorizationEnc",
      "paymentTlpeSecretEnc",
    ]);
    for (const { value } of stored) {
      for (const secret of [TLPE.a.authorization, TLPE.a.secret, BILLEROO_TOKEN]) assert.ok(!value.includes(secret));
    }
    const [[audit]] = await ctx.sql.query(
      `SELECT (SELECT COUNT(*) FROM audit_trail WHERE metadata LIKE ? OR metadata LIKE ? OR metadata LIKE ?)
            + (SELECT COUNT(*) FROM platform_audit_trail WHERE metadata LIKE ? OR metadata LIKE ? OR metadata LIKE ?) AS n`,
      [TLPE.a.authorization, TLPE.a.secret, BILLEROO_TOKEN, TLPE.a.authorization, TLPE.a.secret, BILLEROO_TOKEN].map(
        (s) => `%${s}%`
      )
    );
    assert.equal(Number(audit.n), 0);

    // Company B kept its own TLPE account from before CR-066 (PLAN-012's per-company setup)
    await ctx.sql.query(
      `UPDATE companies
       SET paymentProvider = 'tlpe', tlpeAuthorizationEnc = ?, tlpeSecretEnc = ?, tlpeMode = 'test',
           tlpeBilling = ?, tlpeWebhookKey = ?
       WHERE companyId = ?`,
      [encryptSecret(TLPE.b.authorization), encryptSecret(TLPE.b.secret), JSON.stringify(BILLING), LEGACY_KEY_B, co.b.companyId]
    );
    co.b.notificationKey = LEGACY_KEY_B;
  });

  it("lists TLPE's methods on the booking page and refuses a booking without a usable one", async () => {
    const page = await ctx.api("GET", `/public/book/${co.a.token}`);
    assert.equal(page.data.payOnline, true);
    assert.deepEqual(
      page.data.paymentMethods.map((m) => m.code),
      ["GCASH", "CREDIT_DEBIT_CARD"]
    );
    assert.equal(page.data.paymentMethods[0].label, "GCash");

    const unknown = await bookOnline(co.a, { hours: 30, paymentMethod: "PAYPAL" });
    assert.equal(unknown.res.status, 400);
    assert.equal(unknown.res.body.code, "PAYMENT_METHOD");

    const none = await bookOnline(co.a, { hours: 30, paymentMethod: null });
    assert.equal(none.res.status, 400);
    assert.equal(none.res.body.code, "PAYMENT_METHOD");
    // No court is left held
    const [[held]] = await ctx.sql.query(
      `SELECT COUNT(*) AS n FROM bookings WHERE venueId = ? AND status = 'Pending'`,
      [co.a.venueId]
    );
    assert.equal(Number(held.n), 0);
  });

  it("opens a signed TLPE checkout for the method picked, with the player as the customer", async () => {
    const b = await bookOnline(co.a, { hours: 50 });
    assert.equal(b.res.status, 201, JSON.stringify(b.res.body));
    assert.match(b.res.data.checkoutUrl, /^https:\/\/pay\.tlpe\.test\/TX\d+$/);
    const t = tlpe.transactions.get(b.transactionId);
    assert.equal(t.account, TLPE.a);
    assert.equal(t.amount, 400);
    // TLPE got a fresh code for GCash, not our key
    assert.equal(t.option, "GCash");
    assert.match(t.reference, /^BOOKING[A-Z0-9]+T[A-Z0-9]+$/);
    assert.equal(t.customer.last_name, `Cruz${playerNo}`);
    assert.equal(t.customer.billing_address.city_municipality, "Makati");
    assert.match(t.callbackUrl, /checkout=done$/);
    const [[record]] = await ctx.sql.query(`SELECT * FROM payment_checkouts WHERE checkoutId = ?`, [b.transactionId]);
    assert.equal(record.provider, "tlpe");
    assert.equal(record.externalId, `booking-${b.bookingCode}`);
    assert.equal(Number(record.amount), 400);
  });

  it("believes a notification only once it verifies and /sync says paid, then posts to Billeroo once", async () => {
    const b = await bookOnline(co.a, { hours: 52 });
    // Signed with another company's Secret → refused, nothing changes
    const forged = await notify(dgs, tlpe.notification(b.transactionId, TLPE.b.secret));
    assert.equal(forged.status, 401);
    // Verified, but not paid yet
    const early = await notify(dgs, tlpe.notification(b.transactionId, TLPE.a.secret));
    assert.equal(early.status, 200);
    assert.equal(early.data.outcome, "NOT_PAID");
    assert.equal((await bookingRow(b.bookingCode)).status, "Pending");

    tlpe.pay(b.transactionId);
    const paid = await notify(dgs, tlpe.notification(b.transactionId, TLPE.a.secret));
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    assert.equal(paid.data.outcome, "CONFIRMED");
    const row = await bookingRow(b.bookingCode);
    assert.equal(row.status, "Confirmed");
    assert.equal(row.paymentStatus, "Paid");
    const [payment] = await paymentsOf(row.bookingId);
    assert.equal(payment.provider, "tlpe");
    assert.equal(payment.providerRef, b.transactionId);
    assert.equal(Number(payment.amount), 400);

    const post = await postOf(b.transactionId);
    assert.equal(post.status, "Posted");
    assert.match(post.billerooReference, /^BR\d+$/);
    const sent = billeroo.posts.find((p) => p.payment.gatewayReference === b.transactionId);
    assert.equal(sent.payment.merchantReference, `booking-${b.bookingCode}`);
    assert.equal(sent.payment.billAmount, 400);
    assert.equal(sent.payment.serviceFee, 15);
    assert.equal(sent.payment.sku, "DGS-COURT");
    assert.equal(sent.payment.option, "GCASH");
    assert.match(sent.payment.paymentDate, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    // BUG-055: in UTC — the payment's Manila time, 8 hours back
    const { moment: m } = await ctx.importFromBack("server/src/utils/dateUtils.js");
    const paidAtUtc = m.tz((await postOf(b.transactionId)).paymentDate, "YYYY-MM-DD HH:mm:ss", "Asia/Manila").utc();
    assert.equal(sent.payment.paymentDate, paidAtUtc.format("YYYY-MM-DD HH:mm:ss"));
    assert.ok(Date.parse(`${sent.payment.postingDate.replace(" ", "T")}Z`) <= Date.now(), sent.payment.postingDate);

    // Again: recorded once, posted once
    const again = await notify(dgs, tlpe.notification(b.transactionId, TLPE.a.secret));
    assert.equal(again.data.outcome, "ALREADY_RECORDED");
    assert.equal((await paymentsOf(row.bookingId)).length, 1);
    assert.equal(billeroo.posts.filter((p) => p.payment.gatewayReference === b.transactionId).length, 1);
  });

  it("a company's own (pre-CR-066) notification URL can't settle DGSports' transaction", async () => {
    const b = await bookOnline(co.a, { hours: 54 });
    tlpe.pay(b.transactionId);
    // B's own URL and Secret, naming DGSports' transaction: B's TLPE account can't see it
    const res = await notify(co.b, tlpe.notification(b.transactionId, TLPE.b.secret));
    assert.equal(res.status, 200);
    assert.equal(res.data.outcome, "UNKNOWN");
    assert.equal((await bookingRow(b.bookingCode)).status, "Pending");
  });

  it("settles a paid checkout nobody was notified about, from the minute job", async () => {
    const b = await bookOnline(co.a, { hours: 56 });
    tlpe.pay(b.transactionId);
    const done = await runJob();
    assert.ok(done.tlpeSettled >= 1);
    assert.equal((await bookingRow(b.bookingCode)).status, "Confirmed");
    assert.equal((await postOf(b.transactionId)).status, "Posted");
  });

  it("Pay reopens the same checkout for the same method, and a new one for another", async () => {
    const b = await bookOnline(co.a, { hours: 58 });
    const pay = (body) => ctx.api("POST", `/public/bookings/${b.manageToken}/pay`, { body });
    const same = await pay({ paymentMethod: "GCASH" });
    assert.equal(same.status, 200, JSON.stringify(same.body));
    assert.equal(same.data.checkoutUrl, b.res.data.checkoutUrl);
    const noBody = await pay(undefined);
    assert.equal(noBody.data.checkoutUrl, b.res.data.checkoutUrl);
    const card = await pay({ paymentMethod: "CREDIT_DEBIT_CARD" });
    assert.equal(card.status, 200);
    assert.notEqual(card.data.checkoutUrl, b.res.data.checkoutUrl);
    assert.equal(tlpe.transactions.get(card.data.checkoutUrl.split("/").pop()).option, "Credit / debit card");

    // The booking page offers the methods while it's unpaid
    const page = await ctx.api("GET", `/public/bookings/${b.manageToken}`);
    assert.equal(page.data.booking.paymentMethods.length, 2);
  });

  it("refunds one booking of an order as a partial TLPE refund", async () => {
    const b = await bookOnline(co.a, { hours: 60, courts: 2 });
    assert.equal(b.res.status, 201, JSON.stringify(b.res.body));
    assert.equal(tlpe.transactions.get(b.transactionId).amount, 800);
    tlpe.pay(b.transactionId);
    const paid = await notify(dgs, tlpe.notification(b.transactionId, TLPE.a.secret));
    assert.equal(paid.data.outcome, "CONFIRMED");
    // One Billeroo post for the whole transaction
    assert.equal(Number((await postOf(b.transactionId)).billAmount), 800);

    const first = await bookingRow(b.res.data.bookings[0].bookingCode);
    const res = await as(co.a)("POST", `/admin/bookings/${first.bookingId}/cancel`, {
      reason: "Player asked",
      refund: true,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.data.refundedOnline, 400);
    const refund = tlpe.refunds.find((r) => r.transactionId === b.transactionId);
    assert.equal(refund.partial, true);
    assert.equal(refund.amount, 400);
    assert.equal((await bookingRow(first.bookingCode)).paymentStatus, "Refunded");
    const [payment] = await paymentsOf(first.bookingId);
    assert.equal(payment.status, "Refunded");
    // BUG-056: TLPE's ID for the refund is kept
    assert.equal(payment.providerRefundRef, refund.refundId);
  });

  it("a Billeroo outage never touches the booking: retried, failed, then retried from the back office", async () => {
    billeroo.mode = "500";
    const b = await bookOnline(co.a, { hours: 62 });
    tlpe.pay(b.transactionId);
    const paid = await notify(dgs, tlpe.notification(b.transactionId, TLPE.a.secret));
    assert.equal(paid.data.outcome, "CONFIRMED");
    assert.equal((await bookingRow(b.bookingCode)).status, "Confirmed");
    let post = await postOf(b.transactionId);
    assert.equal(post.status, "Queued");
    assert.equal(post.attempts, 1);
    assert.match(post.lastError, /down/);

    // A refusal (422) is final
    billeroo.mode = "422";
    await runJob({ now: at(1) });
    post = await postOf(b.transactionId);
    assert.equal(post.status, "Failed");
    assert.match(post.lastError, /sku is invalid/);
    const view = await bo("GET", "/payments");
    assert.equal(view.data.payment.billeroo.failed, 1);

    billeroo.mode = "ok";
    const retry = await bo("POST", "/payments/billeroo/retry");
    assert.equal(retry.status, 200);
    assert.equal(retry.data.queued, 1);
    await runJob({ now: at(2) });
    post = await postOf(b.transactionId);
    assert.equal(post.status, "Posted");
    assert.ok(post.billerooReference);
  });

  it("an Open Play spot is paid through TLPE with the method picked", async () => {
    const [courts] = await ctx.sql.query(`SELECT courtId FROM courts WHERE venueId = ? ORDER BY name`, [co.a.venueId]);
    const date = moment().tz("Asia/Manila").add(6, "days").format("YYYY-MM-DD");
    const made = await as(co.a)("POST", "/admin/open-play/sessions", {
      venueId: co.a.venueId,
      title: "Paid Open Play",
      date,
      startTime: "18:00",
      endTime: "21:00",
      courtIds: courts.map((c) => c.courtId),
      capacity: 8,
      pricePerHead: 150,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const playToken = made.data.shareUrl.split("/open-play/")[1];
    const pub = await ctx.api("GET", `/public/open-play/${playToken}`);
    assert.equal(pub.data.session.paymentMethods.length, 2);

    const noMethod = await ctx.api("POST", `/player/play/sessions/${playToken}/join`, { player: (await newPlayer()).token });
    assert.equal(noMethod.status, 400);
    assert.equal(noMethod.body.code, "PAYMENT_METHOD");

    const joined = await ctx.api("POST", `/player/play/sessions/${playToken}/join`, {
      player: (await newPlayer()).token,
      body: { paymentMethod: "CREDIT_DEBIT_CARD" },
    });
    assert.equal(joined.status, 201, JSON.stringify(joined.body));
    const transactionId = joined.data.checkoutUrl.split("/").pop();
    assert.equal(tlpe.transactions.get(transactionId).option, "Credit / debit card");
    assert.equal(tlpe.transactions.get(transactionId).amount, 150);
    tlpe.pay(transactionId);
    const paid = await notify(dgs, tlpe.notification(transactionId, TLPE.a.secret));
    assert.equal(paid.data.outcome, "CONFIRMED");
    const [[spot]] = await ctx.sql.query(`SELECT status, paymentStatus FROM play_signups WHERE signupCode = ?`, [
      joined.data.signupCode,
    ]);
    assert.deepEqual([spot.status, spot.paymentStatus], ["Confirmed", "Paid"]);
    const post = await postOf(transactionId);
    assert.equal(post.merchantReference, `play-${joined.data.signupCode}`);
    assert.equal(post.status, "Posted");
  });

  it("a tournament entry is paid through TLPE and refunded in full on withdrawal", async () => {
    const [courts] = await ctx.sql.query(`SELECT courtId FROM courts WHERE venueId = ? ORDER BY name`, [co.a.venueId]);
    const day = (n) => moment().tz("Asia/Manila").add(n, "days").format("YYYY-MM-DD");
    const made = await as(co.a)("POST", "/admin/tournaments", {
      venueId: co.a.venueId,
      name: "TLPE Open",
      startDate: day(12),
      endDate: day(12),
      dailyStart: "08:00",
      dailyEnd: "18:00",
      registrationClosesAt: `${day(11)} 20:00`,
      courtIds: courts.map((c) => c.courtId),
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = made.data.tournamentId;
    const publicToken = made.data.shareUrl.split("/events/")[1];
    const division = await as(co.a)("POST", `/admin/tournaments/${id}/divisions`, {
      name: "Paid Doubles",
      format: "SingleElimination",
      teamSize: 2,
      capacity: 8,
      entryFee: 500,
      pointsToWin: 11,
      winBy: 2,
    });
    assert.equal(division.status, 201, JSON.stringify(division.body));
    assert.equal((await as(co.a)("POST", `/admin/tournaments/${id}/status`, { status: "Open" })).status, 200);
    const pub = await ctx.api("GET", `/public/tournaments/${publicToken}`);
    assert.equal(pub.data.tournament.paymentMethods.length, 2);
    const key = pub.data.divisions.find((d) => d.name === "Paid Doubles").key;

    const captain = await newPlayer();
    const reg = await ctx.api("POST", `/player/tournaments/${publicToken}/divisions/${key}/register`, {
      player: captain.token,
      body: { name: "TLPE Team", paymentMethod: "GCASH" },
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    const transactionId = reg.data.checkoutUrl.split("/").pop();
    tlpe.pay(transactionId);
    assert.equal((await notify(dgs, tlpe.notification(transactionId, TLPE.a.secret))).data.outcome, "CONFIRMED");

    const out = await ctx.api("POST", `/player/tournaments/teams/${reg.data.teamCode}/withdraw`, { player: captain.token });
    assert.equal(out.status, 200, JSON.stringify(out.body));
    assert.equal(out.data.refunded, 500);
    const refund = tlpe.refunds.find((r) => r.transactionId === transactionId);
    assert.equal(refund.partial, false);
  });

  // ─── BUG-054: a declined payment ──────────────────────────────────────────

  const checkoutRow = async (checkoutId) =>
    (await ctx.sql.query(`SELECT * FROM payment_checkouts WHERE checkoutId = ?`, [checkoutId]))[0][0];
  const syncsOf = (transactionId) => tlpe.syncs.filter((id) => id === transactionId).length;

  it("BUG-054: a declined payment shows on the booking page with TLPE's reason, and is asked about once", async () => {
    const b = await bookOnline(co.a, { hours: 64 });
    tlpe.fail(b.transactionId);

    // Back from TLPE's page: the page reads the checkout, learns it failed, and says why
    const page = (await ctx.api("GET", `/public/bookings/${b.manageToken}`)).data.booking;
    assert.equal(page.status, "Pending");
    assert.equal(page.checkoutOpen, false);
    assert.deepEqual(page.paymentFailure?.reason, "transaction declined (limit exceeded)");
    const row = await bookingRow(b.bookingCode);
    assert.equal(row.checkoutId, null);
    assert.equal(row.paymentStatus, "Unpaid");
    const record = await checkoutRow(b.transactionId);
    assert.ok(record.failedAt);
    assert.equal(record.failureReason, "transaction declined (limit exceeded)");

    // The minute job doesn't ask TLPE about it again
    const asked = syncsOf(b.transactionId);
    await runJob();
    assert.equal(syncsOf(b.transactionId), asked);

    // Pay again opens a new checkout; the failure is no longer shown
    const again = await ctx.api("POST", `/public/bookings/${b.manageToken}/pay`, { body: { paymentMethod: "GCASH" } });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.notEqual(again.data.checkoutUrl, b.res.data.checkoutUrl);
    const after = (await ctx.api("GET", `/public/bookings/${b.manageToken}`)).data.booking;
    assert.equal(after.checkoutOpen, true);
    assert.equal(after.paymentFailure, null);

    // …and paying that one confirms the booking as usual
    const second = again.data.checkoutUrl.split("/").pop();
    tlpe.pay(second);
    assert.equal((await notify(dgs, tlpe.notification(second, TLPE.a.secret))).data.outcome, "CONFIRMED");
    assert.equal((await bookingRow(b.bookingCode)).status, "Confirmed");
  });

  it("BUG-054: a signed 'failed' notification closes the checkout without asking /sync — only for its own account", async () => {
    const b = await bookOnline(co.a, { hours: 66 });
    tlpe.fail(b.transactionId, "insufficient funds");
    const asked = syncsOf(b.transactionId);

    // B's own URL and Secret naming DGSports' checkout: not B's to close
    const other = await notify(co.b, tlpe.notification(b.transactionId, TLPE.b.secret));
    assert.equal(other.status, 200);
    assert.equal(other.data.outcome, "UNKNOWN_BOOKING");
    assert.equal((await bookingRow(b.bookingCode)).checkoutId, b.transactionId);

    const res = await notify(dgs, tlpe.notification(b.transactionId, TLPE.a.secret));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.data.outcome, "FAILED");
    assert.equal(syncsOf(b.transactionId), asked);
    assert.equal((await bookingRow(b.bookingCode)).checkoutId, null);
    assert.equal((await checkoutRow(b.transactionId)).failureReason, "insufficient funds");
  });

  it("BUG-054: the status check and refunds go to TLPE as plain JSON", async () => {
    const b = await bookOnline(co.a, { hours: 68 });
    tlpe.pay(b.transactionId);
    await runJob(); // /sync — the fake refuses a signed-only body, as TLPE does
    assert.equal((await bookingRow(b.bookingCode)).status, "Confirmed");
    const cancelled = await ctx.api("POST", `/public/bookings/${b.manageToken}/cancel`);
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    const refund = tlpe.refunds.find((r) => r.transactionId === b.transactionId);
    assert.ok(refund);
    // BUG-056: a full refund keeps TLPE's ID for it too
    const [payment] = await paymentsOf((await bookingRow(b.bookingCode)).bookingId);
    assert.equal(payment.status, "Refunded");
    assert.equal(payment.providerRefundRef, refund.refundId);
  });

  it("BUG-056: a refund TLPE refuses keeps no refund ID and shows Refund failed", async () => {
    const b = await bookOnline(co.a, { hours: 70 });
    tlpe.pay(b.transactionId);
    await runJob();
    const booking = await bookingRow(b.bookingCode);
    assert.equal(booking.status, "Confirmed");
    tlpe.refuseRefunds = true;
    let res;
    try {
      res = await as(co.a)("POST", `/admin/bookings/${booking.bookingId}/cancel`, { reason: "Court flooded", refund: true });
    } finally {
      tlpe.refuseRefunds = false;
    }
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(res.data.refundFailed > 0, JSON.stringify(res.body));
    const [payment] = await paymentsOf(booking.bookingId);
    assert.equal(payment.status, "Paid"); // the money is still owed back
    assert.equal(payment.providerRefundRef, null);
    assert.match(payment.refundError, /ER\.20\.05/);
  });

  it("BUG-054: back from a declined Open Play checkout, the player is told it didn't go through", async () => {
    const [courts] = await ctx.sql.query(`SELECT courtId FROM courts WHERE venueId = ? ORDER BY name`, [co.a.venueId]);
    const date = moment().tz("Asia/Manila").add(7, "days").format("YYYY-MM-DD");
    const made = await as(co.a)("POST", "/admin/open-play/sessions", {
      venueId: co.a.venueId,
      title: "Declined Open Play",
      date,
      startTime: "18:00",
      endTime: "21:00",
      courtIds: courts.map((c) => c.courtId),
      capacity: 8,
      pricePerHead: 150,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const playToken = made.data.shareUrl.split("/open-play/")[1];
    const player = await newPlayer();
    const joined = await ctx.api("POST", `/player/play/sessions/${playToken}/join`, {
      player: player.token,
      body: { paymentMethod: "GCASH" },
    });
    assert.equal(joined.status, 201, JSON.stringify(joined.body));
    const transactionId = joined.data.checkoutUrl.split("/").pop();
    tlpe.fail(transactionId);

    const pay = (body) =>
      ctx.api("POST", `/player/play/signups/${joined.data.signupCode}/pay`, { player: player.token, body });
    // The page's check on the way back (no method): it failed, and why
    const back = await pay(undefined);
    assert.equal(back.status, 409);
    assert.equal(back.body.code, "PAYMENT_FAILED");
    assert.match(back.body.message, /didn't go through \(transaction declined \(limit exceeded\)\)/);
    const [[spot]] = await ctx.sql.query(`SELECT status, checkoutId FROM play_signups WHERE signupCode = ?`, [
      joined.data.signupCode,
    ]);
    assert.deepEqual([spot.status, spot.checkoutId], ["Pending", null]);
    // Pay with a method opens a new checkout
    const again = await pay({ paymentMethod: "GCASH" });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.notEqual(again.data.checkoutUrl, joined.data.checkoutUrl);
  });

  it("disconnecting DGSports' TLPE stops online booking at every company", async () => {
    const res = await bo("DELETE", "/payments");
    assert.equal(res.status, 200);
    assert.equal(res.data.payment.connected, false);
    assert.equal(res.data.payment.provider, "xendit");
    for (const company of [co.a, co.b]) {
      const page = await ctx.api("GET", `/public/book/${company.token}`);
      assert.equal(page.status, 200);
      assert.equal(page.data.payOnline, false);
      assert.deepEqual(page.data.paymentMethods, []);
    }
    const [[audit]] = await ctx.sql.query(
      `SELECT COUNT(*) AS n FROM platform_audit_trail WHERE action = 'PAYMENT_ACCOUNT_DISCONNECT'`
    );
    assert.equal(Number(audit.n), 1);
  });
});
